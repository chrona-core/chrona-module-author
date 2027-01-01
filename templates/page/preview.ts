import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { change, type RecordItem } from './src/checklist';
import { previewTools, previewWeb } from './preview-tools';

// UI fixture only: no host, registration, grants, or durable storage.
const release = resolve('../release');
const { manifest, tools } = await previewTools(`${release}/module.json`);
const record = await Bun.file(`${release}/chrona-material.json`).json();
const web = record.build.sdk?.imports?.web;
const root = process.env.CHRONA_WEB_ASSETS;
if (!root || !web?.runtime || web.unverified !== false) {
  throw Error('Build with the approved Web SDK and set CHRONA_WEB_ASSETS to that complete package directory.');
}
const assets = await previewWeb(resolve(root), web.digest);
const imports: Record<string, string> = { [web.runtime.specifier]: '/' + web.runtime.path };
for (const [key, value] of Object.entries<{ path: string }>(web.runtime.externals)) imports[key] = '/' + value.path;
const html = assets.get('/index.html')!.replace('<!--CHRONA_IMPORT_MAP-->', `<script type="importmap">${JSON.stringify({ imports })}</script>`);

async function artifact(path: string) {
  const item = record.artifacts.find((entry: { path: string }) => entry.path === path);
  if (!item || !/^(page-(registration|assets)\.json|dist\/page\.(js|css))$/.test(path)) throw Error(`Unknown preview asset: ${path}`);
  const bytes = await Bun.file(`${release}/${path}`).bytes();
  if (createHash('sha256').update(bytes).digest('hex') !== item.sha256) throw Error(`Rebuild changed asset: ${path}`);
  return new TextDecoder().decode(bytes);
}
const registration = JSON.parse(await artifact('page-registration.json'));
const files = JSON.parse(await artifact('page-assets.json'));
const source = await artifact(files[registration.assets.javascript.name]);
const style = await artifact(files[registration.assets.css.name]);
const revision = `preview-${crypto.randomUUID()}`;
type View = { id: string; surface?: string; tools: string[] };
const views = (registration.pages as View[]).map(view => ({ ...view, module: manifest.name, moduleId: 'local-preview',
  hash: revision, revision, hasStyle: true, keyed: [], reads: ['list'] }));
const pages = views.filter(view => !view.surface || view.surface === 'page');
let records: RecordItem[] = [{ id: crypto.randomUUID(), title: 'Local preview · 仅本地预览' }];
const response = (body: string, type: string) => new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' } });
const server = Bun.serve({ hostname: '127.0.0.1', port: Number(process.env.PORT ?? 0), async fetch(request) {
  const { pathname, searchParams, origin } = new URL(request.url);
  if (origin !== server.url.origin || (request.headers.has('origin') && request.headers.get('origin') !== origin)) return new Response(null, { status: 403 });
  if (pathname === '/api/web/bootstrap') return Response.json({ authenticated: true, authStatus: { passwordSet: true, authenticated: true }, pages, modules: [] });
  if (pathname === '/api/web/pages') return Response.json(searchParams.has('surface') ? views.filter(v => v.surface === searchParams.get('surface')) : pages);
  if (pathname === '/api/web/events') return new Response(null, { status: 204 });
  if (pathname === '/api/web/modules/local-preview/settings' && request.method === 'GET') return Response.json({ supported: false, credentials: [] });
  if (pathname === '/api/web/config/pending') return Response.json({ items: [], conflicts: [] });
  if (pathname === '/api/web/notifications') return Response.json({ items: [], undelivered: 0, unread: 0 });
  for (const view of views) {
    const path = `/api/web/pages/${manifest.name}/${view.id}/`;
    if (!pathname.startsWith(path)) continue;
    if (searchParams.get('revision') !== revision) return new Response(null, { status: 409 });
    if (pathname === path + 'source') return response(source, 'text/javascript');
    if (pathname === path + 'style') return response(style, 'text/css');
  }
  if (pathname === '/api/web/call' && request.method === 'POST') {
    const { target, args, page } = await request.json();
    const view = views.find(v => v.id === page?.id && v.module === page.module && v.revision === page.revision);
    const tool = tools.find(t => target === `${manifest.name}.${t.name}` && view?.tools.includes(t.name));
    if (!tool) return new Response(null, { status: 409 });
    tool.rpc.input.fromJson(args);
    const items = change(records, tool.name, args);
    tool.rpc.output.fromJson({ items });
    records = items;
    return Response.json({ items });
  }
  if (pathname === '/' || pathname.startsWith('/p/')) return response(html, 'text/html');
  const file = assets.get(pathname);
  if (file !== undefined && pathname !== '/index.html') return response(file, pathname.endsWith('.js') ? 'text/javascript' : 'text/css');
  return new Response(null, { status: 404 });
} });
console.log(`Local UI preview only (in-memory; no registration or authorization): ${new URL(`/p/${manifest.name}/main`, server.url)}`);

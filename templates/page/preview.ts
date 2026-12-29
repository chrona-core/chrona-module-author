import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { change, type RecordItem } from './src/checklist';
import { previewTools } from './preview-tools';
import { pages } from './src/pages';

const { manifest, tools } = await previewTools('../release/module.json');
const assets = process.env.CHRONA_WEB_ASSETS;
if (!assets || !await Bun.file(join(assets, 'web-entry.ts')).exists()) {
  throw Error('Set CHRONA_WEB_ASSETS to a matching built Chrona Web directory.');
}
const root = resolve(assets);
const scratch = await mkdtemp(join(process.env.CHRONA_PREVIEW_TMP ?? tmpdir(), 'chrona-preview-'));
const data = join(scratch, 'data');
const setupKey = crypto.randomUUID();
const app = { id: 'local-preview', name: manifest.name, description: manifest.description, activeHash: 'preview', status: 'active', origin: 'local', capabilities: {}, health: { module: manifest.name, moduleId: 'local-preview', open: false } };
let records: RecordItem[] = [{ id: crypto.randomUUID(), title: 'Review the compact list row layout' }, { id: crypto.randomUUID(), title: 'Verify 1440, 1024 and 390 viewports' }];
let handle: (request: Request) => Promise<Response>;
let register: (event: unknown) => Promise<unknown>;
class ModelError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
await mkdir(data);
await Bun.write(join(data, 'web-host.json'), JSON.stringify({ apiKey: setupKey }));
const ownerTools = tools.map(({ name, visibility, inputSchema, outputSchema }) => ({
  target: { moduleId: app.id, tool: name }, label: `${app.name}.${name}`, moduleId: app.id,
  visibility, inputSchema, outputSchema,
}));
const disconnect: (() => void | Promise<void>)[] = [];
Reflect.set(globalThis, 'chronaPreview', {
  onDisconnect: (callback: () => void | Promise<void>) => disconnect.push(callback),
  readItems: async (call: (target: string, args: object) => Promise<{ items: unknown[] }>, target: string, args = {}) => (await call(target, args)).items,
  ModelError,
  on: (kind: string, cb: typeof register) => { if (kind === 'tool') register = cb; },
  chrona: {
    paths: { module: root, data, content: join(scratch, 'content') }, dependencies: {},
    serve: (server: typeof handle) => { handle = server; },
    async call(target: string | { moduleId: string; tool: string }, args: Record<string, unknown> = {}) {
      const tool = typeof target === 'string'
        ? target.startsWith(app.name + '.') && target.slice(app.name.length + 1)
        : target.moduleId === app.id && target.tool;
      if (tool) {
        const declaration = tools.find(item => item.name === tool);
        if (!declaration) throw new ModelError('not_found', 'Unknown tool');
        const { rpc } = declaration;
        rpc.input.fromJson(args);
        const result = { items: change(records, tool, args) };
        rpc.output.fromJson(result);
        records = result.items;
        return result;
      }
      switch (target) {
        case 'modules.list': return { items: [app] };
        case 'modules.tools':
          if (args.target) throw new ModelError('not_found', 'No settings tool');
          return { items: ownerTools };
        case 'settings.get': return { timezone: 'UTC', runTimeoutMinutes: 45, wake: { minIntervalMs: 180000 } };
        default: return { items: [] };
      }
    },
  },
});

try {
  const bundle = await Bun.build({ entrypoints: [join(root, 'web-entry.ts')], target: 'bun', plugins: [{
    name: 'preview-sdk', setup(build) {
      build.onResolve({ filter: /^chrona\/storage$/ }, () => ({ path: 'storage', namespace: 'preview' }));
      build.onLoad({ filter: /^storage$/, namespace: 'preview' }, () => ({ loader: 'js', contents: 'export const storage = { resource: () => globalThis.chronaPreview.chrona.paths.data };' }));
      build.onResolve({ filter: /^chrona$/ }, () => ({ path: 'sdk', namespace: 'preview' }));
      build.onLoad({ filter: /^sdk$/, namespace: 'preview' }, () => ({ loader: 'js', contents: 'export const { ModelError, on, onDisconnect, readItems, chrona } = globalThis.chronaPreview; export const applicationCall = chrona.call;' }));
    },
  }] });
  if (!bundle.success) throw new AggregateError(bundle.logs, 'Could not load Chrona Web');
  const runtime = join(scratch, 'web.mjs');
  await Bun.write(runtime, await bundle.outputs[0]!.text());
  await import(pathToFileURL(runtime).href);
  for (const args of pages(manifest, await Bun.file('../release/dist/page.js').text())) {
    await register!({
      id: 'page-set', args,
      caller: { kind: 'module', moduleId: app.id, module: app.name, hash: app.activeHash },
    });
  }
  const server = Bun.serve({ hostname: '127.0.0.1', port: Number(process.env.PORT ?? 0), fetch: request => handle!(request) });
  const password = crypto.randomUUID();
  const setup = await handle!(new Request(new URL('/api/web/auth/setup', server.url), {
    method: 'POST', headers: { authorization: `Bearer ${setupKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ password }),
  }));
  if (!setup.ok) { server.stop(true); throw Error(`Preview login setup failed (${setup.status})`); }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => {
    server.stop(true);
    for (const close of disconnect) await close();
    await rm(scratch, { recursive: true, force: true });
    process.exit();
  });
  console.log(`Local preview: ${new URL(`/p/${app.name}/main`, server.url)}`);
  console.log(`One-time preview login password: ${password}`);
} catch (error) {
  await rm(scratch, { recursive: true, force: true });
  throw error;
}

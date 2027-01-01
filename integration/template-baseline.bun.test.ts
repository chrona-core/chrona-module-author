import { expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { startModule } from '../../Chrona/packages/app-sdk/testing';
import { preparedBunInputs } from '../../Chrona/packages/host/src/runtime/bun-dependencies';
import { moduleMaterialDigest, snapshotModuleMaterial } from '../../Chrona/packages/kernel/src/modules/module-artifacts';
import { checkManifest } from '../../Chrona/packages/kernel/src/modules/module-compatibility';
import { testDb } from '../../Chrona/packages/kernel/src/__testing__/test-db';
import type { TemplateFile } from '../template';

const core = resolve(import.meta.dir, '../../Chrona');
const release = process.env.CHRONA_TEST_RELEASE;
if (!release) throw Error('Set CHRONA_TEST_RELEASE to the isolated Author and Author Workflow packages.');
const loader = join(core, 'packages/app-sdk/chrona-sdk-loader.ts');
const author = join(release, 'author');
const now = '2026-11-08T00:00:00Z';
const owner = { kind: 'owner', via: null } as const;

async function launch(root: string, module: string, options: Parameters<typeof startModule>[1]) {
  const env = { CHRONA_MODULE: join(release, module), CHRONA_DATA: join(root, module + '-data'), CHRONA_CONTENT: join(root, module + '-content') };
  await mkdir(env.CHRONA_DATA);
  await mkdir(env.CHRONA_CONTENT);
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, env);
    return await startModule('index.ts', options);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

const snapshot = (path: string) => snapshotModuleMaterial(dirname(path), basename(path), { verifyTree: true });
const cli = (cwd: string, ...args: string[]) => Bun.spawnSync([process.execPath, '--no-install',
  join(core, 'apps/cli/src/index.ts'), 'package', ...args], { cwd });

const webUnavailable = 'SDK preparation for web unavailable. Project preserved. Check the local target and approval for this operation.';

function checkNext(next: string[], page: boolean) {
  const binding = page ? ' --sdk-package "web@${SDK_DIGEST_1:?}=${SDK_DIR_1:?}"' : '';
  expect(next.filter(line => line.startsWith('chrona package '))).toEqual([
    `chrona package sdk .${binding}`,
    'chrona package prepare . --cache ../cache',
    `chrona package build . ../release --cache ../cache${binding}`,
  ]);
  expect(next.join('\n')).not.toContain('--web-sdk');
  if (page) expect(next.join('\n')).toContain('approved runtime material digest and complete package directory');
  else expect(next.join('\n')).not.toContain('--sdk-package');
}

async function build(project: string, output: string, page: boolean) {
  const { CHRONA_TEST_BUILD_CACHE: cache, CHRONA_TEST_WEB_PACKAGE: web, CHRONA_TEST_WEB_DIGEST: digest } = process.env;
  if (!cache) throw Error('Set CHRONA_TEST_BUILD_CACHE to the prepared expenses and page cache');
  if (page && (!web || !digest)) throw Error('Set CHRONA_TEST_WEB_PACKAGE and CHRONA_TEST_WEB_DIGEST to the isolated Web package and digest');
  const binding = page ? ['--sdk-package', `web@${digest}=${web}`] : [];
  const sdk = cli(project, 'sdk', '.', ...binding);
  expect(sdk.exitCode, sdk.stderr.toString()).toBe(0);
  const prepared = await Bun.file(join(project, '.chrona/sdk.json')).json();
  if (page) expect(prepared.imports.web.digest).toBe(digest);
  else expect(prepared.imports).toEqual({});

  // Require a verified cache hit before invoking prepare: no dependency installation in this test.
  const revision = Bun.spawnSync([process.execPath, '--revision']).stdout.toString().trim();
  const deps = preparedBunInputs(project, cache, revision)!;
  const prepare = cli(project, 'prepare', '.', '--cache', cache);
  expect(prepare.exitCode, prepare.stderr.toString()).toBe(0);
  expect(JSON.parse(prepare.stdout.toString())).toMatchObject({ status: 'reused', digest: deps.digest });
  await cp(deps.path, join(project, 'node_modules'), { recursive: true });
  const check = Bun.spawnSync([process.execPath, join(core, 'node_modules/typescript/bin/tsc'), '-p', '.chrona/tsconfig.json'], { cwd: project });
  await rm(join(project, 'node_modules'), { recursive: true });
  const built = cli(project, 'build', '.', output, '--cache', cache, ...binding);
  expect(built.exitCode, built.stderr.toString()).toBe(0);
  const runtime = await snapshot(output);
  const record = await Bun.file(join(output, 'chrona-material.json')).json();
  if (page) {
    // Only the final bundle can supply actual imported symbols; snapshot verifies them against its bytes.
    const { symbols, externalSymbols, ...source } = record.build.sdk.imports.web;
    expect(symbols).toContain('defineChronaPage');
    expect(externalSymbols.react).toContain('useState');
    expect(source).toEqual({ ...prepared.imports.web, unverified: false });
    expect(Object.keys(record.build.sdk.imports)).toEqual(['web']);
    expect(record.build.sdk.unbound).toBeFalse();
  } else expect(record.build.sdk).toEqual({ unbound: false, imports: {} });
  const data = output + '-data', content = output + '-content';
  await mkdir(data);
  await mkdir(content);
  const run = Bun.spawnSync([process.execPath, '--no-install', ...(page ? [] : ['--preload', loader]), 'test.ts'], {
    cwd: output, env: { ...process.env, CHRONA_MODULE: output, CHRONA_DATA: data, CHRONA_CONTENT: content },
  });
  expect(run.exitCode, run.stderr.toString()).toBe(0);
  return { materialDigest: moduleMaterialDigest(runtime), check };
}

function assertTypes(check: Awaited<ReturnType<typeof build>>['check']) {
  expect(check.exitCode, check.stdout.toString() + check.stderr.toString()).toBe(0);
}

// Exercise only the local UI fixture. Its revision is not a registration or an authorization.
async function preview(project: string, output: string, name: string) {
  const server = Bun.spawn([process.execPath, '--no-install', '--preload', loader, 'preview.ts'], {
    cwd: project, env: { ...process.env, PORT: '0', CHRONA_WEB_ASSETS: process.env.CHRONA_TEST_WEB_PACKAGE },
    stdout: 'pipe', stderr: 'inherit',
  });
  try {
    let line = '';
    for await (const chunk of server.stdout) {
      line += Buffer.from(chunk).toString();
      if (line.includes('\n')) break;
    }
    expect(line).toContain('Local UI preview only (in-memory; no registration or authorization)');
    const { origin } = new URL(line.trim().split(' ').at(-1)!);
    const [view] = await (await fetch(`${origin}/api/web/pages`)).json();
    expect(view).toMatchObject({ module: name, id: 'main', moduleId: 'local-preview' });
    for (const [endpoint, file] of [['source', 'dist/page.js'], ['style', 'dist/page.css']]) {
      const url = `${origin}/api/web/pages/${name}/main/${endpoint}`;
      expect((await fetch(`${url}?revision=stale`)).status).toBe(409);
      const response = await fetch(`${url}?revision=${view.revision}`);
      expect(response.status).toBe(200);
      expect(await response.bytes()).toEqual(await Bun.file(join(output, file)).bytes());
    }
  } finally { server.kill(); await server.exited; }
}

for (const variant of ['tool', 'page'] as const) for (const mode of ['directory', 'inline']) {
  test(`[AUTHOR-023] [AUTHOR-026] standalone author.template: ${variant} (${mode})`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'author-baseline-'));
    const db = testDb({ root, injectedAgent: false });
    try {
      const page = variant === 'page', name = page ? 'reading-list' : 'expenses';
      const self = { name: 'author', moduleId: 'test-author', hash: moduleMaterialDigest(await snapshot(author)) };
      // A separate, already-active fixture can be checked out only for the exact staged bytes.
      const version = { moduleId: `test-${name}`, hash: 'a'.repeat(64) };
      let stagedDigest: string | undefined;
      const app = await launch(root, 'author', { self, stubs: {
        'workspace-local.calls': () => ({ declaration: 'export interface ChronaCalls {}' }),
        'modules.compatibility': args => {
          expect(args).toMatchObject({ offline: true, manifest: { name } });
          expect(args.protobufMaterial).toHaveProperty('id');
          return checkManifest(db, 'isolated', args);
        },
        'modules.health': () => ({ items: [] }),
        'modules.describe': args => {
          expect(stagedDigest).toBeDefined();
          expect(args).toEqual({ moduleId: version.moduleId });
          return { id: version.moduleId, name, activeHash: version.hash };
        },
        'modules.admit': args => {
          expect(args).toEqual({ target: { name, moduleId: version.moduleId, expectedActiveHash: version.hash },
            submitter: { moduleId: self.moduleId, hash: self.hash } });
          return { admissionId: 'checkout-fixture' };
        },
        'modules.source': args => {
          expect(args).toEqual({ ...version, format: 'auto', admissionId: 'checkout-fixture' });
          return { ...version, materialDigest: stagedDigest };
        },
      } });
      try {
        const send = (id: string, args: Record<string, unknown>) => app.send({
          trigger: { kind: 'tool', id, firedAt: now, args, caller: owner }, now, params: {},
        });
        const input = { name, variant, description: '模板基线' };
        const to = join(root, 'project'), output = join(root, 'release');
        const inline = await send('template', input);
        expect(inline.error).toBeUndefined();
        expect(inline.result!.result).toMatchObject({ kind: 'module-template', name });
        const { files, next } = inline.result!.result as { files: TemplateFile[]; next: string[] };
        const paths = files.map(file => file.path);
        const issues = page ? [webUnavailable] : [];
        expect(next).not.toContain(webUnavailable);
        if (mode === 'directory') {
          const written = await send('template', { ...input, to });
          expect(written.error).toBeUndefined();
          expect(written.result!.result).toEqual({ kind: 'module-template', name, path: to,
            files: paths.map(path => ({ path })), next: [...issues, ...next.slice(1)] });
          expect(await Bun.file(join(to, '.chrona/sdk.json')).exists()).toBeFalse();
        }
        expect(next[0]).toContain('base64');
        checkNext(next, page);
        expect(next).toContain('Run bun test.ts in ../release with the Chrona SDK.');
        expect(files).toContainEqual(expect.objectContaining({ path: 'generated/descriptor.bin', encoding: 'base64' }));
        const projectFiles = files.map(file => ({ path: file.path, bytes: Buffer.from(file.content, file.encoding ?? 'utf8') }));
        const projectDigest = moduleMaterialDigest(projectFiles);
        for (const file of projectFiles) {
          const path = join(to, file.path);
          if (mode === 'inline') {
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, file.bytes, { flag: 'wx' });
          }
          expect(await readFile(path), file.path).toEqual(file.bytes);
        }
        const { materialDigest, check } = await build(to, output, page);
        if (page) await preview(to, output, name);
        const selected = { name, release: output, materialDigest };
        const validation = await send('validate', selected);
        expect(validation.error).toBeUndefined();
        expect(validation.result!.result).toMatchObject({ ok: true, materialDigest, tests: { ran: true, ok: true } });
        if (page) expect(validation.result!.result).toMatchObject({ checks: expect.arrayContaining([
          expect.objectContaining({ name: 'page-artifacts', ok: true }),
        ]) });
        expect((await send('submission-set', { callbackId: 'fixture' })).error).toBe('Module registration required');
        const delivered = await send('deliver', { ...selected, project: { from: to, files: paths } });
        expect(delivered.error).toBeUndefined();
        expect(delivered.result!.result).toMatchObject({ name, materialDigest, projectDigest, tested: true,
          next: expect.stringContaining('not activated') });
        const stage = delivered.result!.result as { release: string; moduleConfig: { source: { package: string } } };
        const source = stage.moduleConfig.source.package;
        expect(source).toBe(join(root, 'author-content/.chrona-resources/workspace', stage.release, 'source'));
        stagedDigest = moduleMaterialDigest(await snapshot(source));
        expect(stagedDigest).toBe(materialDigest);
        const workspace = join(root, 'restored'), project = { release: stage.release, projectDigest };
        const restored = await send('checkout', { ...version, workspace, project });
        expect(restored.error).toBeUndefined();
        expect(restored.result!.result).toMatchObject({ ...version, workspace, project, materialDigest });
        const restoredNext = (restored.result!.result as { next: string[] }).next;
        // Checkout only needs the SDK steps, not the template's write, edit and test instructions.
        expect(restoredNext).toEqual([...issues, ...next.slice(2, -1)]);
        expect(await Bun.file(join(workspace, '.chrona/sdk.json')).exists()).toBeFalse();
        checkNext(restoredNext, page);
        for (const file of projectFiles) expect(await readFile(join(workspace, file.path)), file.path).toEqual(file.bytes);
        const rebuilt = await build(workspace, join(root, 'rebuilt'), page);
        expect(rebuilt.materialDigest).toBe(materialDigest);
        // Package validation and editor typechecks are independent; require all three.
        assertTypes(rebuilt.check);
        assertTypes(check);
      } finally { await app.stop(); }
    } finally { await db.$disconnect(); await rm(root, { recursive: true, force: true }); }
  });
}

test('[AUTHOR-026] legacy page declarations and builder flags cannot produce a package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'author-legacy-'));
  try {
    const project = join(root, 'project'), output = join(root, 'release');
    await mkdir(project);
    for (const file of ['package.json', 'bun.lock']) await cp(join(author, 'templates/page', file), join(project, file));
    await writeFile(join(project, 'module.config.ts'), `import { defineModule } from 'chrona';
export default defineModule({ name: 'legacy', version: '0.1.0', keepAlive: true,
  page: { entry: 'App.tsx', title: 'Home' } });`);
    await writeFile(join(project, 'index.ts'), 'export default {};');
    await writeFile(join(project, 'App.tsx'), 'export default () => null;');
    const legacy = cli(project, 'build', '.', output, '--web-sdk', '.chrona/web-ui/build-page.js');
    expect(legacy.exitCode).not.toBe(0);
    expect(legacy.stderr.toString()).toContain("unknown option '--web-sdk'");
    const invalid = cli(project, 'build', '.', output, '--cache', process.env.CHRONA_TEST_BUILD_CACHE!);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr.toString()).toContain('"code": "unrecognized_keys"');
    expect(invalid.stderr.toString()).toContain(JSON.stringify('Unrecognized key: "page"'));
    expect(await Bun.file(join(output, 'module.json')).exists()).toBeFalse();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('[AUTHOR-029] [CHAT-099] Workflow history retains caller boundaries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'author-split-'));
  try {
    const app = await launch(root, 'author', {});
    try {
      const caller = { kind: 'module', module: 'chat', moduleId: 'chat', hash: 'a'.repeat(64) } as const;
      const self = { name: 'author-workflow', moduleId: 'workflow-id', hash: 'b'.repeat(64) };
      const projects = (args: Record<string, unknown>, identity: typeof self) => app.send({ now, params: {},
        trigger: { kind: 'tool', id: 'projects', args, firedAt: now, caller: { kind: 'module', module: identity.name,
          moduleId: identity.moduleId, hash: identity.hash } } });
      expect((await projects({ runs: [] }, { ...self, name: 'chat' })).error).toBe('Workflow conversation scope required');
      const workflow = await launch(root, 'author-workflow', { self, stubs: {
        'chat.proposal-context': ({ run }) => ({ runs: [run] }),
        'author.projects': async args => {
          const reply = await projects(args, self);
          if (reply.error) throw Error(reply.error);
          return reply.result!.result;
        },
      } });
      try {
        const list = (moduleId: string) => workflow.send({ now, params: {}, trigger: { kind: 'tool', id: 'proposals',
          args: {}, firedAt: now, caller: { ...caller, moduleId },
          call: { id: 'list', key: null, attempt: 1, chain: [], executionRunId: 'run' } } });
        expect((await list('other')).error).toBe('Chat required');
        const reply = await list('chat');
        expect(reply.error).toBeUndefined();
        expect(reply.result!.result).toEqual({ items: [], projects: [] });
      } finally { await workflow.stop(); }
    } finally { await app.stop(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('[AUTHOR-029] [CHAT-099] only Author Workflow offers proposals and the workflow skill', async () => {
  const base = await Bun.file(join(author, 'module.json')).json();
  const workflow = await Bun.file(join(release, 'author-workflow/module.json')).json();
  expect(base.provides).toEqual({ workspace: '1.1.0', submission: '1.0.0' });
  expect(workflow.provides).toEqual({ proposals: '3.0.0' });
  const names = (items: { name: string }[]) => items.map(item => item.name);
  expect(names(workflow.tools).sort()).toEqual(['plan', 'proposal', 'proposals', 'review', 'revise']);
  for (const tool of names(workflow.tools)) expect(names(base.tools)).not.toContain(tool);
  expect(names(workflow.skills)).toContain('chrona-workflow');
  expect(names(base.skills)).not.toContain('chrona-workflow');
  for (const target of ['author.projects', 'chat.proposal-context', 'chat.proposal-saved']) {
    expect(workflow.uses).toContain(target);
    expect(base.uses).not.toContain(target);
  }
  for (const name of ['projects', 'submission-set']) {
    expect(base.tools).toContainEqual(expect.objectContaining({ name, visibility: ['modules'], agentCallable: false }));
  }
});

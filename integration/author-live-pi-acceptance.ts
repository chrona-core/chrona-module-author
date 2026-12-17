import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { redactSensitiveText } from '../../Chrona/packages/logging/src/redaction-text';
import type { Dialog, Locator, Page } from '../../chrona-module-web/node_modules/playwright';

const workspace = resolve(import.meta.dir, '../..');
const root = join(workspace, 'chrona-module-mind/.local-acceptance/module-creation-audit');
const wire = join(root, 'wire');
const bun = process.execPath;
const pi = process.env.CHRONA_TEST_PI ?? 'pi';
const chrome = process.env.CHRONA_TEST_CHROME;
const guardian = `chrona-process-guardian${process.platform === 'win32' ? '.exe' : ''}`;
const helper = process.env.CHRONA_PROCESS_HELPER ?? join(workspace, 'Chrona', 'packages', 'process', 'bin', `${process.platform}-${process.arch}`, guardian);
const model = process.env.CHRONA_TEST_MODEL ?? 'krill-ai-codex/gpt-6.2-sol';
const modelToolName = (module: string, tool: string) => `m_${module.replaceAll('-', '_')}_${tool.replaceAll('-', '_')}`;
const deadline = Date.now() + 17 * 60_000;
const attempt = new Date().toISOString().replace(/[:.]/g, '-');
const local = join(root, 'attempts', attempt);
const redactorSource = join(workspace, 'Chrona/packages/logging/src/redaction-text.ts');
const inheritedCredentials = Object.entries(process.env).flatMap(([key, value]) =>
  value && value.length >= 8 && /(?:_KEY|_TOKEN|_PASSWORD|_SECRET|_CREDENTIAL)$/.test(key) ? [value] : []);
const redact = (text: string) => redactSensitiveText(inheritedCredentials.reduce((safe, value) => safe.replaceAll(value, '[Redacted]'), text), Number.MAX_SAFE_INTEGER);
const clean = (value: unknown): unknown => {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, nested]) =>
    [key, /^(?:api[_-]?key|token|access[_-]?token|refresh[_-]?token|password|secret|credential|authorization|cookie)$/i.test(key) ? '[Redacted]' : clean(nested)]));
  return value;
};
const json = (value: unknown) => JSON.stringify(clean(value));
const save = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(clean(value), null, 2)}\n`, { mode: 0o600 });
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

function frame(direction: string, log: (key: string, value: unknown) => void) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  const write = (text: string) => {
    if (!text) return;
    try {
      const parsed = JSON.parse(text);
      const scrubbed = clean(parsed);
      log(direction, JSON.stringify(parsed) === JSON.stringify(scrubbed) ? text : `${JSON.stringify(scrubbed)}${text.endsWith('\n') ? '\n' : ''}`);
    } catch { log(direction, redact(text)); }
  };
  return {
    data(chunk: Buffer) {
      pending += decoder.write(chunk);
      let end: number;
      while ((end = pending.indexOf('\n')) >= 0) {
        write(pending.slice(0, end + 1));
        pending = pending.slice(end + 1);
      }
    },
    end() { write(pending + decoder.end()); },
  };
}

function resourceArgument(arg: string) {
  if (arg.length > 4096 || arg.includes('\n') || arg.startsWith('builtin:')) return;
  const candidate = resolve(arg);
  if (!existsSync(candidate)) return;
  const file = realpathSync(candidate);
  const inside = relative(root, file);
  const temporary = /^\/tmp\/chrona-model-[^/]+\/(system\.txt|token-limit\.mjs)$/.test(file);
  if ((!inside || inside.startsWith('..') || isAbsolute(inside)) && !temporary) return;
  if (statSync(file).isFile()) return file;
}

async function tap(wireAttempt: string, args: string[]) {
  let ordinal = readdirSync(wire).reduce((max, name) => Math.max(max, Number(/^run-(\d+)\.jsonl$/.exec(name)?.[1] ?? 0)), 0) + 1;
  let base: string;
  while (true) {
    base = join(wire, `run-${String(ordinal).padStart(3, '0')}`);
    try { closeSync(openSync(`${base}.jsonl`, 'wx', 0o600)); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; ordinal++; }
  }
  const record = (direction: string, value: unknown) => appendFileSync(`${base}.jsonl`, `${JSON.stringify({ at: new Date().toISOString(), direction, value: direction === 'argv' ? clean(value) : value })}\n`);
  const resources = args.flatMap((arg, i) => {
    if (!['--append-system-prompt', '--system-prompt', '-e', '--extension', '--skill', '--tools'].includes(args[i - 1] ?? '')) return [];
    const source = resourceArgument(arg);
    if (!source) return [];
    const copy = `${base}.resource-${i}-${basename(source)}`;
    writeFileSync(copy, redact(readFileSync(source, 'utf8')), { mode: 0o600 });
    return [{ arg: i, source, copy: basename(copy) }];
  });
  const cwd = process.cwd();
  const sessionDir = args[args.indexOf('--session-dir') + 1];
  const captureAttempt = [cwd, sessionDir].flatMap(path => typeof path === 'string' ? /^attempts\/([^/]+)\//.exec(relative(root, path))?.[1] ?? [] : []).at(0) ?? wireAttempt;
  const meta = { ordinal, attempt: captureAttempt, argv: args, cwd, resources, startedAt: new Date().toISOString() };
  save(`${base}.meta.json`, meta);
  record('argv', args);
  const child = spawn(pi, args, { env: { ...process.env, CHRONA_ACCEPTANCE_WIRE: `${base}.jsonl` } });
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  const term = () => forward('SIGTERM');
  const interrupt = () => forward('SIGINT');
  process.on('SIGTERM', term);
  process.on('SIGINT', interrupt);
  const input = frame('stdin', record), output = frame('stdout', record), error = frame('stderr', record);
  process.stdin.on('data', input.data).pipe(child.stdin);
  child.stdin.on('error', error => {
    if ((error as NodeJS.ErrnoException).code !== 'EPIPE') record('tap-error', error.message);
  });
  child.stdout.on('data', output.data).pipe(process.stdout, { end: false });
  child.stderr.on('data', error.data).pipe(process.stderr, { end: false });
  const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((ok, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => ok({ code, signal }));
  });
  process.stdin.unpipe(child.stdin).pause();
  input.end(); output.end(); error.end();
  save(`${base}.meta.json`, { ...meta, code, signal, endedAt: new Date().toISOString() });
  process.off('SIGTERM', term);
  process.off('SIGINT', interrupt);
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
}

function tapExtension() {
  const bridge = join(workspace, 'chrona-module-pi/adapter/resources/chrona-tools.mjs');
  let source = readFileSync(bridge, 'utf8');
  const location = join(local, 'chrona-tools.capture.mjs');
  const seam = '      if (message.binding !== undefined) {';
  assert.equal(source.split(seam).length, 2, `Pi bridge capture seam changed: ${seam}`);
  source = source.replace(seam, `      auditWire("bridge-in", message);\n${seam}`);
  const send = 'connection.send(';
  assert.equal(source.split(send).length, 4, `Pi bridge capture seam changed: ${send}`);
  source = source.replaceAll(send, 'auditSend(');
  const connected = '  try {\n    await connection.ready;';
  assert.equal(source.split(connected).length, 2, 'Pi bridge connection seam changed');
  source = source.replace(connected, `  const auditSend = (message) => {\n    auditWire("bridge-out", message);\n    connection.send(message);\n  };\n${connected}`);
  writeFileSync(location, `import { appendFileSync as wireAppend } from 'node:fs';
import { redactSensitiveText as wireRedact } from ${JSON.stringify(redactorSource)};
const wirePath = process.env.CHRONA_ACCEPTANCE_WIRE;
const wireSecret = process.env.CHRONA_TOOL_CHANNEL_TOKEN;
const auditWire = (direction, value) => {
  if (!wirePath || !wireSecret) return;
  const scrub = (text) => wireRedact(text.replaceAll(wireSecret, '[Redacted]'), Number.MAX_SAFE_INTEGER);
  const record = JSON.stringify({at: new Date().toISOString(), direction, value}, (key, field) =>
    /^(api[_-]?key|token|access[_-]?token|refresh[_-]?token|password|secret|credential|authorization|cookie)$/i.test(key) ? '[Redacted]' : typeof field === 'string' ? scrub(field) : field);
  wireAppend(wirePath, record + '\\n');
};
${source}`, { mode: 0o600 });
  return location;
}

type Row = Record<string, any>;
type RecordLine = { at: string; direction: string; value: any };
type Capture = { file: string; meta: Row; lines: RecordLine[] };
function readCaptures(startedAt: string, chatOnly = false): Capture[] {
  return readdirSync(wire).filter(name => /^run-\d+\.meta\.json$/.test(name)).sort().flatMap(name => {
    const meta = JSON.parse(readFileSync(join(wire, name), 'utf8'));
    if (meta.startedAt < startedAt || meta.attempt !== attempt || (chatOnly && !meta.argv.includes('--append-system-prompt'))) return [];
    const file = name.replace('.meta.json', '.jsonl');
    const lines = readFileSync(join(wire, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
    return [{ file, meta, lines }];
  });
}
function parseRpc(value: string): Row {
  try { return JSON.parse(value); } catch { return {}; }
}
function analyze(captures: Capture[]) {
  return captures.flatMap(({ file, meta, lines }) => {
    let bindings: string | undefined;
    let tools: Row[] = [];
    let current: Row | undefined;
    const runs: Row[] = [];
    for (const { direction, value } of lines) {
      if (direction === 'bridge-in') {
        if ('binding' in value) bindings = value.binding;
        if (value.tools) tools = value.tools;
        if (Array.isArray(value.output) && current) current.references.push(...value.output.flatMap((entry: Row) => typeof entry.reference === 'string' ? entry.reference.split('\n\n') : []));
        continue;
      }
      if (direction !== 'stdin' && direction !== 'stdout') continue;
      const event = parseRpc(value);
      if (direction === 'stdin' && event.type === 'prompt') {
        const prompt = String(event.message ?? '');
        const systemAt = meta.argv.indexOf('--append-system-prompt') + 1;
        const resource = meta.resources.find((r: Row) => r.arg === systemAt);
        const system = systemAt ? resource ? readFileSync(join(wire, resource.copy), 'utf8') : meta.argv[systemAt] : '';
        current = { runId: bindings ?? `${file}:${event.id}`, file, prompt, system, tools, references: [], usage: [], calls: [], assistant: [] };
        runs.push(current);
      }
      if (direction === 'stdout' && current) {
        if (event.type === 'message_end' && event.message?.role === 'assistant') {
          if (event.message.usage) current.usage.push(event.message.usage);
          current.assistant.push(...(event.message.content ?? []).filter((item: Row) => item.type === 'text').map((item: Row) => item.text));
        }
        if (event.type === 'tool_execution_start' || event.type === 'tool_execution_end') current.calls.push(event);
      }
    }
    return runs;
  });
}

async function poll<T>(label: string, read: () => Promise<T>, ready: (value: T) => boolean, timeout = 180_000) {
  const expires = Math.min(Date.now() + timeout, deadline);
  while (true) {
    const current = await read();
    if (ready(current)) return current;
    if (Date.now() >= expires) throw new Error(`Timed out waiting for ${label}`);
    await Bun.sleep(750);
  }
}

export async function verifyReadLaterUi(page: Page, title: string) {
  const main = page.getByRole('main');
  const url = page.getByRole('textbox', { name: /链接|网址|URL/i }).or(page.locator('input[type="url"]')).first();
  if (!await url.isVisible()) await main.getByRole('button', { name: /^(?:添加(?:链接|条目)?|新增(?:链接|条目)?|add(?: link| item)?)$/i }).first().click();
  const dialog = page.getByRole('dialog');
  const form = await dialog.isVisible() ? dialog : main;
  await url.fill('https://example.com/acceptance');
  await form.getByRole('textbox', { name: /标题|Title/i }).first().fill(title);
  await form.getByRole('textbox', { name: /备注|Note/i }).first().fill('通过浏览器添加');
  await form.getByRole('button', { name: /^(?:添加(?:链接|条目)?|保存(?:链接|条目)?|存入|add(?: link| item)?|save(?: link)?)$/i }).last().click();
  const item = page.getByRole('main', { includeHidden: true }).getByText(title, { exact: true });
  await item.waitFor();
  await main.getByRole('button', { name: /标.*已读|mark.*\bread\b/i }).first().click();
  const readFilter = main.getByRole('tab', { name: /^(?:已读|read)$/i }).or(main.getByRole('button', { name: /^(?:已读|read)$/i, pressed: false })).first();
  if (await readFilter.isVisible()) {
    await readFilter.click();
    await item.waitFor();
  } else {
    const readBadge = main.getByText(/(?:^|[·•|]\s*)(?:已读|read)(?:$|\s*[·•|])/i);
    const markUnread = main.getByRole('button', { name: /恢复未读|标.*未读|mark.*unread/i });
    await readBadge.or(markUnread).first().waitFor();
  }
  const acceptNative = (confirmation: Dialog) => { void confirmation.accept(); };
  page.once('dialog', acceptNative);
  try {
    const deleteButton = main.getByRole('button', { name: /删除|delete|remove/i }).first();
    if (await deleteButton.isVisible()) await deleteButton.click();
    else {
      await main.getByRole('button', { name: /更多操作|more actions/i }).filter({ visible: true }).last().click();
      await page.getByRole('menuitem', { name: /删除|delete|remove/i }).first().click();
    }
    const confirm = page.getByRole('alertdialog').or(dialog).getByRole('button', { name: /删除|delete|remove/i });
    await Promise.race([confirm.waitFor(), item.waitFor({ state: 'detached' })]);
    if (await confirm.isVisible()) await confirm.click();
    await item.waitFor({ state: 'detached' });
  } finally { page.off('dialog', acceptNative); }
}

export async function selectReadLaterTag(page: Page, tag: string) {
  const main = page.getByRole('main');
  const select = main.locator('select').filter({ has: page.locator('option').filter({ hasText: tag }) }).last();
  if (await select.count()) {
    await select.selectOption({ label: tag });
  } else {
    const button = main.getByRole('button', { name: tag, exact: true });
    if (!await button.count()) await main.getByRole('combobox', { name: /标签|Tag/i }).last().click();
    if (await button.isVisible()) await button.click();
    else await page.getByRole('option', { name: tag, exact: true }).last().click();
  }
}

async function main() {
  assert.equal(process.env.CHRONA_LIVE_PI, '1', 'Set CHRONA_LIVE_PI=1 to run the real-Pi acceptance');
  assert.equal(Bun.version, '1.4.4');
  assert(process.platform !== 'win32', 'This live acceptance test uses a POSIX shell wrapper.');
  assert(!chrome || existsSync(chrome), 'CHRONA_TEST_CHROME must point to a Chrome executable.');
  assert(Bun.which(helper), 'Build the Chrona process guardian or set CHRONA_PROCESS_HELPER.');
  mkdirSync(wire, { recursive: true, mode: 0o700 });
  mkdirSync(local, { recursive: true, mode: 0o700 });
  const startedAt = new Date().toISOString();
  const originalConsole = { log: console.log, warn: console.warn, error: console.error };
  const log = (level: string, values: unknown[]) => appendFileSync(join(local, 'chrona.log'), `${json({ at: new Date().toISOString(), level, values: values.map(value => value instanceof Error ? value.stack : value) })}\n`, { mode: 0o600 });
  for (const level of ['log', 'warn', 'error'] as const) console[level] = (...values: unknown[]) => log(level, values);
  const status = (message: string) => { log('acceptance', [message]); originalConsole.log(redact(message)); };
  const clientErrors: Row[] = [];
  const results: Row[] = [];
  const screenshots: Row[] = [];
  const facts: Row = { pi, model, chrome, helper };
  const resultFile = join(local, 'results.json');
  const snapshot = () => save(resultFile, { attempt, startedAt, results, facts, screenshots, clientErrors });
  const mark = (scenario: string, name: string, passed: boolean, evidence: unknown) => {
    results.push({ scenario, name, passed, evidence });
    snapshot();
    status(`${scenario} ${passed ? 'PASS' : 'FAIL'} ${name}`);
  };
  let stop = async () => {};
  let captureFailure: (() => Promise<void>) | undefined;
  let phase = 'setup';
  try {
    process.env.CHRONA_PROCESS_HELPER = helper;
    process.env.PATH = [dirname(bun), process.env.PATH].filter(Boolean).join(delimiter);
    process.env.CHRONA_CONFIG_FILE = join(local, 'absent-config.json');
    process.env.HOST = '127.0.0.1';
    delete process.env.CHRONA_PUBLIC_URL;
    const dataDir = join(local, 'data'), platform = join(dataDir, 'platform');
    const databaseUrl = `file:${join(dataDir, 'chrona.db')}`;
    process.env.CHRONA_DATA_DIR = dataDir;
    process.env.DATABASE_URL = databaseUrl;
    const [{ PrismaClient }, { PrismaBunSqlite }, { ensureSqliteDatabase }, { moduleManifestSchema },
      { snapshotModuleMaterial, storeVersionMaterial }, { callSync, kernelOrigin }, { moduleSupervisor }, { createStewardRuntime }, { createServerApp }, { chromium }] = await Promise.all([
      import('../../Chrona/packages/db/src/generated/prisma/client'),
      import('../../Chrona/node_modules/prisma-adapter-bun-sqlite'), import('../../Chrona/packages/db/src/sqlite-migrations'),
      import('../../Chrona/packages/contracts/src/steward'), import('../../Chrona/packages/kernel/src/modules/module-artifacts'),
      import('../../Chrona/packages/kernel/src/modules/module-calls'), import('../../Chrona/packages/kernel/src/modules/module-supervisor'),
      import('../../Chrona/apps/server/src/steward-runtime'), import('../../Chrona/apps/server/src/app'),
      import('../../chrona-module-web/node_modules/playwright'),
    ]);
    mkdirSync(dataDir, { mode: 0o700 });
    ensureSqliteDatabase({ databaseUrl, migrationsDir: join(workspace, 'Chrona/packages/db/prisma/migrations') });
    const db = new PrismaClient({ adapter: new PrismaBunSqlite({ url: databaseUrl }) });
    stop = () => db.$disconnect();
    const { id: ws } = await db.workspace.create({ data: { id: 'ws_default', name: 'Real Pi acceptance' } });
    const modules: Record<string, { id: string; hash: string; register: boolean }> = {};
    const platformSdk = join(platform, 'node_modules/chrona');
    const runtime = createStewardRuntime(db, { dataDir, tickSeconds: 1 });
    stop = async () => { try { await runtime.stop(); } finally { await db.$disconnect(); } };
    assert(existsSync(platformSdk));
    for (const name of ['web', 'chat', 'pi', 'author', 'files', 'notify']) {
      const files = await snapshotModuleMaterial(workspace, `chrona-module-${name}`);
      const manifest = moduleManifestSchema.parse(JSON.parse(Buffer.from(files.find(file => file.path === 'module.json')!.bytes).toString()));
      const hash = await storeVersionMaterial(platform, files);
      const { id } = await db.module.create({ data: { workspaceId: ws, name, activeHash: hash, status: 'active' } });
      await db.moduleVersion.create({ data: { moduleId: id, hash, manifest, source: 'user', status: 'approved', intent: {}, report: {} } });
      modules[name] = { id, hash, register: manifest.register === true };
    }
    const tapCommand = join(local, 'pi-tap.sh');
    writeFileSync(tapCommand, `#!/bin/sh\nexec ${quote(bun)} ${quote(import.meta.filename)} --tap ${quote(attempt)} "$@"\n`, { mode: 0o700 });
    chmodSync(tapCommand, 0o700);
    const tapVersion = Bun.spawnSync([tapCommand, '--version'], { stdout: 'pipe', stderr: 'pipe' });
    assert.equal(tapVersion.exitCode, 0);
    assert.equal(tapVersion.stdout.toString().trim(), '1.8.0');
    const moduleData = (name: string) => join(platform, 'data', modules[name]!.id);
    mkdirSync(moduleData('pi'), { recursive: true, mode: 0o700 });
    save(join(moduleData('pi'), 'pi-host.json'), { command: tapCommand, expectedVersion: '1.8.0', model, thinking: 'low',
      chronaExtension: tapExtension(), processHelper: helper });
    const setupGrant = randomBytes(32).toString('base64url');
    mkdirSync(moduleData('web'), { recursive: true, mode: 0o700 });
    save(join(moduleData('web'), 'web-host.json'), { requireSetupLink: true });
    save(join(moduleData('web'), 'web-setup.json'), { digest: createHash('sha256').update(setupGrant).digest('hex'), expiresAt: Date.now() + 600_000 });
    facts.modules = modules;
    facts.bun = bun;
    const owner = async (target: string, args: Row = {}) => {
      const [name, tool] = target.split('.');
      const { output } = await callSync(runtime.ports, { ...kernelOrigin(ws), caller: { kind: 'owner', via: null } }, { moduleId: modules[name]!.id, tool: tool! }, args);
      return typeof (output as Row)?.json === 'string' ? JSON.parse((output as Row).json) : output;
    };
    const app = await createServerApp({ steward: runtime });
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 120, fetch: (request, server) => app.fetch(request, { server }) });
    const base = server.url.origin;
    stop = async () => { server.stop(true); try { await runtime.stop(); } finally { await db.$disconnect(); } };
    status(`Preparing six approved modules at ${base} (${attempt})`);
    runtime.start();
    const supervisor = moduleSupervisor(runtime.ports);
    for (const [name, { id, hash, register }] of Object.entries(modules)) {
      if (!register) continue;
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline && !['ready', 'failed'].includes(supervisor.registration(id, hash).state)) await Bun.sleep(100);
      assert.equal(supervisor.registration(id, hash).state, 'ready', `${name} registration failed`);
    }
    status(`Chrona listening at ${base} (${attempt})`);
    const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    stop = async () => { try { await browser.close(); } finally { server.stop(true); try { await runtime.stop(); } finally { await db.$disconnect(); } } };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.setItem('chrona.web.language', 'zh-CN'));
    await context.route(/^https?:\/\//, route => new URL(route.request().url()).origin === base ? route.continue() : route.abort('blockedbyclient'));
    const grant = await context.request.post(`${base}/api/web/auth/setup-link`, { data: { token: setupGrant } });
    assert.equal(grant.status(), 200, 'isolated Web setup link');
    const setupPassword = crypto.randomUUID();
    const setup = await context.request.post(`${base}/api/web/auth/setup`, { data: { password: setupPassword } });
    assert.equal(setup.status(), 200, 'isolated Web setup');
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on('pageerror', error => clientErrors.push({ at: page.url(), error: redact(error.message) }));
    captureFailure = async () => {
      const file = join(local, 'blocked-desktop.png');
      await page.screenshot({ path: file, animations: 'disabled', timeout: 3000 });
      screenshots.push({ label: `${phase} interruption`, file });
    };
    const frameBoth = async (number: string, label: string, prepare: (target: Page) => Promise<Locator | undefined>) => {
      const directory = join(local, 'screenshots');
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      for (const [width, height] of [[1440, 900], [390, 844]] as const) {
        const target = await context.newPage();
        await target.setViewportSize({ width, height });
        target.setDefaultTimeout(20_000);
        try {
          const primary = await prepare(target);
          await target.evaluate(() => document.fonts.ready);
          await primary?.scrollIntoViewIfNeeded();
          const action = primary ? await primary.boundingBox() : null;
          const file = join(directory, `keyframe-${number}-${width}x${height}.png`);
          await target.screenshot({ path: file, animations: 'disabled' });
          const layout = await target.evaluate(() => ({ width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
            heading: Array.from(document.querySelectorAll('h1,h2,h3')).map(e => e.textContent?.trim()).filter(Boolean).slice(0, 12),
            overflow: document.documentElement.scrollWidth > innerWidth }));
          screenshots.push({ number, label, file, action, layout });
          snapshot();
          assert.deepEqual([layout.width, layout.height], [width, height], 'keyframe viewport');
        } catch (error) {
          const file = join(directory, `blocked-${number}-${width}x${height}.png`);
          await target.screenshot({ path: file, animations: 'disabled', timeout: 3000 });
          screenshots.push({ label: `${label} interruption`, file });
          throw error;
        } finally { await target.close(); }
      }
    };
    const api = async (path: string) => {
      const response = await context.request.get(`${base}/api/web/${path}`);
      assert(response.ok(), `Web ${path}: HTTP ${response.status()}`);
      return response.json();
    };
    const freshChat = async () => {
      const chat = await owner('chat.create', { requestKey: crypto.randomUUID() });
      const id = chat.id ?? chat.conversation?.id;
      assert(id, `Chat create response lacks conversation ID: ${json(chat)}`);
      return id as string;
    };
    const send = async (target: Page, label: string, id: string, prompt: string) => {
      const current = await poll(`${label} idle Chat`, () => owner('chat.read', { id }), value => !value.active, 20_000);
      const draftSnapshot = { draft: prompt, revision: current.revision, attachmentIds: [], settings: current.settings };
      const key = crypto.randomUUID();
      status(`${label} sending exact prompt through Chat RPC`);
      const admission = await owner('chat.execute', { id, key, kind: 'send', input: { snapshot: draftSnapshot } });
      let runId = admission.active?.key === key ? admission.active.runId : undefined;
      const captured = await poll(`${label} real Chat completion`, async () => {
        if (!runId) {
          const current = await owner('chat.read', { id, cached: true });
          const operation = current.operations?.find((op: Row) => op.key === key);
          if (operation?.status === 'rejected') throw new Error(`Chat declined ${label}: ${redact(operation.error ?? operation.errorCode ?? 'unknown')}`);
          runId = operation?.output?.runId ?? (current.active?.key === key ? current.active.runId : undefined);
        }
        const run = runId && analyze(readCaptures(startedAt, true)).find(run => run.runId === runId && run.prompt === prompt);
        const row = run && await db.run.findUnique({ where: { id: run.runId }, select: { status: true, endedAt: true, error: true } });
        return { run, row };
      }, ({ row }) => Boolean(row?.endedAt), 470_000);
      await target.goto(`${base}/p/chat/main?conversation=${encodeURIComponent(id)}`);
      assert.equal(new URL(target.url()).searchParams.get('conversation'), id, 'same Chat conversation');
      await target.getByText(prompt, { exact: true }).first().waitFor();
      facts[label] = { conversation: id, wire: captured.run!.file, run: captured.run!.runId, ...captured.row, assistant: captured.run!.assistant.join('\n') };
      snapshot();
      status(`${label} ${captured.row?.status} (${captured.run!.file})`);
      assert.equal(captured.row?.status, 'finished', redact(captured.row?.error ?? 'Pi did not finish'));
      return captured.run!;
    };
    const check = async (target: Page, name: string, verify: () => Promise<void>) => {
      try { await verify(); mark(name, 'browser / runtime check', true, facts[name]); }
      catch (error) {
        mark(name, 'browser / runtime check', false, error instanceof Error ? error.message : String(error));
        const file = join(local, 'screenshots', `${name}-failure.png`);
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        try { await target.screenshot({ path: file, timeout: 3000 }); screenshots.push({ label: name, file }); }
        catch (screenshotError) { log('screenshot-error', [screenshotError]); }
        snapshot();
      }
    };
    const openApproval = async (target: Page, id: string, title: string) => {
      await target.goto(`${base}/today?approval=${encodeURIComponent(id)}`);
      const card = target.getByRole('article').filter({ has: target.getByRole('heading', { name: title, exact: true }) });
      const approve = card.getByRole('button', { name: '批准', exact: true });
      await approve.waitFor();
      return approve;
    };
    const activate = async (target: Page, label: string, name: string, oldHash?: string) => {
      const found = await poll(`${label} candidate approval or activation`, async () => {
        const module = await db.module.findUnique({ where: { workspaceId_name: { workspaceId: ws, name } } });
        if (!module) return;
        const approval = await db.approval.findFirst({ where: { moduleId: module.id, action: 'activate_module', status: 'open' }, orderBy: { createdAt: 'desc' } });
        if (approval || (module.activeHash && module.activeHash !== oldHash)) return { module, approval };
      }, Boolean, 75_000);
      assert(found);
      const { module, approval } = found;
      if (!oldHash) assert(approval, `${label} first activation must request approval`);
      if (approval) {
        await frameBoth(label, 'Web Today activation approval', target => openApproval(target, approval.id, approval.title));
        const approve = await openApproval(target, approval.id, approval.title);
        const resolved = target.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === `/api/web/approvals/${approval.id}/resolve`);
        await approve.click();
        const response = await resolved;
        assert(response.ok(), `Approval response: HTTP ${response.status()} ${redact(await response.text())}`);
      }
      const active = await poll(`${label} active module`, () => db.module.findUniqueOrThrow({ where: { id: module.id } }),
        row => row.status === 'active' && Boolean(row.activeHash && row.activeHash !== oldHash), 45_000);
      const version = await db.moduleVersion.findUniqueOrThrow({ where: { moduleId_hash: { moduleId: active.id, hash: active.activeHash! } } });
      facts[label] = { approval: approval?.id ?? null, name: active.name, id: active.id, previous: oldHash ?? null, hash: active.activeHash, manifest: version.manifest, report: version.report };
      mark(label, approval ? 'approved in Web Today and activated' : 'auto-activated', true, { id: active.id, hash: active.activeHash, approval: approval?.id });
      return active;
    };
    const pagesFor = async (name: string) => (await api('pages') as Row[]).filter(item => item.module === name);
    const allPagesFor = async (name: string) => (await Promise.all([
      pagesFor(name),
      ...['modal', 'inline'].map(async surface => (await api(`pages?surface=${surface}`) as Row[]).filter(item => item.module === name)),
    ])).flat();
    const moduleCalls = (run: Row, app: Row) => {
      const names = (app.manifest.tools as Row[]).map(tool => modelToolName(app.name, tool.name));
      return run.calls.filter((event: Row) => event.type === 'tool_execution_end' && !event.isError && names.includes(event.toolName));
    };
    const openApp = (registration: Row) => async (target: Page) => {
      await target.goto(`${base}/p/${registration.module}/${registration.id}`);
      const root = target.getByRole('main');
      await root.locator('input, button, select').first().waitFor();
      return undefined;
    };
    const layoutCheck = async (label: string, registration: Row, text: string, deletedTitle?: string) => {
      await frameBoth(label, 'Registered read-later application', async target => {
        await openApp(registration)(target);
        await target.getByText(text, { exact: true }).first().waitFor();
        if (deletedTitle) assert.equal(await target.getByText(deletedTitle, { exact: true }).count(), 0, 'Deleted item returned after reload');
        return undefined;
      });
      assert(screenshots.filter(item => item.number === label).every(item => !item.layout.overflow), 'page scrolls horizontally');
    };
    const seedTitle = 'Bun 文档';
    const uiTitle = '验收用阅读条目';
    const start = '帮我做个稍后阅读的小应用，能存链接、标题和一句备注，可以标已读或删除，平时我在聊天里发链接也能直接帮我存进去。';
    const saveLink = '帮我把 https://bun.sh 标题 Bun 文档 备注 查 SQLite 用法 存进稍后阅读';
    const update = '再加个标签筛选（比如技术、论文、杂谈），方便我按分类挑着看。';
    const headless = '给我加个查指定目录里哪几个文件或子文件夹最占空间的小工具，不用做网页，以后我在聊天里问你哪里占满了你能直接查就行。';
    const inspect = `帮我查一下 ${JSON.stringify(join(workspace, 'Chrona', 'packages'))} 里最占空间的前三个子目录`;
    const submittedName = (run: Row) => {
      const completed = run.calls.findLast((event: Row) => event.type === 'tool_execution_end' && event.toolName === 'm_author_submit' && !event.isError);
      if (!completed) return;
      const args = run.calls.find((event: Row) => event.type === 'tool_execution_start' && event.toolCallId === completed.toolCallId)?.args;
      return args?.target?.name ?? args?.item?.name ?? args?.input?.item?.name;
    };
    const initial = async (target: Page, label: string, chat: string, prompt: string) => {
      let run = await send(target, label, chat, prompt);
      if (!submittedName(run) && /[？?]\s*$|请.{0,20}确认|想先.{0,12}确认/.test(run.assistant.at(-1) ?? '')) {
        run = await send(target, `${label}-confirmation`, chat, '直接按最简洁实用的方式做就行');
      }
      const name = submittedName(run);
      assert(typeof name === 'string' && !Object.hasOwn(modules, name), `${label}: no new app submission on the wire`);
      return name;
    };
    const headlessPage = await context.newPage();
    headlessPage.setDefaultTimeout(20_000);
    headlessPage.on('pageerror', error => clientErrors.push({ at: headlessPage.url(), error: redact(error.message) }));
    const ac1 = check(page, 'AC-1', async () => {
      const chat = await freshChat();
      const name = await initial(page, 'AC-1-create', chat, start);
      const app = await activate(page, 'AC-1-first-approval', name);
      const [registration] = await poll('read-later Web registration', () => pagesFor(app.name), rows => rows.length > 0, 20_000);
      await check(page, 'AC-1-UI-mutations', async () => {
        await openApp(registration)(page);
        await verifyReadLaterUi(page, uiTitle);
        facts['AC-1-UI-mutations'] = { added: uiTitle, markedRead: true, deleted: true };
      });
      await check(page, 'AC-1-Chat-save', async () => {
        const run = await send(page, 'AC-1-save-link', chat, saveLink);
        const calls = moduleCalls(run, facts['AC-1-first-approval']);
        await openApp(registration)(page);
        await page.getByText(seedTitle, { exact: true }).first().waitFor();
        await page.getByText('查 SQLite 用法').first().waitFor();
        const link = page.getByRole('link', { name: seedTitle, exact: true }).first();
        assert.equal(new URL((await link.getAttribute('href'))!).origin, 'https://bun.sh');
        assert(calls.length, 'No successful read-later tool call in Chat');
        facts['AC-1-Chat-save'] = { title: seedTitle, note: '查 SQLite 用法', href: await link.getAttribute('href'), calls };
      });
      await check(page, 'AC-1-first-app', () => layoutCheck('AC-1-first-app', registration, seedTitle, uiTitle));
      await send(page, 'AC-1-update', chat, update);
      const updated = await activate(page, 'AC-1-upgrade', app.name, app.activeHash!);
      const [newRegistration] = await poll('updated Web page registration', () => pagesFor(updated.name), rows => rows.some(row => row.hash === updated.activeHash), 20_000);
      await check(page, 'AC-1-updated-app', () => layoutCheck('AC-1-updated-app', newRegistration, seedTitle));
      await check(page, 'AC-1-tags', async () => {
        await openApp(newRegistration)(page);
        const main = page.getByRole('main');
        const retainedLink = main.getByRole('link', { name: seedTitle, exact: true }).first();
        await retainedLink.waitFor();
        assert.equal(await retainedLink.getAttribute('href'), facts['AC-1-Chat-save'].href);
        await main.getByText(facts['AC-1-Chat-save'].note).first().waitFor();
        await selectReadLaterTag(page, '论文');
        await main.getByText(seedTitle, { exact: true }).first().waitFor({ state: 'hidden' });
        await page.reload();
        await main.getByText(seedTitle, { exact: true }).first().waitFor();
        facts['AC-1-tags'] = { retained: seedTitle, excludedFromPaper: true };
      });
      assert(!results.some(result => result.scenario.startsWith('AC-1-') && !result.passed), 'An AC-1 browser check failed');
    });
    const ac2 = check(headlessPage, 'AC-2', async () => {
      const chat = await freshChat();
      const name = await initial(headlessPage, 'AC-2-create', chat, headless);
      const app = await activate(headlessPage, 'AC-2-first-approval', name);
      const registered = await allPagesFor(app.name);
      const listed = (await api('modules') as Row[]).find(row => row.id === app.id);
      facts['AC-2-page-inventory'] = { modulesList: listed, manifest: facts['AC-2-first-approval'].manifest, pages: registered };
      assert(listed, 'Activated headless module is missing from the Web module inventory');
      assert.equal(registered.length, 0, 'Headless module registered Web pages');
      mark('AC-2', 'headless module registers zero Web pages', true, facts['AC-2-page-inventory']);
      const out = await send(headlessPage, 'AC-2-use', chat, inspect);
      const calls = moduleCalls(out, facts['AC-2-first-approval']);
      const packages = join(workspace, 'Chrona/packages');
      const du = (flags: string[]) => {
        const result = Bun.spawnSync(['du', ...flags, packages], { stdout: 'pipe', stderr: 'pipe' });
        assert.equal(result.exitCode, 0, redact(result.stderr.toString()));
        return result.stdout.toString().trim().split('\n').map(line => {
          const [size, path] = line.split('\t');
          return { size: Number(size), path };
        }).filter(row => row.path !== packages && row.path).sort((a, b) => b.size - a.size).slice(0, 3);
      };
      const apparent = du(['-b', '--max-depth=1']);
      const disk = du(['-B1', '--max-depth=1']);
      facts['AC-2-sizes'] = { calls, assistant: out.assistant, apparent, disk };
      snapshot();
      assert(calls.length, 'Chat did not call the newly activated tool');
      const output = json(calls);
      assert([apparent, disk].some(expected => expected.length === 3 && expected.every(row => output.includes(basename(row.path!)) && output.includes(String(row.size)))),
        'Tool output lacks exact sizes and names from independent du');
      const answer = out.assistant.findLast((text: string) => [apparent, disk].some(expected => expected.every(row => text.includes(basename(row.path!)))));
      assert(answer, 'Chat final answer lacks the three largest directories');
      const answerDirectory = basename(apparent[0]!.path!);
      await frameBoth('AC-2-chat-result', 'Chat result from the registered disk usage tool', async target => {
        await target.goto(`${base}/p/chat/main?conversation=${encodeURIComponent(chat)}`);
        const result = target.getByText(answerDirectory, { exact: false }).filter({ visible: true }).last();
        await result.waitFor();
        return result;
      });
    });
    await Promise.all([ac1, ac2]);
  } catch (error) {
    mark(phase, 'execution interrupted', false, error instanceof Error ? error.message : String(error));
    try { await captureFailure?.(); }
    catch (captureError) { log('screenshot-error', [captureError]); }
    throw error;
  } finally {
    try { await stop(); } finally {
      const captures = readCaptures(startedAt);
      save(join(local, 'wire-audit.json'), { captures: captures.map(({ file, meta }) => ({ file, meta })), runs: analyze(captures) });
      snapshot();
      for (const level of ['log', 'warn', 'error'] as const) console[level] = originalConsole[level];
      status(`Real Pi artifacts: ${local}`);
      if (results.some(result => !result.passed)) process.exitCode = 1;
    }
  }
}

if (import.meta.main) {
  const [, , ...args] = Bun.argv;
  try {
    if (args.shift() === '--tap') await tap(args.shift()!, args);
    else await main();
  } catch (error) {
    console.error(redact(error instanceof Error ? error.stack ?? error.message : String(error)));
    process.exitCode = 1;
  }
}

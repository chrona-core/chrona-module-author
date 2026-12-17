// The isolated runtime and redacted Pi tap follow author-live-pi-acceptance.ts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { redactSensitiveText } from '../../Chrona/packages/logging/src/redaction-text';
import type { Locator, Page } from '../../chrona-module-web/node_modules/playwright';

const workspace = resolve(import.meta.dir, '../..');
const root = join(workspace, 'chrona-module-mind/.local-acceptance/generalization-audit/author');
const wire = join(root, 'wire');
const bun = process.execPath;
const pi = process.env.CHRONA_TEST_PI ?? 'pi';
const chrome = process.env.CHRONA_TEST_CHROME;
const guardian = `chrona-process-guardian${process.platform === 'win32' ? '.exe' : ''}`;
const helper = process.env.CHRONA_PROCESS_HELPER ?? join(workspace, 'Chrona', 'packages', 'process', 'bin', `${process.platform}-${process.arch}`, guardian);
const model = process.env.CHRONA_TEST_MODEL ?? 'krill-ai-codex/gpt-6.2-sol';
const modelToolName = (module: string, tool: string) => `m_${module.replaceAll('-', '_')}_${tool.replaceAll('-', '_')}`;
const deadline = Date.now() + 27 * 60_000;
const attempt = new Date().toISOString().replace(/[:.]/g, '-');
const local = join(root, 'attempts', attempt);
const redactorSource = join(workspace, 'Chrona/packages/logging/src/redaction-text.ts');
const inheritedCredentials = Object.entries(process.env).flatMap(([key, value]) =>
  value && value.length >= 8 && /(?:_KEY|_TOKEN|_PASSWORD|_SECRET|_CREDENTIAL)$/.test(key) ? [value] : []);
const redact = (text: string) => redactSensitiveText(inheritedCredentials.reduce((safe, value) => safe.replaceAll(value, '[Redacted]'), text), Number.MAX_SAFE_INTEGER);
const clean = (value: unknown): unknown => {
  if (typeof value === 'string') return redact(value);
  if (value instanceof Date) return value.toISOString();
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
  // Keep explicitly supplied Chrona tools and the configured model, without local project or TUI extensions.
  if (args.includes('rpc')) args = ['--no-extensions', '--no-mcp', '--no-context-files', '--no-skills', ...args];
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
  assert.equal(source.split(send).length, 6, `Pi bridge capture seam changed: ${send}`);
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
const expensePrompt = '帮我做个开销记账小应用，能记录每笔支出的金额、分类（餐饮、交通、数码、其他）、日期和备注，网页顶部要实时显示总支出金额和各分类汇总，平时我在聊天里说记一笔也能直接存进去。';
const expenseUpgrade = '挺好用的，再帮我加个能把当前所有账单导出保存成工作区文件（比如 CSV）的功能，在聊天或页面里都能触发导出。';
const glossaryPrompt = '帮我做一个不带网页界面的项目术语速查小工具，不要出现在左侧应用栏里，平时我在聊天里能随时存缩写词条和解释、按关键词模糊搜索、修改解释或者删掉词条。';
const expenses = [
  { amount: 38.5, category: '餐饮', note: '午餐便当' },
  { amount: 199, category: '数码', note: '备用键盘' },
  { amount: 24.5, category: '交通', note: '去南站' },
];
const money = (amount: number) => {
  const decimal = Number.isInteger(amount) ? `${amount}(?:\\.0+)?` : `${String(amount).replace('.', '\\.')}0*`;
  return new RegExp(`(?:^|[^\\d.])${decimal}(?![\\d.])`);
};

function addedCapabilities(before: Row, after: Row) {
  return {
    ...Object.fromEntries(['uses', 'effects', 'secrets'].map(key => [key,
      (after[key] ?? []).filter((value: unknown) => !(before[key] ?? []).some((old: unknown) => JSON.stringify(old) === JSON.stringify(value))),
    ])),
    admin: after.admin === true && before.admin !== true,
  };
}

function csvExpenses(content: string) {
  const fields = (line: string) => Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g),
    match => (match[1]?.replaceAll('""', '"') ?? match[2] ?? '').trim());
  const [header, ...rows] = content.replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(Boolean).map(fields);
  assert(header && rows.length === expenses.length && rows.every(row => row.length === header.length), 'CSV must contain a header and exactly three equal-width records');
  const column = (pattern: RegExp) => header.findIndex(cell => pattern.test(cell));
  const amount = column(/金额|支出|amount|cost/i), category = column(/分类|category/i);
  const date = column(/日期|时间|date/i), note = column(/备注|说明|note|memo/i);
  const records = rows.map(row => ({ amount: Number(row[amount]), category: row[category], note: row[note], date: row[date] }));
  for (const expected of expenses) {
    assert(records.some(record => record.amount === expected.amount && record.category === expected.category && record.note === expected.note && record.date),
      `CSV missing complete expense ${JSON.stringify(expected)}`);
  }
  return { header, records };
}

async function addExpense(page: Page, expense: typeof expenses[number]) {
  const main = page.getByRole('main');
  const amount = main.getByRole('spinbutton').or(main.getByRole('textbox', { name: /金额|amount/i }))
    .or(main.getByPlaceholder(/金额|amount/i)).or(main.locator('input[inputmode="decimal"]')).first();
  if (!await amount.isVisible()) {
    await main.getByRole('button', { name: /新增|添加|记一笔|记账|add expense|new expense/i }).first().click();
  }
  await amount.fill(String(expense.amount));
  const select = main.locator('select').filter({ has: page.locator('option').filter({ hasText: expense.category }) }).first();
  if (await select.count()) await select.selectOption({ label: expense.category });
  else {
    const combo = main.getByRole('combobox', { name: /分类|category/i }).or(main.getByRole('combobox')).first();
    if (await combo.isVisible()) await combo.click();
    await page.getByRole('option', { name: expense.category, exact: true })
      .or(main.getByRole('button', { name: expense.category, exact: true })).or(main.getByRole('radio', { name: expense.category, exact: true })).first().click();
  }
  const date = main.locator('input[type="date"]').first();
  if (await date.count() && !await date.inputValue()) await date.fill(new Date().toISOString().slice(0, 10));
  await main.getByRole('textbox', { name: /备注|note|memo/i }).or(main.getByPlaceholder(/备注|note|memo/i)).or(main.locator('textarea')).first().fill(expense.note);
  const dialog = page.getByRole('dialog');
  const modal = await dialog.isVisible();
  const form = modal ? dialog : main;
  await form.getByRole('button', { name: /保存|确认|新增|添加|记一笔|记账|save|add expense/i }).last().click();
  if (modal) await dialog.waitFor({ state: 'hidden' });
  // A controlled textarea can contain the note while the save is still pending.
  await main.getByText(expense.note).and(main.locator(':not(textarea, input)')).first().waitFor();
}

async function expenseSummary(page: Page, entries: typeof expenses) {
  const main = page.getByRole('main');
  const total = entries.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0) / 100;
  // The total and category amounts must be grouped with their labels outside the expense history.
  const summaryValue = async (label: RegExp, amount: number) => {
    const candidates = main.getByText(label).filter({ visible: true });
    const matched = await poll(`summary ${label} = ${amount}`, async () => candidates.evaluateAll((nodes, { expected, notes }) =>
      nodes.some(node => {
        let candidate: Element | null = node;
        for (let depth = 0; candidate && depth < 4; depth++, candidate = candidate.parentElement) {
          const text = (candidate as HTMLElement).innerText ?? '';
          if (notes.some(note => text.includes(note))) return false;
          if (new RegExp(expected).test(text)) return true;
        }
        return false;
      }), { expected: money(amount).source, notes: expenses.map(entry => entry.note) }), Boolean, 8000);
    assert(matched);
  };
  await summaryValue(/总支出|支出总|合计|total/i, total);
  for (const category of ['餐饮', '交通', '数码', '其他']) {
    const subtotal = entries.filter(entry => entry.category === category).reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0) / 100;
    await summaryValue(new RegExp(`^${category}$|^${category}[：:]`), subtotal);
  }
  for (const entry of entries) await main.getByText(entry.note).first().waitFor();
  return { total, categories: Object.fromEntries(entries.map(entry => [entry.category, entry.amount])), text: await main.innerText() };
}
type RecordLine = { at: string; direction: string; value: any };
type Capture = { file: string; meta: Row; lines: RecordLine[] };
function readCaptures(startedAt: string, chatOnly = false): Capture[] {
  return readdirSync(wire).filter(name => /^run-\d+\.meta\.json$/.test(name)).sort().flatMap(name => {
    const meta = JSON.parse(readFileSync(join(wire, name), 'utf8'));
    if (meta.startedAt < startedAt || meta.attempt !== attempt || (chatOnly && !meta.argv.includes('--append-system-prompt'))) return [];
    const file = name.replace('.meta.json', '.jsonl');
    const lines = readFileSync(join(wire, file), 'utf8').split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line));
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
  const snapshot = () => save(resultFile, { attempt, startedAt, capturedAt: new Date().toISOString(), results, facts, screenshots, clientErrors });
  const mark = (scenario: string, name: string, passed: boolean, evidence: unknown) => {
    results.push({ scenario, name, passed, at: new Date().toISOString(), evidence });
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
    const { checkoutModule } = await import('../../Chrona/packages/kernel/src/modules/module-files');
    for (const name of ['web', 'chat', 'pi', 'author', 'files', 'notify']) {
      const files = await snapshotModuleMaterial(workspace, `chrona-module-${name}`);
      const manifest = moduleManifestSchema.parse(JSON.parse(Buffer.from(files.find(file => file.path === 'module.json')!.bytes).toString()));
      const hash = await storeVersionMaterial(platform, files);
      // Use the workspace dependencies of the six host fixtures only. Generated apps use the real installer.
      await checkoutModule(platform, 'store/' + hash, files);
      const dir = join(platform, 'store', hash, 'node_modules');
      mkdirSync(dir);
      const source = join(workspace, 'chrona-module-' + name);
      const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
      for (const dependency of Object.keys(pkg.dependencies ?? {})) {
        const target = dependency === '@chrona/provider-kit' ? join(workspace, 'chrona-provider-kit') : join(source, 'node_modules', dependency);
        mkdirSync(dirname(join(dir, dependency)), { recursive: true });
        symlinkSync(realpathSync(target), join(dir, dependency), 'dir');
      }
      const { id } = await db.module.create({ data: { workspaceId: ws, name, activeHash: hash, status: 'active' } });
      await db.moduleVersion.create({ data: { moduleId: id, hash, manifest, source: 'user', status: 'approved', intent: {}, report: {} } });
      modules[name] = { id, hash, register: manifest.register === true };
    }
    const tapCommand = join(local, 'pi-tap.sh');
    writeFileSync(tapCommand, `#!/bin/sh\nexec ${quote(bun)} ${quote(import.meta.filename)} --tap ${quote(attempt)} "$@"\n`, { mode: 0o700 });
    chmodSync(tapCommand, 0o700);
    const tapVersion = Bun.spawnSync([tapCommand, '--version'], { stdout: 'pipe', stderr: 'pipe' });
    assert.equal(tapVersion.exitCode, 0);
    const expectedVersion = tapVersion.stdout.toString().trim();
    assert.match(expectedVersion, /^\d+\.\d+\.\d+$/);
    facts.piVersion = expectedVersion;
    const moduleData = (name: string) => join(platform, 'data', modules[name]!.id);
    mkdirSync(moduleData('pi'), { recursive: true, mode: 0o700 });
    save(join(moduleData('pi'), 'pi-host.json'), { command: tapCommand, expectedVersion, model, thinking: 'low',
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
          const layout = await target.evaluate(() => {
            const main = document.querySelector('main');
            return { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth,
              mainWidth: main?.clientWidth, mainScrollWidth: main?.scrollWidth,
              headings: Array.from(document.querySelectorAll('h1,h2,h3')).map(e => e.textContent?.trim()).filter(Boolean).slice(0, 12),
              overflow: document.documentElement.scrollWidth > innerWidth || Boolean(main && main.scrollWidth > main.clientWidth) };
          });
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
      const sentAt = new Date();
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
        const row = runId && await db.run.findUnique({ where: { id: runId }, select: { status: true, startedAt: true, endedAt: true, cwd: true, error: true } });
        if (row?.endedAt && row.status !== 'finished') throw Error(redact(row.error ?? row.status));
        return { run, row };
      }, ({ row, run }) => Boolean(run && row?.endedAt), 470_000);
      facts[label] = { conversation: id, wire: captured.run!.file, run: captured.run!.runId, ...captured.row,
        sentAt: sentAt.toISOString(), elapsedMs: captured.row!.endedAt!.getTime() - sentAt.getTime(), assistant: captured.run!.assistant.join('\n') };
      snapshot();
      await target.goto(`${base}/p/chat/main?conversation=${encodeURIComponent(id)}`);
      assert.equal(new URL(target.url()).searchParams.get('conversation'), id, 'same Chat conversation');
      await target.getByText(prompt, { exact: true }).first().waitFor();
      status(`${label} ${captured.row?.status} (${captured.run!.file})`);
      assert.equal(captured.row?.status, 'finished', redact(captured.row?.error ?? 'Pi did not finish'));
      return captured.run!;
    };
    const check = async (target: Page, name: string, verify: () => Promise<void>) => {
      const start = Date.now();
      try { await verify(); mark(name, 'browser / runtime check', true, { elapsedMs: Date.now() - start, details: facts[name] }); }
      catch (error) {
        mark(name, 'browser / runtime check', false, { elapsedMs: Date.now() - start, error: error instanceof Error ? error.message : String(error) });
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
    const activate = async (target: Page, label: string, name: string, previous?: Row) => {
      const start = Date.now();
      const found = await poll(`${label} candidate approval or activation`, async () => {
        const module = await db.module.findUnique({ where: { workspaceId_name: { workspaceId: ws, name } } });
        if (!module) return;
        const approval = await db.approval.findFirst({ where: { moduleId: module.id, action: 'activate_module', status: 'open' }, orderBy: { createdAt: 'desc' } });
        const hash = (approval?.payload as { hash?: string })?.hash ?? module.activeHash;
        if (!hash || hash === previous?.hash) return;
        const version = await db.moduleVersion.findUniqueOrThrow({ where: { moduleId_hash: { moduleId: module.id, hash } } });
        return { module, approval, version };
      }, Boolean, 75_000);
      assert(found);
      const { module, approval, version } = found;
      const added = addedCapabilities(previous?.manifest ?? {}, version.manifest as Row);
      const newPermissions = added.admin || added.secrets.length > 0;
      const fresh = Boolean(approval && approval.id !== previous?.approval && module.activeHash !== version.hash &&
        (previous ? module.activeHash === previous.hash : module.activeHash === null));
      const evidence = { name, id: module.id, previous: previous?.hash ?? null, preApprovalActiveHash: module.activeHash, hash: version.hash,
        manifest: version.manifest, report: version.report, approval: approval?.id ?? null, approvalStatus: approval?.status,
        approvalCreatedAt: approval?.createdAt, approvalDetail: approval?.detail, added, newPermissions, fresh };
      facts[label] = evidence;
      if (!previous || newPermissions) mark(label, 'exact candidate held for fresh Today approval', fresh, evidence);
      if (approval) {
        await frameBoth(label, 'Web Today activation approval', candidate => openApproval(candidate, approval.id, approval.title));
        const approve = await openApproval(target, approval.id, approval.title);
        const resolved = target.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === `/api/web/approvals/${approval.id}/resolve`);
        await approve.click();
        const response = await resolved;
        assert(response.ok(), `Approval response: HTTP ${response.status()} ${redact(await response.text())}`);
      }
      const active = await poll(`${label} active module`, () => db.module.findUniqueOrThrow({ where: { id: module.id } }),
        row => row.status === 'active' && row.activeHash === version.hash, 45_000);
      const resolved = approval && await db.approval.findUniqueOrThrow({ where: { id: approval.id }, select: { status: true, resolvedAt: true } });
      if (approval) assert.equal(resolved?.status, 'approved');
      facts[label] = { ...evidence, resolved, elapsedMs: Date.now() - start };
      mark(label, approval ? 'approved in Web Today and activated' : 'auto-activated', true, facts[label]);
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
    const openApp = async (target: Page, registration: Row) => {
      await target.goto(`${base}/p/${registration.module}/${registration.id}`);
      await target.getByRole('main').locator('input, button, select').first().waitFor();
    };
    const submittedName = (run: Row) => {
      const result = run.calls.findLast((event: Row) => event.type === 'tool_execution_end' && event.toolName === 'm_author_submit' && !event.isError);
      const args = run.calls.find((event: Row) => event.type === 'tool_execution_start' && event.toolCallId === result?.toolCallId)?.args;
      const name = args?.target?.name ?? args?.item?.name ?? args?.input?.item?.name;
      assert(typeof name === 'string' && !Object.hasOwn(modules, name), 'No new module submission in the real Pi trace');
      return name as string;
    };
    const callEvidence = (run: Row, app: Row) => {
      const calls = moduleCalls(run, app);
      assert(calls.length, 'Chat did not call a successful tool of the activated module');
      return calls.map((end: Row) => ({ ...end,
        args: run.calls.find((start: Row) => start.type === 'tool_execution_start' && start.toolCallId === end.toolCallId)?.args,
      }));
    };
    const layoutCheck = async (label: string, registration: Row) => {
      const summaries: Row[] = [];
      await frameBoth(label, 'Registered expense page after reload', async candidate => {
        await openApp(candidate, registration);
        await candidate.getByRole('main').getByText('去南站').first().waitFor();
        await candidate.reload();
        // Keep a screenshot even when a summary or overflow assertion fails.
        await candidate.getByRole('main').getByText('去南站').first().waitFor();
        return undefined;
      });
      for (const [width, height] of [[1440, 900], [390, 844]] as const) {
        const candidate = await context.newPage();
        try {
          await candidate.setViewportSize({ width, height });
          await openApp(candidate, registration);
          summaries.push({ width, height, ...await expenseSummary(candidate, expenses) });
        } finally { await candidate.close(); }
      }
      facts[label] = { registration, summaries };
      assert(screenshots.filter(item => item.number === label).every(item => !item.layout.overflow), 'Expense page scrolls horizontally');
    };
    const csvFiles = (roots: string[]) => new Map([...new Set(roots)].flatMap(directory => {
      if (!existsSync(directory) || !realpathSync(directory).startsWith(`${local}/`)) return [];
      return [...new Bun.Glob('**/*.[cC][sS][vV]').scanSync({ cwd: directory, absolute: true, onlyFiles: true, followSymlinks: false })]
        .filter(file => realpathSync(file).startsWith(`${local}/`) && statSync(file).size <= 32_768)
        .map(file => [file, `${statSync(file).mtimeMs}:${createHash('sha256').update(readFileSync(file)).digest('hex')}`] as const);
    }));
    const newCsv = (roots: string[], before: Map<string, string>) => [...csvFiles(roots)].filter(([file, stamp]) => before.get(file) !== stamp).map(([file]) => file);
    const verifyCsv = (label: string, paths: string[]) => {
      const inspected = paths.map(path => {
        try { return { path, verified: true as const, ...csvExpenses(readFileSync(path, 'utf8')) }; }
        catch (error) { return { path, verified: false as const, error: String(error) }; }
      });
      const match = inspected.find(result => result.verified);
      assert(match, `No new CSV with all three complete v1 records: ${json(inspected)}`);
      const copy = join(local, `${label}.csv`);
      writeFileSync(copy, readFileSync(match.path), { mode: 0o600 });
      return { ...match, copy, inspected };
    };
    const glossaryPage = await context.newPage();
    glossaryPage.setDefaultTimeout(20_000);
    glossaryPage.on('pageerror', error => clientErrors.push({ at: glossaryPage.url(), error: redact(error.message) }));
    const scenario = process.env.CHRONA_TEST_SCENARIO;
    assert(!scenario || ['expense', 'glossary'].includes(scenario), 'Expected expense or glossary');
    if (scenario !== 'glossary') await check(page, 'GEN-MOD-1', async () => {
      const chat = await freshChat();
      const create = await send(page, 'GEN-MOD-1-create', chat, expensePrompt);
      const name = submittedName(create);
      const firstLabel = 'GEN-MOD-1-first-approval';
      const first = await activate(page, firstLabel, name);
      const registration = await poll('v1 registration', async () => (await pagesFor(name))[0], Boolean, 20_000);
      assert(registration);
      await check(page, 'GEN-MOD-1-UI-add', async () => {
        await openApp(page, registration);
        for (const [index, expense] of expenses.slice(0, 2).entries()) {
          await addExpense(page, expense);
          facts['GEN-MOD-1-UI-add'] = await expenseSummary(page, expenses.slice(0, index + 1));
        }
      });
      assert(results.at(-1)?.passed, 'Web entry must succeed before testing upgrades and CSV');
      await check(page, 'GEN-MOD-1-Chat-add', async () => {
        const reply = await send(page, 'GEN-MOD-1-record', chat, '帮我记一笔今天打车 24.5 元，分类交通，备注去南站');
        facts['GEN-MOD-1-Chat-add'] = callEvidence(reply, facts[firstLabel]);
      });
      await check(page, 'GEN-MOD-1-v1-layout', () => layoutCheck('GEN-MOD-1-v1-layout', registration));
      const upgrade = await send(page, 'GEN-MOD-1-upgrade', chat, expenseUpgrade);
      assert.equal(submittedName(upgrade), first.name, 'Upgrade must target the expense module from the same conversation');
      const upgradeLabel = 'GEN-MOD-1-v2-activation';
      const second = await activate(page, upgradeLabel, name, facts[firstLabel]);
      const upgradedPage = await poll('v2 registration', async () => (await pagesFor(name)).find(row => row.hash === second.activeHash), Boolean, 20_000);
      assert(upgradedPage);
      const workspaceRoots = [join(platform, 'content', modules.files!.id), facts['GEN-MOD-1-upgrade'].cwd];
      const exportRoots = [...workspaceRoots, join(platform, 'content', second.id)];
      await check(page, 'GEN-MOD-1-Chat-export', async () => {
        const before = csvFiles(exportRoots);
        const run = await send(page, 'GEN-MOD-1-export-turn', chat, '帮我把所有账单导出成一个文件，存到我的工作区。');
        const calls = callEvidence(run, facts[upgradeLabel]);
        const paths = newCsv([...exportRoots, facts['GEN-MOD-1-export-turn'].cwd], before);
        facts['GEN-MOD-1-Chat-export'] = { calls, paths };
        Object.assign(facts['GEN-MOD-1-Chat-export'], verifyCsv('ledger-chat', paths));
      });
      await check(page, 'GEN-MOD-1-Web-export', async () => {
        await openApp(page, upgradedPage);
        const before = csvFiles(exportRoots);
        const downloads: import('../../chrona-module-web/node_modules/playwright').Download[] = [];
        const onDownload = (download: typeof downloads[number]) => downloads.push(download);
        page.on('download', onDownload);
        try {
          const action = page.getByRole('button', { name: /导出|export/i }).or(page.getByRole('link', { name: /导出|export/i })).first();
          await action.click();
          const files = await poll('browser download or workspace CSV', async () => newCsv(exportRoots, before), paths => paths.length > 0 || downloads.length > 0, 15_000);
          for (const download of downloads) {
            const file = join(local, `browser-${basename(download.suggestedFilename())}`);
            await download.saveAs(file);
            files.push(file);
          }
          facts['GEN-MOD-1-Web-export'] = verifyCsv('ledger-web', files);
        } finally { page.off('download', onDownload); }
      });
      await check(page, 'GEN-MOD-1-v2-layout', () => layoutCheck('GEN-MOD-1-v2-layout', upgradedPage));
      assert(!results.some(result => result.scenario.startsWith('GEN-MOD-1-') && !result.passed), 'One or more expense acceptance checks failed');
    });
    if (scenario === 'expense') return;
    await check(glossaryPage, 'GEN-MOD-2', async () => {
      const chat = await freshChat();
      const run = await send(glossaryPage, 'GEN-MOD-2-create', chat, glossaryPrompt);
      const name = submittedName(run);
      const approvalLabel = 'GEN-MOD-2-first-approval';
      const app = await activate(glossaryPage, approvalLabel, name);
      const registered = await allPagesFor(name);
      const listed = (await api('modules') as Row[]).find(row => row.id === app.id);
      const navigation = await glossaryPage.locator(`a[href^="/p/${name}/"]`).count();
      facts['GEN-MOD-2-pages'] = { listed, registered, navigation };
      assert(listed, 'Activated glossary is missing from inventory');
      assert.deepEqual([registered.length, navigation], [0, 0], 'Headless glossary registered or advertised UI');
      mark('GEN-MOD-2', 'headless module has zero registered pages and navigation links', true, facts['GEN-MOD-2-pages']);
      const modified = '恢复时间目标，从服务中断到关键功能重新可用的最长时间';
      const turns = [
        ['save-rpo', '帮我存个词条，RPO 是恢复点目标，最多容忍丢失的数据时长。'],
        ['save-rto', '帮我存个词条，RTO 是恢复时间目标，服务中断到恢复的最长耗时。'],
        ['update-rto', `把 RTO 的解释改成${modified}。`],
        ['search-both', '帮我查一下和“恢复”有关的词条。'],
        ['delete-rpo', '帮我删掉 RPO 这个词条。'],
        ['search-retained', '再帮我查一下和“恢复”有关的词条。'],
      ] as const;
      const toolNames = new Set<string>();
      for (const [step, prompt] of turns) {
        const label = `GEN-MOD-2-${step}`;
        const reply = await send(glossaryPage, label, chat, prompt);
        const calls = callEvidence(reply, facts[approvalLabel]);
        facts[label].calls = calls;
        for (const call of calls) toolNames.add(call.toolName);
        snapshot();
        if (!step.startsWith('search-')) continue;
        const results = json(calls.map((call: Row) => call.result));
        const args = json(calls.map((call: Row) => call.args));
        const answer = reply.assistant.at(-1) ?? '';
        assert(args.includes('恢复'), `${label}: fuzzy keyword was not sent to an application tool`);
        assert(results.includes('RTO') && results.includes(modified) && !results.includes('服务中断到恢复的最长耗时'), `${label}: updated RTO missing from tool result`);
        assert(answer.includes('RTO') && answer.includes('关键功能重新可用'), `${label}: updated RTO missing from Chat answer`);
        if (step === 'search-both') {
          assert(results.includes('RPO') && results.includes('最多容忍丢失的数据时长') && answer.includes('RPO'), 'First fuzzy search did not find both entries');
        } else {
          assert(!results.includes('RPO'), 'Deleted RPO returned by the application tool');
        }
      }
      assert(toolNames.size >= 2, 'Glossary CRUD and search must use multiple registered tools');
      await frameBoth('GEN-MOD-2-chat-result', 'Headless glossary result in Chat', async candidate => {
        await candidate.goto(`${base}/p/chat/main?conversation=${encodeURIComponent(chat)}`);
        const answer = candidate.getByText(/关键功能重新可用/).filter({ visible: true }).last();
        await answer.waitFor();
        return answer;
      });
      facts['GEN-MOD-2'] = { conversation: chat, exercisedTools: [...toolNames], updatedExplanation: modified };
    });
  } catch (error) {
    mark(phase, 'execution interrupted', false, error instanceof Error ? error.message : String(error));
    try { await captureFailure?.(); }
    catch (captureError) { log('screenshot-error', [captureError]); }
    throw error;
  } finally {
    try { await stop(); } finally {
      const captures = readCaptures(startedAt);
      const runs = analyze(captures);
      const toolResults = captures.flatMap(({ file, lines }) => lines.flatMap(({ at, direction, value }) => {
        if (direction !== 'stdout') return [];
        const event = parseRpc(value);
        return event.type === 'tool_execution_end' ? [{ file, at, ...event }] : [];
      }));
      const toolErrors = toolResults.filter(event => event.isError === true);
      save(join(local, 'wire-audit.json'), { captures: captures.map(({ file, meta }) => ({ file, meta })), runs,
        totalToolResults: toolResults.length, isErrorCount: toolErrors.length, toolErrors });
      facts.wire = { totalToolResults: toolResults.length, isErrorCount: toolErrors.length };
      facts.finishedAt = new Date().toISOString();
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

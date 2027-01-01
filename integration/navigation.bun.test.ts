import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { moduleManifestSchema, type AgentRunTool, type ProviderRunInput, type RuntimeStart } from '../../Chrona/packages/contracts/src/steward';
import { createScriptSandbox } from '../../Chrona/packages/host/src/runtime/script-sandbox';
import { moduleProtocol } from '../../Chrona/packages/kernel/src/__testing__/module-protocol.fixture';
import { selectTestVersion } from '../../Chrona/packages/kernel/src/__testing__/module-release-test-fixture';
import { testDb } from '../../Chrona/packages/kernel/src/__testing__/test-db';
import { testProviderPorts } from '../../Chrona/packages/kernel/src/__testing__/test-provider';
import { snapshotModuleMaterial, storeVersionMaterial } from '../../Chrona/packages/kernel/src/modules/module-artifacts';
import { callSync, kernelOrigin } from '../../Chrona/packages/kernel/src/modules/module-calls';
import { checkoutModule } from '../../Chrona/packages/kernel/src/modules/module-files';
import { moduleSupervisor } from '../../Chrona/packages/kernel/src/modules/module-supervisor';
import { createTick } from '../../Chrona/packages/kernel/src/runtime/tick';

const release = process.env.CHRONA_TEST_RELEASE ?? resolve(import.meta.dir, '../../release');
const author = ['author.checkout', 'author.deliver', 'author.template', 'author.validate', 'author.validation-report'];
const workflow = ['author-workflow.plan', 'author-workflow.proposal', 'author-workflow.proposals', 'author-workflow.revise'];
type Start = ProviderRunInput & Pick<RuntimeStart, 'moduleSkillFiles' | 'moduleSkills' | 'toolSelection'>;

test('[AUTHOR-030] [KERNEL-252] packaged guides follow active applications, not Run selections or entry prompts', async () => {
  await using cleanup = new AsyncDisposableStack();
  const dataDir = await mkdtemp(join(tmpdir(), 'author-navigation-'));
  cleanup.defer(() => rm(dataDir, { recursive: true, force: true }));
  const db = testDb({ root: dataDir });
  cleanup.defer(() => db.$disconnect());
  const moduleSdk = resolve(import.meta.dir, '../../Chrona/packages/app-sdk');
  const sandbox = createScriptSandbox({ executionMode: 'trusted-local', dataDir, moduleSdk });
  const starts: Start[] = [];
  const ports = await testProviderPorts({ db, dataDir, moduleSdk, publicUrl: null, now: () => new Date(),
    sandbox: { ...sandbox.health, ...sandbox }, provider: {
      name: 'offline', async health() { return { available: true, sandboxed: false, error: null }; },
      start(input) {
        starts.push(input);
        return { async inject() {}, async abort() {}, done: Promise.resolve({ outcome: 'finished' as const, sessionId: null, error: null }) };
      },
    } });
  const supervisor = moduleSupervisor(ports), tick = createTick(ports);
  cleanup.defer(() => supervisor.stop());
  const workspaceId = (await db.workspace.create({ data: { name: 'Navigation' } })).id;
  const guides: string[] = [];
  async function register(name: 'author' | 'author-workflow') {
    const platform = join(dataDir, 'platform');
    const files = await snapshotModuleMaterial(release, name, { verifyTree: true });
    const hash = await storeVersionMaterial(platform, files);
    await checkoutModule(platform, `store/${hash}`, files);
    const root = join(platform, 'store', hash);
    const manifest = moduleManifestSchema.parse(await Bun.file(join(root, 'module.json')).json());
    const app = await db.module.create({ data: { workspaceId, name, status: 'paused', dataSchema: manifest.data.schema } });
    await db.moduleVersion.create({ data: { moduleId: app.id, hash, manifest, source: 'user', status: 'approved', intent: {}, report: {} } });
    await selectTestVersion(ports, app.id, hash);
    const now = ports.now().toISOString();
    await supervisor.deliver(app.id, hash, { trigger: { kind: 'register', id: 'register', firedAt: now }, now, params: {} });
    const skills = manifest.skills ?? [];
    const names = skills.map(skill => skill.name);
    if (name === 'author') {
      expect(names).toContain('chrona-develop');
      expect(names).not.toContain('chrona-workflow');
    } else expect(names).toEqual(['chrona-workflow']);
    guides.push(...skills.map(skill => join(root, skill.entry)));
    return app.id;
  }
  const protocol = moduleProtocol('navigation-entry', 'service Tools { rpc Open(Empty) returns (Empty); } message Empty {}');
  // Two independently admitted callers; the foreground fixture also supplies Workflow's Chat dependency.
  async function entry(name: string, uses: string[]) {
    const app = await db.module.create({ data: { workspaceId, name } });
    const hash = await protocol.install(ports, app, protocol.manifest({ version: '0.1.0', name,
      entry: 'index.ts', tests: ['test.ts'], effects: [], uses: ['agent.run', 'agent.list-tools', ...uses],
      ...(name === 'chat' && { provides: { conversations: '2.0.0' } }),
      tools: [{ name: 'open', description: 'Open', visibility: ['modules'], method: protocol.method('Open') }] }));
    return { ...kernelOrigin(workspaceId), caller: { kind: 'module' as const, module: name, moduleId: app.id, hash } };
  }
  const foreground = await entry('chat', ['author.template', 'author.deliver', 'author-workflow.plan']);
  const background = await entry('maintenance', ['author.checkout']);
  async function run(lane: 'foreground' | 'background', available: string[], selected: string[]) {
    const origin = lane === 'foreground' ? foreground : background;
    const items: { label: string; target: AgentRunTool }[] = [];
    let cursor: string | undefined;
    do {
      const page = (await callSync(ports, origin, 'agent.list-tools', cursor ? { cursor } : {})).output as { items: typeof items; nextCursor?: string };
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    expect(items.map(item => item.label).filter(label => /^author(?:-workflow)?\./.test(label)).sort()).toEqual([...available].sort());
    const tools = selected.map(label => items.find(item => item.label === label)!.target);
    const prompt = 'Inspect the project';
    await callSync(ports, origin, 'agent.run', { prompt, lane, tools }, { key: crypto.randomUUID() });
    expect((await tick()).failures).toEqual([]);
    await tick.settled({ includeRuns: true });
    expect(starts).toHaveLength(1);
    const input = starts.pop()!;
    expect(input).toMatchObject({ lane, prompt, resources: 'configured' });
    expect(input.toolSelection?.items.map(tool => tool.name)).toEqual(selected.map(label => `m_${label.replace(/[.-]/g, '_')}`));
    expect(input.moduleSkills).toBeUndefined();
    expect([...(input.moduleSkillFiles ?? [])].sort()).toEqual([...guides].sort());
    return input.systemPrompt;
  }

  const baseline = await run('foreground', [], []);
  expect(baseline).not.toMatch(/chrona-(develop|workflow)|m_author_|For Chrona app development/);
  const moduleId = await register('author');
  expect(await run('foreground', author, [])).toBe(baseline);
  await expect(callSync(ports, background, 'agent.run', { prompt: 'Denied', tools: [{ moduleId, tool: 'template' }] },
    { key: 'unauthorized' })).rejects.toMatchObject({ code: 'forbidden' });
  const create = await run('foreground', author, ['author.template', 'author.deliver']);
  const modify = await run('background', author, ['author.checkout']);
  await register('author-workflow');
  const plan = await run('foreground', [...author, ...workflow], ['author-workflow.plan', 'author.template']);
  expect([create, modify, plan]).toEqual([baseline, '', baseline]);
}, 20_000);

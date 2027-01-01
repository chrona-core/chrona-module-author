import { expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startModule } from 'chrona/testing';
import compile from '../../Chrona/packages/host/src/runtime/compile-declaration';
import { matchesContract } from '@chrona/contracts/steward';
import { moduleAdmission } from '../../Chrona/packages/kernel/src/modules/module-call-admission';
import { observationChat } from '../../chrona-module-chat/test-support/observation-chat';
import chatConfig from '../../chrona-module-chat/module.config';
const release = join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dir,'../../release'),'author-workflow');
const manifest = await Bun.file(join(release,'module.json')).json();
const target = { ...compile(chatConfig), id: 'chat' };
const tools = ['proposal-context', 'proposal-saved'];

test('[CHAT-099] compiled Author Workflow grants exactly the two proposal calls on Chat 2', () => {
  expect(manifest.uses.filter(use => use.startsWith('chat.'))).toEqual(tools.map(tool => `chat.${tool}`));
  expect(target.provides.conversations).toBe('2.0.0');
  const admits = moduleAdmission(manifest);
  const range = manifest.requires['chat.conversations'];
  expect(range).toBe('^2.0.0');
  for (const version of ['2.0.0', '1.3.0', '3.0.0']) {
    // Mandatory dependency versions are checked on activation; moduleAdmission checks optional ranges only.
    const allowed = target.tools.filter(tool => matchesContract(version,range) && admits({ visibility: ["owner"], ...tool }, { ...target, provides: { conversations: version } }));
    expect(allowed.map(tool => tool.name)).toEqual(version === '2.0.0' ? tools : []);
  }
});

// Exercise the wire separately from admission so a range mismatch cannot hide payload drift.
test('[CHAT-099] Author Workflow SDK requests round-trip through Chat handlers and descriptors', async () => {
  const chat = await observationChat('chat');
  const root = await mkdtemp(join(tmpdir(), 'author-chat-'));
  const env = { CHRONA_MODULE: root, CHRONA_DATA: join(root, 'data'), CHRONA_CONTENT: join(root, 'content') };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const author = { kind: 'module', module: 'author-workflow', moduleId: 'fixture-author', hash: 'a'.repeat(64) } as const;
  const calls: unknown[] = [];
  try {
    const current = chat.store.work((await chat.create('proposal')).id);
    current.settings.tools = [{ moduleId: author.moduleId, tool: 'plan' }];
    chat.store.save(current);
    const run = (await chat.send(current, 'turn', 'plan')).active!.runId!;
    for (const tool of tools) {
      const args = tool === 'proposal-context' ? { run } : { run, id: 'unauthorized', version: 1 };
      await expect(chat.tool(tool, args, { ...author, moduleId: 'other' })).rejects.toMatchObject({ code: 'forbidden' });
      await expect(chat.tool(tool, args, author, { executionRunId: run })).rejects.toMatchObject({ code: 'forbidden' });
      await expect(chat.tool(tool, { ...args, run: 'inactive' }, author)).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(chat.store.work(current.id).proposalKey).toBeFalsy();
    await mkdir(env.CHRONA_DATA);
    await mkdir(env.CHRONA_CONTENT);
    await cp(release,root,{recursive:true});
    Object.assign(process.env, env);
    const runtime = await startModule('index.ts', { self: { name: 'author-workflow', moduleId: author.moduleId, hash: author.hash },
      stubs: Object.fromEntries(tools.map(tool => [`chat.${tool}`, async (args: Record<string, unknown>) => {
        const result = await chat.tool(tool, args, author);
        calls.push({ tool, args, result });
        return result;
      }])) });
    try {
      const now = new Date().toISOString();
      const reply = await runtime.send({ now, params: {}, trigger: { kind: 'tool', id: 'plan', firedAt: now,
        caller: { kind: 'module', module: 'chat', moduleId: 'chat', hash: 'b'.repeat(64) },
        args: { title: 'Private', content: 'Only visible in Workflow' },
        call: { id: 'plan-call', key: null, attempt: 1, chain: [], executionRunId: run } } });
      expect(reply.error).toBeUndefined();
      const { id, version } = reply.result!.result;
      expect(version).toBe(1);
      expect(calls).toEqual([
        { tool: tools[0], args: { run }, result: { runs: [run] } },
        { tool: tools[1], args: { run, id, version }, result: { ok: true } },
      ]);
      expect(chat.store.work(current.id)).toMatchObject({ proposalRunId: run, proposalKey: `${id}:1` });
    } finally { await runtime.stop(); }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    chat.close();
    await rm(root, { recursive: true, force: true });
  }
});

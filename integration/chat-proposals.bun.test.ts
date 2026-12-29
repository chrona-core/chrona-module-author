import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startModule } from 'chrona/testing';
import compile from '../../Chrona/packages/host/src/runtime/compile-declaration';
import { moduleAdmission } from '../../Chrona/packages/kernel/src/modules/module-call-admission';
import { observationChat } from '../../chrona-module-chat/test-support/observation-chat';
import chatConfig from '../../chrona-module-chat/module.config';
import authorConfig from '../module.config';

const manifest = compile(authorConfig);
const target = { ...compile(chatConfig), id: 'chat' };
const tools = ['proposal-context', 'proposal-saved'];

test('[CHAT-099] compiled Author grants exactly the two proposal calls on Chat 2', () => {
  expect(manifest.uses.filter(use => use.startsWith('chat.'))).toEqual(tools.map(tool => `chat.${tool}`));
  expect(target.provides.conversations).toBe('2.0.0');
  const admits = moduleAdmission(manifest);
  for (const version of ['2.0.0', '1.3.0', '3.0.0']) {
    const allowed = target.tools.filter(tool => admits({ visibility: ["owner"], ...tool }, { ...target, provides: { conversations: version } }));
    expect(allowed.map(tool => tool.name)).toEqual(version === '2.0.0' ? tools : []);
  }
});

// Exercise the wire separately from admission so a range mismatch cannot hide payload drift.
test('[CHAT-099] Author SDK requests round-trip through Chat handlers and descriptors', async () => {
  const chat = await observationChat('chat');
  const root = await mkdtemp(join(tmpdir(), 'author-chat-'));
  const env = { CHRONA_MODULE: root, CHRONA_DATA: join(root, 'data'), CHRONA_CONTENT: join(root, 'content') };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const author = { kind: 'module', module: 'author', moduleId: 'fixture-author', hash: 'a'.repeat(64) } as const;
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
    await Bun.write(join(root, 'module.json'), JSON.stringify({ effects: [], ...manifest }));
    await symlink(join(import.meta.dir, '../index.ts'), join(root, 'index.ts'));
    Object.assign(process.env, env);
    const runtime = await startModule('index.ts', { self: { name: 'author', moduleId: author.moduleId, hash: author.hash },
      stubs: Object.fromEntries(tools.map(tool => [`chat.${tool}`, async (args: Record<string, unknown>) => {
        const result = await chat.tool(tool, args, author);
        calls.push({ tool, args, result });
        return result;
      }])) });
    try {
      const now = new Date().toISOString();
      const reply = await runtime.send({ now, params: {}, trigger: { kind: 'tool', id: 'plan', firedAt: now,
        caller: { kind: 'module', module: 'chat', moduleId: 'chat', hash: 'b'.repeat(64) },
        args: { title: 'Private', content: 'Only visible in Author' },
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

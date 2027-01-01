import { expect, test } from 'bun:test';
import { agentCoverageHint } from './validate';
const base = { tools: [{ name: 'list', agentCallable: false }] };
test('page-only tools receive a non-blocking Agent coverage hint', () => {
  expect(agentCoverageHint(base, true)).toMatchObject({ name: 'agent-coverage', ok: true });
  expect(agentCoverageHint(base, true)?.guidance).toContain('chat');
  expect(agentCoverageHint(base, false)).toBeUndefined();
  expect(agentCoverageHint({ tools: [{ name: 'list', agentCallable: true }] }, true)).toBeUndefined();
  expect(agentCoverageHint(base, true, false)).toBeUndefined();
});

test('the private SDK reader alone is not a business tool', () => {
  const reader = { name: 'page-assets', agentCallable: false };
  expect(agentCoverageHint({ tools: [reader] }, true)).toBeUndefined();
  expect(agentCoverageHint({ tools: [reader, ...base.tools] }, true)?.ok).toBe(true);
  expect(agentCoverageHint({ tools: [reader, { name: 'list' }] }, true)).toBeUndefined();
});

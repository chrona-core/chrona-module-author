import assert from 'node:assert/strict';
import { change, tools } from './src/checklist';
import { layout, pages, provideSidebar } from './src/pages';

const manifest = await Bun.file('module.json').json();
assert.deepEqual(manifest.tools.map((tool: { name: string }) => tool.name), tools);
const addId = crypto.randomUUID();
const records = change([], 'add', { id: addId, title: '  第一条事项  ' });
assert.equal(change(records, 'add', { id: addId, title: '第一条事项' }), records);
const [{ id, title }] = records;
assert.equal(title, '  第一条事项  ');
const longTitle = '  标题  '.repeat(200);
assert.equal(change(records, 'rename', { id, title: longTitle })[0].title, longTitle);
assert.throws(() => change(records, 'rename', { id, title: '   ' }));
assert.deepEqual(change(records, 'rename', { id, title: '新标题' }), [{ id, title: '新标题' }]);
assert.deepEqual(change(records, 'remove', { id }), []);
const javascript = await Bun.file('dist/page.js').text();
// [WEB-073] Main and optional read-only extension have separate capabilities.
const registered = pages(manifest, javascript);
assert.deepEqual(registered.map(page => page.id), provideSidebar ? ['main', 'sidebar'] : ['main']);
assert.equal(registered[0].layout, layout);
assert.deepEqual(registered[0].tools, tools);
if (provideSidebar) {
  const panel = registered[1];
  assert('match' in panel && panel.surface === 'inline' && panel.match.slot === 'workspace.sidebar');
  assert.deepEqual(panel.tools, ['list']);
}
const source = new Bun.Transpiler({ loader: 'js' }).scan(javascript);
assert(source.exports.includes('default'));
assert(source.imports.some(entry => entry.path === '@chrona/web-ui'));
assert(source.imports.every(entry => ['@chrona/web-ui', 'react', 'react/jsx-runtime'].includes(entry.path)));
assert(Buffer.byteLength(javascript) <= 256 * 1024);

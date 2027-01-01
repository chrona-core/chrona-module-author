import assert from 'node:assert/strict';
import { change, tools } from './src/checklist';
import { createHash } from 'node:crypto';
import { layout, provideSidebar } from './src/pages';

const manifest = await Bun.file('module.json').json();
assert.deepEqual(manifest.tools.map((tool: { name: string }) => tool.name), [...tools, 'page-assets']);
const reader = manifest.tools.find((tool: { name: string }) => tool.name === 'page-assets');
assert(reader.readOnly && reader.agentCallable === false);
assert.deepEqual(reader.visibility, ['modules']);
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
// [WEB-073] Check the SDK's actual output, not a second registration implementation.
const { pages: registered, assets } = await Bun.file('page-registration.json').json();
const files = await Bun.file('page-assets.json').json();
for (const asset of [assets.javascript, assets.css]) {
  const bytes = await Bun.file(files[asset.name]).bytes();
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256);
}
const javascript = await Bun.file(files[assets.javascript.name]).text();
const ids = provideSidebar ? ['main', 'sidebar'] : ['main'];
assert.deepEqual(manifest.registrationKeys['web.page-set'], ids);
assert.deepEqual(registered.map((page: { id: string }) => page.id), ids);
assert.equal(registered[0].title, manifest.name);
assert.equal(registered[0].description, manifest.description);
assert.equal(registered[0].props.layout, layout);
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

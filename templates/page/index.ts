import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chrona, on } from 'chrona';
import manifest from './module.json';
import { change, tools, type RecordItem } from './src/checklist';

on('activated', async () => {
  const web = chrona.dependencies.web;
  if (!web) throw Error('此页面需要已启用的 Web 应用。');
  await chrona.call({ moduleId: web, tool: 'page-set' }, {
    id: 'main', title: manifest.name, description: manifest.description.slice(0, 160), icon: 'folder', layout: 'document', tools,
    javascript: readFileSync(join(chrona.paths.module, 'dist/page.js'), 'utf8'),
  });
  return {};
});

on('tool', event => {
  const file = join(chrona.paths.data, 'checklist.json');
  const items: RecordItem[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const next = change(items, event.id, event.args);
  if (next !== items) {
    writeFileSync(`${file}.tmp`, JSON.stringify(next));
    renameSync(`${file}.tmp`, file);
  }
  return { result: { items: next } };
});

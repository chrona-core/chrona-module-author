import { readFileSync } from 'node:fs';
import { storage } from 'chrona/storage';
import { join } from 'node:path';
import { chrona, on } from 'chrona';
import manifest from './module.json';
import { change, type RecordItem } from './src/checklist';
import { pages } from './src/pages';

on('register', async () => {
  const web = chrona.dependencies.web;
  if (!web) throw Error('此页面需要已启用的 Web 应用。');
  const javascript = readFileSync(join(chrona.paths.module, 'dist/page.js'), 'utf8');
  for (const page of pages(manifest, javascript)) {
    await chrona.call({ moduleId: web, tool: 'page-set' }, page);
  }
  return {};
});

on('tool', event => {
  const saved = storage.kv.get('checklist');
  const items = saved === undefined ? [] : saved;
  if (!Array.isArray(items) || !items.every((item): item is RecordItem =>
    !!item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' && typeof item.title === 'string')) {
    throw Error('清单数据格式无效。');
  }
  const next = change(items, event.id, event.args);
  if (next !== items) storage.kv.set('checklist', next);
  return { result: { items: next } };
});

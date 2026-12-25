import { storage } from 'chrona/storage';
import { defineHandlers } from 'chrona';
import type config from './module.config';
import { change, type RecordItem } from './src/checklist';

const checklist = storage.resource('checklist', 'kv');

function update(tool: string, args: Record<string, unknown>) {
  const saved = checklist.get('checklist');
  const items = saved === undefined ? [] : saved;
  if (!Array.isArray(items) || !items.every((item): item is RecordItem =>
    !!item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' && typeof item.title === 'string')) {
    throw Error('清单数据格式无效。');
  }
  const next = change(items, tool, args);
  if (next !== items) checklist.set('checklist', next);
  return { items: next };
}

export default defineHandlers<typeof config>({
  list() { return update('list', {}); },
  add(args) { return update('add', args); },
  rename(args) { return update('rename', args); },
  remove(args) { return update('remove', args); },
});

export type RecordItem = { id: string; title: string };
export const tools = ['list', 'add', 'rename', 'remove'];

export function change(items: RecordItem[], tool: string, args: Record<string, unknown>): RecordItem[] {
  if (tool === 'list') return items;
  if (tool !== 'add' && tool !== 'rename' && tool !== 'remove') throw Error('未知的清单操作。');
  const title = typeof args.title === 'string' ? args.title.trim() : '';
  if (tool !== 'remove' && (!title || title.length > 200)) throw Error('标题须为 1 到 200 个字符。');
  if (tool === 'add') {
    const id = args.id;
    if (typeof id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) throw Error('Invalid item ID.');
    // A lost reply may be retried even when the item was subsequently renamed.
    if (items.some(item => item.id === id)) return items;
    return [...items, { id, title }];
  }
  if (!items.some(item => item.id === args.id)) throw Error('找不到这条事项，请刷新页面。');
  if (tool === 'remove') return items.filter(item => item.id !== args.id);
  return items.map(item => item.id === args.id ? { ...item, title } : item);
}

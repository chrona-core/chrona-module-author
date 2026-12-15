import { tools } from './checklist';

// Choose the main layout and independently opt into sharing a read-only summary.
export const layout: 'document' | 'workspace' = 'document';
export const provideSidebar = false;

export function pages(app: { name: string; description: string }, javascript: string) {
  const common = { title: app.name, description: app.description.slice(0, 160), icon: 'folder', javascript };
  const main = { ...common, id: 'main', layout, props: { layout }, tools };
  if (!provideSidebar) return [main];
  return [main, { ...common, id: 'sidebar', layout: 'document', surface: 'inline',
    match: { slot: 'workspace.sidebar' }, tools: ['list'] }];
}

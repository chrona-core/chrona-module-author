import { tools } from './checklist';

// Choose the main layout and independently opt into sharing a read-only summary.
export const layout: 'document' | 'workspace' = 'document';
export const provideSidebar = false;

const main = { layout, props: { layout }, tools };
const sidebar = { layout: 'document' as const, surface: 'inline' as const, match: { slot: 'workspace.sidebar' }, tools: ['list'] };
export const registrations = { main, ...(provideSidebar ? { sidebar } : {}) };

export function pages(app: { name: string; description: string }, javascript: string) {
  const common = { title: app.name, description: app.description.slice(0, 160), icon: 'folder', javascript };
  return Object.entries(registrations).map(([id, page]) => ({ id, ...common, ...page }));
}

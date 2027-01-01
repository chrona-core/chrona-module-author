import { tools } from './checklist';

// Choose the main layout and independently opt into sharing a read-only summary.
export const layout: 'document' | 'workspace' = 'document';
export const provideSidebar = false;

const main = { layout, props: { layout }, tools };
const sidebar = { layout: 'document' as const, surface: 'inline' as const, match: { slot: 'workspace.sidebar' }, tools: ['list'] };
export const presentation = provideSidebar ? { registrations: { main, sidebar } } : main;

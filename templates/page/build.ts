import { mkdir } from 'node:fs/promises';
import manifest from './module.json';
import { buildChronaPage } from '@chrona/web-ui/build-page';

const { javascript } = await buildChronaPage({ entry: './src/App.tsx', module: manifest.name });
await mkdir('dist', { recursive: true });
await Bun.write('dist/page.js', javascript);

import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { moduleMaterialDigest } from '../../Chrona/packages/kernel/src/modules/module-artifacts';
import { packageMaterial } from '../distribution';
import { materialSummary, type MaterialFile } from '../material';

for (const compiled of [false, true]) test(`Author stage digest above 1 MiB matches kernel receipt (${compiled ? 'artifacts' : 'interpreted'})`, () => {
  const files: MaterialFile[] = [{ path: 'module.json', bytes: Buffer.from(JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: 'fixture', entry: 'z.ts', effects: [], keepAlive: true, tools: [] })) }, { path: 'z.ts', bytes: Buffer.alloc(1024 * 1024 + 1, 97) }, { path: 'a.ts', bytes: Buffer.from('source') }];
  const artifacts: { path: string; sha256: string; executable: boolean }[] = [];
  if (compiled) {
    const bytes = Buffer.from([0, 255, 1]);
    files.push({ path: 'bin/tool', bytes, executable: true });
    artifacts.push({ path: 'bin/tool', sha256: createHash('sha256').update(bytes).digest('hex'), executable: true });
  }
  files.push({ path: 'chrona-material.json', bytes: Buffer.from(JSON.stringify({ schema: 1, source: ['module.json', 'a.ts', 'z.ts'], artifacts, build: { commands: compiled ? ['build'] : [], toolchain: 'test', target: 'test' } })) });
  expect(packageMaterial('fixture', files, { kind: 'local', label: 'digest regression' }).metadata.materialDigest).toBe(moduleMaterialDigest(files));
  expect(materialSummary(files).materialDigest).toBe(moduleMaterialDigest(files));
  expect(materialSummary([...files].reverse()).materialDigest).toBe(moduleMaterialDigest(files));
});

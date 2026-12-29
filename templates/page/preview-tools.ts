import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// Keep a single snapshot of the compiled files for both validation and display.
export async function previewMaterials(root: string, id: string) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(id)) throw Error('Invalid Protobuf material id');
  const prefix = `contracts/protobuf/${id}/`;
  const files = new Map<string, Uint8Array>();
  async function read(path: string, limit: number) {
    const file = join(root, path);
    if (await realpath(file) !== file) throw Error(`Unsafe release path: ${path}`);
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error(`Invalid release file: ${path}`);
      return { bytes: await handle.readFile(), executable: Boolean(stat.mode & 0o111) };
    } finally { await handle.close(); }
  }
  const record = JSON.parse((await read('chrona-material.json', 2 * 1024 * 1024)).bytes.toString('utf8'));
  const artifacts = record.artifacts.filter((entry: { path: string }) => entry.path.startsWith('contracts/protobuf/'));
  let remaining = 256 * 1024 * 1024;
  for (const item of artifacts) {
    const path = item.path;
    if (!path.startsWith(prefix) || files.has(path) || !/^(descriptor\.bin|schema\/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\.jsonschema\.strict\.bundle\.json)$/.test(path.slice(prefix.length))) {
      throw Error(`Unexpected Protobuf file: ${path}`);
    }
    const { bytes, executable } = await read(path, Math.min(remaining, 64 * 1024 * 1024));
    if (executable !== (item.executable ?? false) || createHash('sha256').update(bytes).digest('hex') !== item.sha256) {
      throw Error(`Protobuf artifact differs from its record: ${path}`);
    }
    remaining -= bytes.byteLength;
    files.set(path, bytes);
  }
  if (!files.has(prefix + 'descriptor.bin')) throw Error('Missing Protobuf descriptor');
  for (const dir of ['contracts/protobuf/', prefix, prefix + 'schema/']) {
    const path = join(root, dir).replace(/\/$/, '');
    if (await realpath(path) !== path) throw Error('Unsafe Protobuf directory');
    for (const name of await readdir(path)) {
      if (dir + name !== prefix.slice(0, -1) && dir + name !== prefix + 'schema' && !files.has(dir + name)) {
        throw Error(`Unlisted Protobuf file: ${dir + name}`);
      }
    }
  }
  const packageFiles = {
    id,
    entries: () => [...files.keys()],
    read: (path: string) => {
      const bytes = files.get(path);
      if (!bytes) throw Error(`Missing Protobuf material entry: ${path}`);
      return new Uint8Array(bytes);
    },
    // Keep the small read-only lookup used by older page preview helpers.
    get: (path: string) => files.get(path),
  };
  return packageFiles;
}

export async function previewTools(file: string) {
  const raw = await Bun.file(file).json();
  const methods = raw.protobuf?.methods;
  const legacy = raw.manifestVersion === 1 && !('protobuf' in raw);
  if (legacy && raw.tools.some((tool: object) => 'method' in tool)) throw Error('Unexpected inline method');
  if (!legacy && (raw.manifestVersion !== 2 || !methods || 'descriptor' in raw.protobuf || 'schemas' in raw.protobuf)) {
    throw Error('Expected a compact Protobuf reference');
  }
  const files = legacy ? undefined : await previewMaterials(dirname(resolve(file)), raw.protobuf.id);
  const { manifest, contracts } = files
    ? (await import('chrona/protobuf')).parseModuleManifest(raw, files)
    : { manifest: raw, contracts: undefined };
  if (files && !contracts) throw Error('Protobuf contracts unavailable');
  function schema(typeName: string) {
    const bytes = files!.read(`contracts/protobuf/${raw.protobuf.id}/schema/${typeName}.jsonschema.strict.bundle.json`);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  type Tool = { name: string; visibility: string[]; parameters?: object; output?: object };
  const tools = (manifest.tools as Tool[]).map(tool => {
    const rpc = methods && Object.hasOwn(methods, tool.name) ? contracts!.method(methods[tool.name]) : undefined;
    return {
      name: tool.name, visibility: tool.visibility, rpc,
      inputSchema: rpc ? schema(rpc.input.typeName) : { ...tool.parameters, additionalProperties: false },
      outputSchema: rpc ? schema(rpc.output.typeName) : tool.output,
    };
  });
  return { manifest, tools };
}

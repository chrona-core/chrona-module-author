import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

async function read(root: string, path: string) {
  if (path.split(/[/\\]/).some(part => !part || part === '.' || part === '..')) throw Error(`Invalid package path: ${path}`);
  const file = join(root, path);
  if (await realpath(file) !== file) throw Error(`Unsafe release path: ${path}`);
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw Error(`Invalid release file: ${path}`);
    return { bytes: await handle.readFile(), executable: Boolean(stat.mode & 0o111) };
  } finally { await handle.close(); }
}

// Serve only the browser files from the same Web package used by the build.
export async function previewWeb(root: string, expected: string) {
  const paths = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter(entry => !entry.isDirectory())
    .map(entry => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort((a, b) => a.localeCompare(b));
  const digest = createHash('sha256');
  const assets = new Map<string, string>();
  for (const path of paths) {
    const { bytes, executable } = await read(root, path);
    digest.update(path).update('\0').update(`${executable ? '755' : '644'}:${bytes.byteLength}:`).update(bytes).update('\0');
    if (path === 'index.html' || path === 'style.css' || /^runtime\/[\w-]+\.js$/.test(path)) assets.set('/' + path, bytes.toString('utf8'));
  }
  if (digest.digest('hex') !== expected) throw Error(`Preview requires the complete Web package used for the build: web@${expected}`);
  return assets;
}

// Keep a single snapshot of the compiled files for both validation and display.
export async function previewMaterials(root: string, id: string) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(id)) throw Error('Invalid Protobuf material id');
  const prefix = `contracts/protobuf/${id}/`;
  const files = new Map<string, Uint8Array>();
  const record = JSON.parse((await read(root, 'chrona-material.json')).bytes.toString('utf8'));
  const artifacts = record.artifacts.filter((entry: { path: string }) => entry.path.startsWith('contracts/protobuf/'));
  for (const item of artifacts) {
    const path = item.path;
    if (!path.startsWith(prefix) || files.has(path) || !/^(descriptor\.bin|schema\/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\.jsonschema\.strict\.bundle\.json)$/.test(path.slice(prefix.length))) {
      throw Error(`Unexpected Protobuf file: ${path}`);
    }
    const { bytes, executable } = await read(root, path);
    if (executable !== (item.executable ?? false) || createHash('sha256').update(bytes).digest('hex') !== item.sha256) {
      throw Error(`Protobuf artifact differs from its record: ${path}`);
    }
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
  };
  return packageFiles;
}

export async function previewTools(file: string) {
  const raw = await Bun.file(file).json();
  const methods = raw.protobuf?.methods;
  if (raw.manifestVersion !== 2 || !methods || raw.tools.some((tool: any) =>
    typeof tool.method !== 'string' || tool.method !== methods[tool.name] || 'parameters' in tool || 'input' in tool || 'output' in tool)) {
    throw Error('Expected only Protobuf method bindings');
  }
  const files = await previewMaterials(dirname(resolve(file)), raw.protobuf.id);
  const { manifest, contracts } = (await import('chrona/protobuf')).parseModuleManifest(raw, files);
  if (!contracts) throw Error('Protobuf contracts unavailable');
  function schema(typeName: string) {
    const bytes = files!.read(`contracts/protobuf/${raw.protobuf.id}/schema/${typeName}.jsonschema.strict.bundle.json`);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  type Tool = { name: string; visibility: string[] };
  const tools = (manifest.tools as Tool[]).map(tool => {
    const rpc = contracts!.method(methods[tool.name]);
    return {
      name: tool.name, visibility: tool.visibility, rpc,
      inputSchema: schema(rpc.input.typeName),
      outputSchema: schema(rpc.output.typeName),
    };
  });
  return { manifest, tools };
}

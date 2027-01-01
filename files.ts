import { verifyBindings, type TypeScriptDiagnostic } from "./validate";
import { closeSync, constants, openSync, writeSync, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, realpath, rename, unlink, opendir, rm, type FileHandle } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { basename, dirname, resolve, sep } from "node:path";
import { AuthorError, fail, hash, relative, sourceDir, materialDir } from "./contracts";
import { buildInfo, digest, MATERIAL_RECORD, SOURCE_LIMITS, parseMaterialRecord, validateMaterial, materialSummary, type ImportMaterial, type MaterialRecord, type MaterialFile, workspaceDirectory } from "./material";
import { buildObservationInventory, OBSERVATION_DECLARATIONS, OBSERVATION_INVENTORY } from "./observation";
import { checkDeliveryPlan, PLAN_FILE } from "./plan";
import type { TemplateFile } from "./template";
import { publishDirectory } from "./publish";
export { SOURCE_LIMITS } from "./material";
export type { MaterialFile } from "./material";
const safeFile = (stat: { isFile(): boolean; nlink: number | bigint }) => {
  if (!stat.isFile() || BigInt(stat.nlink) !== 1n) throw new AuthorError("unsafe_source", "Material must be a regular file with one link.");
};
const boundedOutput = <T>(value: T): T => {
  if (Buffer.byteLength(JSON.stringify(value)) > SOURCE_LIMITS.outputBytes) throw new AuthorError("too_large", "Source result exceeds the output limit; select a smaller directory or read range.");
  return value;
};
type Entry = { name: string; kind: "file" | "directory" };
function listPage(path: string, all: Entry[], offset: number, limit: number) {
  const total = all.length;
  if (offset > total) return fail("List offset exceeds directory length.");
  all.sort((a, b) => a.name.localeCompare(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const entries: Entry[] = [];
  const page = { path, entries, offset, total, nextOffset: null as number | null };
  let bytes = Buffer.byteLength(JSON.stringify(page));
  for (let i = offset; i < total && entries.length < limit; i++) {
    const next = i + 1 < total ? i + 1 : null;
    bytes += Buffer.byteLength(JSON.stringify(all[i])) + (entries.length ? 1 : 0);
    if (bytes + JSON.stringify(next).length - "null".length > SOURCE_LIMITS.outputBytes) break;
    entries.push(all[i]);
    page.nextOffset = next;
  }
  if (offset < total && !entries.length) throw new AuthorError("too_large", "Directory path and one entry exceed the output budget.");
  return boundedOutput({ path, entries, offset, total, ...(page.nextOffset === null ? {} : { nextOffset: page.nextOffset }) });
}
const child = (parent: FileHandle, part: string) => `/proc/self/fd/${parent.fd}/${part}`;
const fingerprint = (stat: BigIntStats) => [stat.dev, stat.ino, stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
type Scope = { handles: FileHandle[]; checks: (() => Promise<void>)[] };
async function unchanged(scope: Scope) { for (const check of scope.checks) await check(); }
async function anchoredDirectory(scope: Scope, parent: FileHandle, part: string): Promise<FileHandle> {
  const path = child(parent, part);
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  scope.handles.push(handle);
  const before = await handle.stat({ bigint: true });
  // Check identity rather than timestamps here: directory writes by this operation are allowed.
  scope.checks.push(async () => {
    const now = await lstat(path, { bigint: true });
    if (!now.isDirectory() || now.ino !== before.ino || now.dev !== before.dev) throw new AuthorError("conflict", "Material directory changed during access.");
  });
  return handle;
}
async function absoluteDirectory(scope: Scope, path: string): Promise<FileHandle> {
  if (await realpath(path) !== path) throw new AuthorError("unsafe_source", "Material root must have no symlink components.");
  const root = await open(sep, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  scope.handles.push(root);
  try { await lstat(`/proc/self/fd/${root.fd}`); }
  catch { throw new AuthorError("source_io", "Descriptor-anchored file access requires /proc/self/fd."); }
  return directory(scope, root, path.split(sep).filter(Boolean));
}
async function directory(scope: Scope, start: FileHandle, parts: string[], create = false): Promise<FileHandle> {
  let current = start;
  for (const part of parts) {
    if (create) await mkdir(child(current, part), { mode: 0o700 }).catch(error => { if (error.code !== "EEXIST") throw error; });
    current = await anchoredDirectory(scope, current, part);
  }
  return current;
}
async function io<T>(action: (scope: Scope) => Promise<T>): Promise<T> {
  if (process.platform !== "linux") throw new AuthorError("source_io", "Descriptor-anchored file access requires Linux /proc/self/fd.");
  const scope: Scope = { handles: [], checks: [] };
  try { return await action(scope); }
  catch (error) {
    if (error instanceof AuthorError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AuthorError("not_found", "Material path not found.");
    throw new AuthorError("source_io", "Material operation failed: missing, occupied, or unsafe path.");
  } finally { for (const handle of scope.handles.reverse()) await handle.close().catch(() => {}); }
}
async function readBytes(scope: Scope, parent: FileHandle, part: string): Promise<MaterialFile> {
  const path = child(parent, part);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await file.stat({ bigint: true });
    safeFile(before);
    // Bound allocation and reads independently of a concurrently changing size.
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = await file.read(buffer, length, buffer.length - length, length);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    const after = await file.stat({ bigint: true });
    safeFile(after);
    if (fingerprint(after) !== fingerprint(before) || BigInt(length) !== before.size) throw new AuthorError("conflict", "Material changed while reading.");
    scope.checks.push(async () => {
      if (fingerprint(await lstat(path, { bigint: true })) !== fingerprint(before)) throw new AuthorError("conflict", "Material changed during snapshot.");
    });
    return { path: part, bytes: buffer.subarray(0, length), executable: (before.mode & 0o111n) !== 0n };
  } finally { await file.close(); }
}
function visible(path: string, writing = false) {
  const parts = relative(path).split("/");
  if (parts.slice(2).some(part => ["node_modules", ".venv", ".chrona"].includes(part))) return fail("Use source files outside installed dependency directories.");
  if (!["sources", "packages"].includes(parts[0]) || (writing && (parts[0] !== "sources" || parts.length < 3))) return fail("Use source files under sources/<workspace>; packages are read-only.");
  if (parts.length > 1 && !/^[a-z][a-z0-9-]*$/.test(parts[1])) return fail("Expected a workspace name.");
  return parts;
}
async function put(parent: FileHandle, part: string, file: MaterialFile) {
  const handle = await open(child(parent, part), constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK | constants.O_EXCL, 0o600);
  try {
    safeFile(await handle.stat());
    await handle.writeFile(file.bytes);
    // Normalize to private read/write plus the portable executable bit only.
    await handle.chmod(file.executable ? 0o700 : 0o600);
  } finally { await handle.close(); }
}
async function copyFiles(scope: Scope, root: FileHandle, files: MaterialFile[]) {
  for (const file of files) {
    const parts = relative(file.path).split("/");
    const parent = await directory(scope, root, parts.slice(0, -1), true);
    await put(parent, parts.at(-1)!, file);
  }
}
async function readRecord(scope: Scope, root: FileHandle) {
  const path = child(root, MATERIAL_RECORD);
  const stat = async () => lstat(path).catch(error => { if (error.code !== "ENOENT") throw error; });
  const existing = await stat();
  if (!existing) {
    scope.checks.push(async () => {
      if (await stat()) throw new AuthorError("conflict", "Material record appeared during snapshot.");
    });
    return;
  }
  safeFile(existing);
  return readBytes(scope, root, MATERIAL_RECORD);
}
async function snapshotFiles(scope: Scope, root: FileHandle, requireRecord = false): Promise<MaterialFile[]> {
  const recordFile = await readRecord(scope, root);
  const files: MaterialFile[] = recordFile ? [recordFile] : [];
  let selected: Set<string> | undefined;
  if (requireRecord) {
    if (!recordFile) return fail("Missing build record.");
    const record = parseMaterialRecord(recordFile.bytes);
    selected = new Set([...record.source, ...record.artifacts.map(item => item.path)]);
  }
  async function visit(parent: FileHandle, prefix: string) {
    const before = fingerprint(await parent.stat({ bigint: true }));
    for await (const item of await opendir(`/proc/self/fd/${parent.fd}`)) {
      const path = relative(prefix + item.name);
      if (recordFile && path === MATERIAL_RECORD) continue;
      const stat = await lstat(child(parent, item.name));
      if (stat.isDirectory()) {
        const dir = await anchoredDirectory(scope, parent, item.name);
        await visit(dir, `${path}/`);
      } else {
        if (selected && !selected.has(path)) return fail("Material contains a file outside its record.");
        safeFile(stat);
        const file = await readBytes(scope, parent, item.name);
        files.push({ ...file, path });
      }
    }
    scope.checks.push(async () => {
      if (fingerprint(await parent.stat({ bigint: true })) !== before) throw new AuthorError("conflict", "Material directory changed during snapshot.");
    });
  }
  await visit(root, "");
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  validateMaterial(files);
  await unchanged(scope);
  return files;
}
/** Stage a complete sibling before publication or opt-in replacement.
 * Cleanup is anchored to the parent and only removes the inode this operation created. */
async function publish(scope: Scope, parent: FileHandle, target: string, write: (temporary: FileHandle) => Promise<void>, overwrite = false) {
  const temporary = `.author-material-${randomUUID()}`;
  const path = child(parent, temporary);
  await mkdir(path, { mode: 0o700 });
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  scope.handles.push(handle);
  const own = await handle.stat({ bigint: true });
  let published = false;
  try {
    await write(handle);
    await unchanged(scope);
    const now = await lstat(path, { bigint: true });
    if (now.ino !== own.ino || now.dev !== own.dev || !now.isDirectory()) throw new AuthorError("conflict", "Material staging directory changed.");
    if (overwrite === true) {
      // Only a direct child of the validated parent may be removed. Never follow
      // a destination symlink, and never remove files in place before staging.
      if (relative(target).includes("/")) return fail("Expected a direct destination directory.");
      let existing;
      try { existing = await lstat(child(parent, target)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (existing) {
        if (!existing.isDirectory()) throw new AuthorError("unsafe_source", "Overwrite requires a real destination directory.");
        await rm(child(parent, target), { recursive: true });
      }
      await unchanged(scope);
    }
    publishDirectory(parent, temporary, target);
    published = true;
  } finally {
    if (!published) {
      const now = await lstat(path, { bigint: true }).catch(() => undefined);
      if (now?.ino === own.ino && now.dev === own.dev && now.isDirectory()) await rm(path, { recursive: true, force: true });
    }
  }
}
const overlaps = (a: string, b: string) => a === b || a.startsWith(`${b}${sep}`) || b.startsWith(`${a}${sep}`);

type SourceScope = <T>(action: (scope: Scope, root: FileHandle) => Promise<T>) => Promise<T>;
function materialTransfers(scope: SourceScope, external: (path: string) => void) {
  function withSelection<T>(input: ImportMaterial, authoring: boolean,
    action: (scope: Scope, root: FileHandle, destination: string, files: MaterialFile[]) => Promise<T>) {
    external(input.from);
    const parts = sourceDir(input.to).split("/");
    const build = buildInfo(input.build);
    const sources = new Set(input.source);
    const artifacts = [...input.artifacts];
    const generateInventory = authoring && sources.has(OBSERVATION_DECLARATIONS)
      && !sources.has(OBSERVATION_INVENTORY) && !artifacts.some(file => file.path === OBSERVATION_INVENTORY);
    // Validate expanded paths before allocating or publishing anything.
    for (const path of [...sources, ...artifacts.map(file => file.path), ...(generateInventory ? [OBSERVATION_INVENTORY] : []), MATERIAL_RECORD]) relative(`${input.to}/${path}`);
    return scope(async (scope, root) => {
      const from = await absoluteDirectory(scope, input.from);
      const recordFile = await readRecord(scope, from);
      const files: MaterialFile[] = [];
      for (const selected of [...input.source.map(path => ({ path, source: true })), ...input.artifacts.map(file => ({ ...file, source: false }))]) {
        const path = relative(selected.path).split("/");
        const parent = await directory(scope, from, path.slice(0, -1));
        const file = await readBytes(scope, parent, path.at(-1)!);
        if (!selected.source && Boolean(file.executable) !== Boolean("executable" in selected && selected.executable)) throw new AuthorError("conflict", "Selected artifact executable flag must match the workspace mode.");
        files.push({ ...file, path: selected.path });
      }
      if (sources.has(PLAN_FILE)) checkDeliveryPlan(files.find(file => file.path === PLAN_FILE)!.bytes);
      if (recordFile) {
        // Keep the original bytes and mode. Membership and artifact modes are
        // checked against both selections; paths must also retain their roles.
        files.push(recordFile);
        const { record } = validateMaterial(files);
        const { sdk, ...notes } = record!.build;
        if (!isDeepStrictEqual(notes, build)) throw new AuthorError("conflict", "Selected build information differs from chrona-material.json.");
        if (sources.size !== record!.source.length || record!.source.some(path => !sources.has(path))) {
          throw new AuthorError("conflict", "Selected sources and artifacts differ from chrona-material.json.");
        }
        return action(scope, root, parts[1]!, files);
      }
      if (generateInventory) {
        const declaration = files.find(file => file.path === OBSERVATION_DECLARATIONS)!;
        const bytes = buildObservationInventory(declaration.bytes, sources);
        files.push({ path: OBSERVATION_INVENTORY, bytes });
        artifacts.push({ path: OBSERVATION_INVENTORY });
      }
      const record: MaterialRecord = { schema: 1, source: input.source, artifacts: artifacts.map(artifact => ({ ...artifact, sha256: digest(files.find(file => file.path === artifact.path)!.bytes) })), build };
      files.push({ path: MATERIAL_RECORD, bytes: Buffer.from(`${JSON.stringify(record, null, 2)}\n`) });
      validateMaterial(files);
      return action(scope, root, parts[1]!, files);
    });
  }
  return {
    async snapshotRelease(from: string) {
      external(workspaceDirectory(from));
      return scope(async scope => {
        const root = await absoluteDirectory(scope, from);
        const files = await snapshotFiles(scope, root, true);
        const plan = files.find(file => file.path === PLAN_FILE);
        if (plan) checkDeliveryPlan(plan.bytes);
        return files;
      });
    },
    async snapshotProject(from: string, paths: string[]) {
      external(workspaceDirectory(from));
      if (!paths.includes("module.config.ts")) return fail("Select the development project including module.config.ts.");
      const selected = paths.map(path => {
        const parts = relative(path).split("/");
        if (path === MATERIAL_RECORD || parts.some(part => ["node_modules", ".venv", ".chrona", ".npmrc"].includes(part) || /^\.env($|\.)/.test(part))) return fail("Exclude local configuration, dependencies and runtime records.");
        return parts;
      });
      return scope(async scope => {
        const root = await absoluteDirectory(scope, from), files: MaterialFile[] = [];
        for (const parts of selected) {
          const parent = await directory(scope, root, parts.slice(0, -1));
          const file = await readBytes(scope, parent, parts.at(-1)!);
          files.push({ ...file, path: parts.join("/") });
        }
        validateMaterial(files);
        await unchanged(scope);
        return files;
      });
    },
    async snapshotSelection(input: ImportMaterial) {
      return withSelection(input, true, async (scope, _root, _destination, files) => {
        await unchanged(scope);
        return files;
      });
    },
    async import(input: ImportMaterial, checkAuthoringMaterial?: (files: MaterialFile[]) => void | Promise<void>) {
      return withSelection(input, checkAuthoringMaterial !== undefined, async (scope, root, destination, files) => {
        // Validate the same captured bytes that publication will copy. Bundle checks
        // may materialize them separately in a disposable validation workspace.
        verifyBindings(files);
        await checkAuthoringMaterial?.(files);
        const parent = await directory(scope, root, ["sources"], true);
        const summary = materialSummary(files);
        const beforeStaging = scope.checks.length;
        try {
          await publish(scope, parent, destination, temporary => copyFiles(scope, temporary, files), input.overwrite ?? false);
        } catch (error) {
          if (!checkAuthoringMaterial || !(error instanceof AuthorError) || error.code !== "conflict") throw error;
          // publish removed its temporary tree. Retain the source and parent checks, not checks on deleted staging children.
          scope.checks.length = beforeStaging;
          const saved = await snapshotFiles(scope, await directory(scope, parent, [destination]));
          if (materialSummary(saved).materialDigest !== summary.materialDigest)
            throw new AuthorError("conflict", "Different material already occupies this directory. Import changed files to a fresh sources/<workspace> directory.");
        }
        return { path: input.to, record: `${input.to}/${MATERIAL_RECORD}`, ...summary };
      });
    },
    async deliveryProjects(name: string, materialDigest: string) {
      return scope(async (scope, root) => {
        const projects: { release: string; projectDigest: string }[] = [];
        let packages;
        try { packages = await directory(scope, root, ['packages']); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return projects; throw error; }
        for await (const item of await opendir(`/proc/self/fd/${packages.fd}`)) {
          if (!/^[a-z][a-z0-9-]*$/.test(item.name)) continue;
          const stage = await anchoredDirectory(scope, packages, item.name);
          const meta = JSON.parse((await readBytes(scope, stage, 'provenance.json')).bytes.toString('utf8'));
          if (meta.name === name && meta.materialDigest === materialDigest && meta.projectDigest !== undefined)
            projects.push({ release: `packages/${item.name}`, projectDigest: hash(meta.projectDigest) });
        }
        await unchanged(scope);
        return projects.sort((a, b) => a.release.localeCompare(b.release));
      });
    },
    async exportProject(name: string, materialDigest: string, project: { release: string; projectDigest: string }, to: string) {
      external(workspaceDirectory(to));
      const parts = visible(project.release);
      if (parts.length !== 2 || parts[0] !== 'packages') return fail('Expected packages/<stage>.');
      return scope(async (scope, root) => {
        const stage = await directory(scope, root, parts);
        const meta = JSON.parse((await readBytes(scope, stage, 'provenance.json')).bytes.toString('utf8'));
        if (meta.name !== name || meta.materialDigest !== materialDigest || meta.projectDigest !== project.projectDigest)
          throw new AuthorError('conflict', 'Delivery does not match the admitted application and selected project.');
        const runtime = await snapshotFiles(scope, await anchoredDirectory(scope, stage, 'source'));
        const files = await snapshotFiles(scope, await anchoredDirectory(scope, stage, 'project'));
        if (materialSummary(runtime).materialDigest !== materialDigest || materialSummary(files).materialDigest !== project.projectDigest)
          throw new AuthorError('conflict', 'Delivery material or project changed after staging.');
        const parent = await absoluteDirectory(scope, dirname(to));
        await publish(scope, parent, basename(to), temporary => copyFiles(scope, temporary, files));
      });
    },
    async export(path: string, to: string, overwrite = false, expectedDigest?: string) {
      to = workspaceDirectory(to);
      external(to);
      const parts = materialDir(path).split("/");
      return scope(async (scope, root) => {
        const files = await snapshotFiles(scope, await directory(scope, root, parts));
        const summary = materialSummary(files);
        if (expectedDigest !== undefined && summary.materialDigest !== expectedDigest) throw new AuthorError("conflict", "Admitted source changed before export.");
        verifyBindings(files);
        const parent = await absoluteDirectory(scope, dirname(to));
        await publish(scope, parent, basename(to), temporary => copyFiles(scope, temporary, files), overwrite);
        return { path, to, ...summary };
      });
    },
  };
}

/** Explicit workspace paths are trusted-local material inputs, never Run identity.
 * Private roots come from the SDK, not caller arguments or a host-session layout. */
export function createSourceFiles(content: string, privateRoots: string[] = []) {
  const root = resolve(content);
  const privatePaths = [root, ...privateRoots.map(path => resolve(path))];
  function external(path: string) {
    if (privatePaths.some(privatePath => overlaps(path, privatePath))) return fail("Workspace must be separate from private application storage.");
  }
  const scope = <T>(action: (scope: Scope, root: FileHandle) => Promise<T>) => io(async scope => action(scope, await absoluteDirectory(scope, root)));
  // Reports never enter the public sources/packages tree. Bind random references to the routed caller.
  const reportName = (owner: string, id: string) => digest(JSON.stringify([owner, id]));
  return {
    async withReport<T>(owner: string, action: (append: (bytes: Buffer) => string) => Promise<T>, kind: "log" | "diagnostics" = "log") {
      return scope(async (scope, root) => {
        const id = `${kind}-${randomUUID()}`;
        let fd: number | undefined;
        try {
          const result = await action(bytes => {
            fd ??= openSync(child(root, `.validation-${reportName(owner, id)}`), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
            for (let offset = 0; offset < bytes.length;) {
              const written = writeSync(fd, bytes, offset, bytes.length - offset);
              if (!written) throw new AuthorError("source_io", "Could not save validation report.");
              offset += written;
            }
            return id;
          });
          await unchanged(scope);
          return result;
        } finally { if (fd !== undefined) closeSync(fd); }
      });
    },
    async readReport(owner: string, id: string, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0) return fail("Expected a nonnegative report offset.");
      return scope(async (scope, root) => {
        const path = child(root, `.validation-${reportName(owner, id)}`);
        const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        scope.handles.push(file);
        const before = await file.stat({ bigint: true });
        safeFile(before);
        if (id.startsWith("diagnostics-")) {
          const items: TypeScriptDiagnostic[] = JSON.parse(await file.readFile("utf8"));
          if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before)) throw new AuthorError("conflict", "Report changed during read.");
          await unchanged(scope);
          if (offset >= items.length) return fail("Diagnostic offset exceeds report length.");
          return { id, size: items.length, offset, nextOffset: offset + 1 < items.length ? offset + 1 : undefined, diagnostic: items[offset]! };
        }
        const size = Number(before.size);
        if (offset > size) return fail("Report offset exceeds output length.");
        const bytes = Buffer.alloc(Math.min(size - offset, SOURCE_LIMITS.readCharacters));
        let length = 0;
        while (length < bytes.length) {
          const { bytesRead } = await file.read(bytes, length, bytes.length - length, offset + length);
          if (!bytesRead) throw new AuthorError("conflict", "Report changed during read.");
          length += bytesRead;
        }
        if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before)) throw new AuthorError("conflict", "Report changed during read.");
        await unchanged(scope);
        let content: string;
        try { content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes, { stream: offset + length < size }); }
        catch { return fail("Expected a UTF-8 report boundary."); }
        const next = offset + Buffer.byteLength(content);
        return boundedOutput({ id, size, offset, nextOffset: next < size ? next : undefined, content });
      });
    },
    async workspacePath(path: string): Promise<string> {
      const parts = materialDir(path).split("/");
      return scope(async (scope, rootHandle) => {
        const workspace = await directory(scope, rootHandle, parts);
        const actual = await realpath(`/proc/self/fd/${workspace.fd}`);
        if (actual !== resolve(root, ...parts)) throw new AuthorError("unsafe_source", "Workspace must remain inside the content root.");
        await unchanged(scope);
        return actual;
      });
    },
    async write(path: string, content: string) {
      const parts = visible(path, true);
      if (typeof content !== "string") return fail("Expected source text.");
      const bytes = Buffer.from(content);
      return scope(async (scope, root) => {
        const parent = await directory(scope, root, parts.slice(0, -1), true);
        const target = child(parent, parts.at(-1)!);
        const checkTarget = async () => {
          try { const stat = await lstat(target); safeFile(stat); return (stat.mode & 0o111) !== 0; }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; return false; }
        };
        await checkTarget();
        const temporary = child(parent, `.author-write-${randomUUID()}`);
        const file = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        try {
          await file.writeFile(bytes);
          safeFile(await file.stat());
          const executable = await checkTarget();
          await file.chmod(executable ? 0o700 : 0o600);
          await unchanged(scope);
          await rename(temporary, target);
        } finally { await file.close().catch(() => {}); await unlink(temporary).catch(() => {}); }
        return { path, size: bytes.length };
      });
    },
    async read(path: string, offset = 0, limit: number = SOURCE_LIMITS.readCharacters) {
      const parts = visible(path);
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1) return fail("Expected a bounded text range.");
      return scope(async (scope, root) => {
        const parent = await directory(scope, root, parts.slice(0, -1));
        const { bytes } = await readBytes(scope, parent, parts.at(-1)!);
        await unchanged(scope);
        let text: string;
        try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return fail("Source is not UTF-8 text."); }
        if (offset > text.length || /[\uDC00-\uDFFF]/.test(text.charAt(offset))) return fail("Read offset must be a UTF-16 character boundary within the source.");
        // Long paths and escaped control characters share the serialized page budget.
        for (;;) {
          let nextOffset = Math.min(text.length, offset + limit);
          // A one-unit request at a supplementary character still has to advance.
          if (/[\uDC00-\uDFFF]/.test(text.charAt(nextOffset))) nextOffset += limit === 1 ? 1 : -1;
          const page = { path, size: bytes.length, offset, nextOffset, eof: nextOffset === text.length, content: text.slice(offset, nextOffset) };
          if (limit === 1) return boundedOutput(page);
          if (Buffer.byteLength(JSON.stringify(page)) <= SOURCE_LIMITS.outputBytes) return page;
          limit = Math.floor(limit / 2);
        }
      });
    },
    async list(path: string, offset = 0, limit = Number.MAX_SAFE_INTEGER) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1) return fail("Expected a nonnegative offset and a positive list limit.");
      const parts = path === "" || path === "." ? [] : visible(path);
      return scope(async (scope, root) => {
        if (!parts.length) {
          const entries: { name: string; kind: "directory" }[] = [];
          for (const name of ["packages", "sources"]) {
            let stat;
            try { stat = await lstat(child(root, name)); }
            catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
            if (!stat.isDirectory()) throw new AuthorError("unsafe_source", "Source namespace must be a real directory.");
            entries.push({ name, kind: "directory" });
          }
          await unchanged(scope);
          return listPage("", entries, offset, limit);
        }
        const dir = await directory(scope, root, parts);
        const entries: Entry[] = [];
        for await (const item of await opendir(`/proc/self/fd/${dir.fd}`)) {
          // Operation-owned hidden staging directories are never public material.
          if (item.name.startsWith(".author-material-")) continue;
          relative(item.name);
          const stat = await lstat(child(dir, item.name));
          if (!stat.isDirectory()) safeFile(stat);
          entries.push({ name: item.name, kind: stat.isDirectory() ? "directory" : "file" });
        }
        await unchanged(scope);
        return listPage(path, entries, offset, limit);
      });
    },
    async snapshot(path: string): Promise<MaterialFile[]> {
      const parts = visible(path);
      return scope(async (scope, root) => snapshotFiles(scope, await directory(scope, root, parts)));
    },
    async writeTemplate(to: string, files: TemplateFile[]) {
      to = workspaceDirectory(to);
      external(to);
      const material = files.map(file => ({ path: relative(file.path), bytes: Buffer.from(file.content, file.encoding) }));
      validateMaterial(material);
      return scope(async (scope) => {
        const parent = await absoluteDirectory(scope, dirname(to));
        await publish(scope, parent, basename(to), temporary => copyFiles(scope, temporary, material));
        return to;
      });
    },
    ...materialTransfers(scope, external),
    /** Whole-stage atomic publication; no existing destination is ever replaced. */
    async stage(path: string, files: MaterialFile[], metadata: string, issuer: { moduleId: string; hash: string }, project?: MaterialFile[]) {
      const parts = visible(path);
      if (parts.length !== 2 || parts[0] !== "packages") return fail("Expected a package stage.");
      for (const file of files) relative(`${path}/source/${file.path}`);
      validateMaterial(files);
      return scope(async (scope, root) => {
        const parent = await directory(scope, root, ["packages"], true);
        const deliveries = await directory(scope, root, [".chrona-deliveries"], true);
        const material = `${path}/source`;
        const { name, materialDigest } = JSON.parse(metadata);
        const receipt = { schema: 1, moduleId: issuer.moduleId, hash: issuer.hash, resource: "workspace", material, name, materialDigest };
        await publish(scope, parent, parts[1], async temporary => {
          await mkdir(child(temporary, "source"), { mode: 0o700 });
          const source = await directory(scope, temporary, ["source"]);
          await copyFiles(scope, source, files);
          if (project) {
            await mkdir(child(temporary, "project"), { mode: 0o700 });
            await copyFiles(scope, await directory(scope, temporary, ["project"]), project);
          }
          await put(temporary, "provenance.json", { path: "provenance.json", bytes: Buffer.from(metadata) });
        });
        // Only an immutable stage gets a public reference. Source writes cannot address this namespace.
        try {
          await publish(scope, deliveries, digest(material), temporary => put(temporary, "receipt.json", {
            path: "receipt.json", bytes: Buffer.from(JSON.stringify(receipt)),
          }));
        } catch {
          throw new AuthorError("source_io", `Material saved at ${path}; delivery receipt publication failed.`);
        }
      });
    },
  };
}
export type SourceFiles = ReturnType<typeof createSourceFiles>;

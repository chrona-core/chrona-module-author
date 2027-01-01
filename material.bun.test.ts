import { beforeAll, describe, expect, test } from "bun:test";
import { moduleTemplate } from "./template";
import { chmod, link, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AuthorError, parseTemplate, parseStage, parseValidate } from "./contracts";
import { previewMaterials } from "./templates/page/preview-tools";
import { stagePackage } from "./distribution";
import { createSourceFiles } from "./files";
import { git } from "./git-import";
import { digest, MATERIAL_RECORD, type MaterialFile, materialSummary, parseExport, parseImport, parseMaterialRecord, validateMaterial } from "./material";
import { authorTool } from "./workflow";
import { checkMaterial, validateSnapshot, validateWorkspace, verifyBindings } from "./validate";

const issuer = { moduleId: "author-id", hash: "a".repeat(64) };
const build = { commands: ["existing compiler --offline", "existing test command"], toolchain: "host tools already installed", target: "host fixture" };
const manifest = JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: { path: "bin/runtime", args: [] }, tools: [], keepAlive: true, effects: [] });
async function fixture(action: (root: string, files: ReturnType<typeof createSourceFiles>, input: ReturnType<typeof parseImport>, binary: Buffer) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "author-material-"));
  try {
    const content = join(root, "content"), workspace = join(root, "workspace"), data = join(root, "private-data");
    await mkdir(content); await mkdir(workspace); await mkdir(data); await mkdir(join(workspace, "bin"));
    const binary = Buffer.from([0, 255, 128, 1, ...Buffer.alloc(90_000, 127)]);
    await writeFile(join(workspace, "module.json"), manifest);
    await writeFile(join(workspace, ".gitignore"), "bin/\nsecret.txt\n");
    await writeFile(join(workspace, "secret.txt"), "not selected");
    await writeFile(join(workspace, "bin/runtime"), binary); await chmod(join(workspace, "bin/runtime"), 0o751);
    const input = parseImport({ from: workspace, to: "sources/imported", source: ["module.json", ".gitignore"], artifacts: [{ path: "bin/runtime", executable: true }], build });
    await action(root, createSourceFiles(content, [data]), input, binary);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("[AUTHOR-009] successful local Git commands are not rejected for verbose output", async () => fixture(async root => {
  await writeFile(join(root, "fixture.config"), `[fixture]\nvalue = ${"x".repeat(65537)}\n`);
  await expect(git(root, ["config", "--file", "fixture.config", "--get", "fixture.value"])).resolves.toBeUndefined();
}));

test("source and binary record round-trips through import, atomic stage and complete export", async () => fixture(async (root, files, input, binary) => {
  const imported = await files.import(input);
  expect(imported).toMatchObject({ path: "sources/imported", record: "sources/imported/chrona-material.json", files: 4 });
  const validation = await validateWorkspace(files, { path: input.to, runTests: false });
  expect(validation).toMatchObject({ ok: false, materialDigest: imported.materialDigest, tests: { ran: false, reason: "not_requested" } });
  const source = join(root, "content/sources/imported");
  const record = parseMaterialRecord(await readFile(join(source, MATERIAL_RECORD)));
  expect(record).toEqual({ schema: 1, source: input.source, artifacts: [{ path: "bin/runtime", executable: true, sha256: digest(binary) }], build });
  expect(record.source).not.toContain(MATERIAL_RECORD);
  expect(await readFile(join(source, "bin/runtime"))).toEqual(Buffer.from(binary));
  expect((await lstat(join(source, "bin/runtime"))).mode & 0o777).toBe(0o700);
  expect((await lstat(join(source, ".gitignore"))).mode & 0o777).toBe(0o600);
  await expect(lstat(join(source, "secret.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  await expect(files.read("sources/imported/bin/runtime")).rejects.toThrow("Source is not UTF-8 text");
  const staged = await stagePackage(files, issuer, parseStage({ name: "fixture", from: input.to, to: "packages/release", provenance: { kind: "local", label: "generic binary fixture" } }));
  expect(staged.files).toBe(4);
  expect(staged.materialDigest).toBe(imported.materialDigest);
  const exported = await files.export(staged.dir, join(root, "exported"));
  expect(exported.materialDigest).toBe(imported.materialDigest);
  expect(await readFile(join(root, "exported/bin/runtime"))).toEqual(Buffer.from(binary));
  expect((await lstat(join(root, "exported/bin/runtime"))).mode & 0o777).toBe(0o700);
  expect(await readFile(join(root, "exported", MATERIAL_RECORD))).toEqual(await readFile(join(source, MATERIAL_RECORD)));
  await files.export(input.to, join(root, "baseline"));
  expect(await readFile(join(root, "baseline/bin/runtime"))).toEqual(Buffer.from(binary));
  expect((await readdir(join(root, "content/packages"))).sort()).toEqual(["release"]);
}));

test("[AUTHOR-024] [HOST-053] explicit selections preserve the release record through staging, export and reimport", async () => fixture(async (root, files, input, binary) => {
  const sdk = { unbound: false, imports: {} };
  const record = { schema: 1 as const, source: [...input.source].reverse(), artifacts: [{ ...input.artifacts[0]!, sha256: digest(binary) }], build: { ...build, sdk } };
  const bytes = Buffer.from(JSON.stringify(record) + "\r\n");
  const path = join(input.from, MATERIAL_RECORD);
  await writeFile(path, bytes, { mode: 0o700 });
  const selected = await files.snapshotSelection(input);
  expect(selected.find(file => file.path === MATERIAL_RECORD)).toEqual({ path: MATERIAL_RECORD, bytes, executable: true });
  const summary = materialSummary(selected);
  expect(await files.import(input)).toMatchObject(summary);
  const staged = await stagePackage(files, issuer, parseStage({ name: "fixture", from: input.to, to: "packages/release", provenance: { kind: "local", label: "SDK fixture" } }));
  expect(staged).toMatchObject(summary);
  const out = join(root, "out");
  expect(await files.export(staged.dir, out)).toMatchObject(summary);
  expect(await readFile(join(out, MATERIAL_RECORD))).toEqual(bytes);
  expect(materialSummary(await files.snapshotRelease(out))).toEqual(summary);
  expect(await files.import({ ...input, from: out, to: "sources/again" })).toMatchObject(summary);
  expect(validateMaterial(await files.snapshot("sources/again")).record).toEqual(record);
}));

test("[AUTHOR-024] [HOST-053] manual BuildInfo cannot supply SDK evidence or replace a conflicting record", async () => fixture(async (root, files, input, binary) => {
  const sdk = { unbound: false, imports: {} };
  const forged = { ...input, build: { ...build, sdk } };
  expect(() => parseImport(forged)).toThrow(AuthorError);
  await expect(files.import(forged)).rejects.toThrow(AuthorError);
  const path = join(input.from, MATERIAL_RECORD);
  await writeFile(path, "{}");
  await expect(files.import(input)).rejects.toThrow(AuthorError);
  await writeFile(path, JSON.stringify({ schema: 1, source: input.source, artifacts: [{ ...input.artifacts[0], sha256: digest(binary) }], build: { ...build, sdk } }));
  for (const patch of [{ commands: [...build.commands].reverse() }, { toolchain: "other" }, { target: "other" }]) {
    await expect(files.snapshotSelection({ ...input, build: { ...build, ...patch } })).rejects.toMatchObject({ code: "conflict" });
  }
  await expect(files.import({ ...input, source: [...input.source, "bin/runtime"], artifacts: [] })).rejects.toThrow(/sources and artifacts/);
  await expect(files.import({ ...input, source: ["module.json"] })).rejects.toThrow(/missing files/);
  await writeFile(join(input.from, "bin/runtime"), "changed");
  await expect(files.import(input)).rejects.toMatchObject({ code: "conflict" });
  await rm(path);
  await symlink(join(input.from, "module.json"), path);
  await expect(files.import(input)).rejects.toMatchObject({ code: "unsafe_source" });
  await expect(lstat(join(root, "content", input.to))).rejects.toMatchObject({ code: "ENOENT" });
}));

test("[AUTHOR-016] automatic build selection requires a record and checks selected notes", async () => fixture(async (root, files) => {
  const release = join(root, "build");
  await mkdir(release);
  await expect(files.snapshotRelease(release)).rejects.toThrow(/Missing build record/);
  await writeFile(join(release, "chrona-material.json"), JSON.stringify({schema:1,source:["module.json","PLAN.md"],artifacts:[],build}));
  await writeFile(join(release, "module.json"), manifest);
  await writeFile(join(release, "PLAN.md"), " ");
  await expect(files.snapshotRelease(release)).rejects.toThrow(/non-empty UTF-8/);
}));

test("imports and exports never replace existing files, empty directories, symlinks or snapshots", async () => fixture(async (root, files, input) => {
  await files.import(input);
  await expect(files.import(input)).rejects.toMatchObject({ code: "conflict" });
  const destinations = ["empty", "occupied", "alias", "file"];
  await mkdir(join(root, "empty")); await mkdir(join(root, "occupied"));
  await writeFile(join(root, "occupied/keep"), "keep"); await writeFile(join(root, "file"), "keep");
  await symlink(join(root, "occupied"), join(root, "alias"));
  for (const path of destinations) await expect(files.export(input.to, join(root, path))).rejects.toMatchObject({ code: "conflict" });
  expect(await readFile(join(root, "occupied/keep"), "utf8")).toBe("keep");
  expect(await readFile(join(root, "file"), "utf8")).toBe("keep");
  expect(await readdir(join(root, "empty"))).toEqual([]);
  expect((await readdir(root)).some(name => name.startsWith(".author-material-"))).toBe(false);
  expect(await readdir(join(root, "content/sources"))).toEqual(["imported"]);
}));

test("explicit selection rejects identity claims, digests, overlap, hidden storage", async () => fixture(async (root, files, input) => {
  for (const extra of [{ principal: "owner" }, { runId: "fake" }, { cwd: input.from }]) expect(() => parseImport({ ...input, ...extra })).toThrow(AuthorError);
  const deep = Array.from({ length: 400 }, (_, i) => ({ path: `f${i}/a/b/c/d/e/f/g/h/i/runtime` }));
  expect(parseImport({ ...input, artifacts: deep }).artifacts).toEqual(deep);
  for (const patch of [
    { source: ["module.json", MATERIAL_RECORD] }, { source: ["module.json", "module.json"] },
    { artifacts: [{ path: "module.json" }] }, { artifacts: [{ path: "module.json/x" }] },
    { artifacts: [{ path: "bin" }, { path: "bin/runtime" }] },
    { artifacts: [{ path: "a" }, { path: "a-b" }, { path: "a/x" }] },
    { artifacts: [{ path: "bin/runtime", sha256: "a".repeat(64) }] },
    { artifacts: [{ path: "bin/runtime", executable: "yes" }] },
    { source: [".gitignore"] }, { source: ["module.json", ".venv/config"] },
    { source: ["module.json", ".git/config"] }, { source: ["module.json", "node_modules/a"] },
    { source: ["module.json", "../private-data/a"] },
    { from: "relative/path" }, { from: input.from + "/../workspace" },
  ]) expect(() => parseImport({ ...input, ...patch })).toThrow(AuthorError);
  expect(() => parseExport({ path: input.to, to: join(root, "out"), principal: "owner" })).toThrow(AuthorError);
  expect(() => parseExport({ path: "packages/stage/provenance.json", to: join(root, "out") })).toThrow(AuthorError);
  for (const privatePath of [join(root, "content"), join(root, "content/sources/else"), join(root, "private-data"), root]) {
    await expect(files.import({ ...input, from: privatePath })).rejects.toThrow(/private application storage/);
    await expect(files.export(input.to, privatePath)).rejects.toThrow(/private application storage/);
  }
  // Providers cannot gain host I/O through the new owner tools.
  const context = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call() { throw new Error("no kernel calls"); } };
  for (const id of ["import", "export"]) for (const caller of [undefined, { kind: "provider" }]) await expect(authorTool(context, id, {}, caller)).rejects.toMatchObject({ code: "forbidden" });
}));

test("selected symlinks, hardlinks, special files and symlinked parents or roots fail closed", async () => fixture(async (root, files, input) => {
  const workspace = input.from, runtime = join(workspace, "bin/runtime"), outside = join(root, "outside");
  await writeFile(outside, "unchanged");
  await rename(runtime, runtime + ".original");
  await symlink(outside, runtime);
  await expect(files.import(input)).rejects.toBeInstanceOf(AuthorError);
  await rm(runtime); await link(outside, runtime);
  await expect(files.import(input)).rejects.toMatchObject({ code: "unsafe_source" });
  await rm(runtime);
  // A FIFO must not block: O_NONBLOCK + regular-file validation rejects it.
  const fifo = Bun.spawnSync(["mkfifo", runtime]); expect(fifo.exitCode).toBe(0);
  await expect(files.import(input)).rejects.toMatchObject({ code: "unsafe_source" });
  await rm(runtime); await rename(runtime + ".original", runtime);
  await rename(join(workspace, "bin"), join(workspace, "real-bin"));
  await symlink(join(workspace, "real-bin"), join(workspace, "bin"));
  await expect(files.import(input)).rejects.toBeInstanceOf(AuthorError);
  await symlink(workspace, join(root, "workspace-alias"));
  await expect(files.import({ ...input, from: join(root, "workspace-alias") })).rejects.toMatchObject({ code: "unsafe_source" });
  expect(await readFile(outside, "utf8")).toBe("unchanged");
  expect((await readdir(join(root, "content"))).filter(name => name !== "sources")).toEqual([]);
}));

test("artifact digest, mode, membership are revalidated before export or staging", async () => fixture(async (root, files, input, binary) => {
  await files.import(input);
  const source = join(root, "content/sources/imported"), artifact = join(source, "bin/runtime");
  await writeFile(artifact, "changed");
  await expect(files.export(input.to, join(root, "out"))).rejects.toMatchObject({ code: "conflict" });
  await writeFile(artifact, binary); await chmod(artifact, 0o600);
  await expect(files.snapshot(input.to)).rejects.toMatchObject({ code: "conflict" });
  await chmod(artifact, 0o700); await writeFile(join(source, "extra"), "unselected");
  await expect(files.snapshot(input.to)).rejects.toThrow(/outside its record/);
  await rm(join(source, "extra")); await rm(artifact);
  await expect(files.snapshot(input.to)).rejects.toThrow(/missing files/);
  await writeFile(artifact, binary); await chmod(artifact, 0o700);
  const invalidRecord = Buffer.from(JSON.stringify({ schema: 1, source: ["module.json"], artifacts: [{ path: "bin/runtime", sha256: "a".repeat(64) }], build }));
  expect(() => validateMaterial([{ path: "module.json", bytes: Buffer.from(manifest) }, { path: MATERIAL_RECORD, bytes: invalidRecord }])).toThrow(/missing files/);
}));

test("changing a selected inode during a read is detected and publishes no snapshot", async () => fixture(async (root, files, input) => {
  const target = join(input.from, "bin/runtime");
  const probe = await open(target, "r"), prototype = Object.getPrototypeOf(probe);
  const original = prototype.read;
  await probe.close();
  let changed = false;
  prototype.read = async function (...args: unknown[]) {
    const result = await original.apply(this, args);
    if (!changed && await realpath(`/proc/self/fd/${this.fd}`) === target) {
      changed = true;
      await chmod(target, 0o600);
    }
    return result;
  };
  try { await expect(files.import(input)).rejects.toMatchObject({ code: "conflict" }); }
  finally { prototype.read = original; }
  expect(changed).toBe(true);
  await expect(lstat(join(root, "content/sources/imported"))).rejects.toMatchObject({ code: "ENOENT" });
}));

test("replacing a workspace parent during a read fails before publication", async () => fixture(async (root, files, input) => {
  const target = join(input.from, "bin/runtime");
  const probe = await open(target, "r"), prototype = Object.getPrototypeOf(probe), original = prototype.read;
  await probe.close();
  let changed = false;
  prototype.read = async function (...args: unknown[]) {
    const result = await original.apply(this, args);
    if (!changed && await realpath(`/proc/self/fd/${this.fd}`) === target) {
      changed = true;
      await rename(input.from, join(root, "moved-workspace")); await mkdir(input.from);
    }
    return result;
  };
  try { await expect(files.import(input)).rejects.toMatchObject({ code: "conflict" }); }
  finally { prototype.read = original; }
  expect(changed).toBe(true);
  await expect(lstat(join(root, "content/sources/imported"))).rejects.toMatchObject({ code: "ENOENT" });
}));

test("[AUTHOR-018] aggregate material and selection counts include the automatic record", () => {
  const small = Buffer.alloc(0), sha256 = digest(small);
  const source = [{ path: "module.json", bytes: Buffer.from(manifest) }, ...Array.from({ length: 198 }, (_, i) => ({ path: `d${i}/a/b/source`, bytes: small }))];
  const artifacts = Array.from({ length: 1000 }, (_, i) => ({ path: `bin/f${i}/a/b/c/file`, sha256 }));
  const record = { schema: 1, source: source.map(file => file.path), artifacts, build };
  const material = [...source, ...artifacts.map(file => ({ path: file.path, bytes: small })), { path: MATERIAL_RECORD, bytes: Buffer.from(JSON.stringify(record)) }];
  expect(material).toHaveLength(1200);
  expect(validateMaterial(material).record?.artifacts).toHaveLength(1000);
  expect(() => validateMaterial([...material, { path: "extra", bytes: small }])).toThrow(/outside its record/);
});

test("concurrent publication has exactly one complete winner and cleans only its own temps", async () => fixture(async (root, files, input, binary) => {
  const settled = await Promise.allSettled([files.import(input), files.import(input)]);
  expect(settled.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(settled.filter(result => result.status === "rejected")).toHaveLength(1);
  expect(await readFile(join(root, "content/sources/imported/bin/runtime"))).toEqual(Buffer.from(binary));
  expect(await readdir(join(root, "content/sources"))).toEqual(["imported"]);
  // Existing unrelated temp-looking directories are never reclaimed.
  await mkdir(join(root, ".author-material-keep")); await writeFile(join(root, ".author-material-keep/keep"), "keep");
  await files.export(input.to, join(root, "export"));
  await expect(files.export(input.to, join(root, "export"))).rejects.toMatchObject({ code: "conflict" });
  expect(await readFile(join(root, ".author-material-keep/keep"), "utf8")).toBe("keep");
}));

test("material transport preserves hidden build configuration and sources larger than text-edit limits", async () => fixture(async (root, files, input) => {
  await mkdir(join(input.from, ".cargo"));
  await writeFile(join(input.from, ".cargo/config.toml"), "[build]\noffline=true\n");
  const source = Buffer.alloc(70 * 1024, 97);
  await writeFile(join(input.from, "source.rs"), source);
  const selected = parseImport({ ...input, source: [...input.source, ".cargo/config.toml", "source.rs"] });
  await files.import(selected);
  const staged = await stagePackage(files, issuer, parseStage({ name: "fixture", from: selected.to, to: "packages/large-source", provenance: { kind: "local", label: "source transport" } }));
  await files.export(staged.dir, join(root, "large-export"));
  expect(await readFile(join(root, "large-export/.cargo/config.toml"), "utf8")).toContain("offline=true");
  expect(await readFile(join(root, "large-export/source.rs"))).toEqual(source);
}));

test("overwrite imports stage a clean replacement and preserve the old tree on invalid input", async () => fixture(async (root, files, input) => {
  await files.import(input);
  await files.write(`${input.to}/stale.txt`, "stale");
  const replacement = parseImport({ ...input, overwrite: true });
  await files.import(replacement);
  await expect(lstat(join(root, "content", input.to, "stale.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readdir(join(root, "content/sources"))).toEqual(["imported"]);
  const before = await readFile(join(root, "content", input.to, "module.json"));
  await rm(join(input.from, "module.json"));
  await expect(files.import(replacement)).rejects.toBeInstanceOf(AuthorError);
  expect(await readFile(join(root, "content", input.to, "module.json"))).toEqual(before);
}));

test("overwrite exports replace an existing directory completely and reject aliases or private storage", async () => fixture(async (root, files, input, binary) => {
  await files.import(input);
  const to = join(root, "exported");
  await mkdir(to); await writeFile(join(to, "stale.txt"), "stale");
  const parsed = parseExport({ path: input.to, to, overwrite: true });
  await files.export(parsed.path, parsed.to, parsed.overwrite);
  await expect(lstat(join(to, "stale.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(to, "bin/runtime"))).toEqual(Buffer.from(binary));
  await symlink(to, join(root, "alias"));
  await expect(files.export(input.to, join(root, "alias"), true)).rejects.toMatchObject({ code: "unsafe_source" });
  await expect(files.export(input.to, join(root, "content/sources/other"), true)).rejects.toThrow(/private application storage/);
  await expect(files.import({ ...input, to: "../escape", overwrite: true })).rejects.toBeInstanceOf(AuthorError);
  await rm(join(root, "content", input.to), { recursive: true });
  await symlink(to, join(root, "content", input.to));
  await expect(files.import({ ...input, overwrite: true })).rejects.toMatchObject({ code: "unsafe_source" });
  expect(await readFile(join(to, "bin/runtime"))).toEqual(Buffer.from(binary));
}));

test("[AUTHOR-016] distinguish local selection labels from stored material paths", () => {
  expect(parseValidate({}, true)).toEqual({ path: "sources/check" });
  expect(() => parseValidate({})).toThrow();
  expect(parseValidate({ path: "sources/check" }, true).path).toBe("sources/check");
  for (const path of ["/tmp/release", "packages/check", "packages/check/source", "sources/../check", "sources/Bad"]) {
    expect(() => parseValidate({ path }, true)).toThrow(/sources\/check.*material\.from/);
  }
  expect(() => parseValidate({ path: "packages/check" })).toThrow(/packages\/check\/source/);
  expect(parseValidate({ path: "packages/check/source" }).path).toBe("packages/check/source");
});

test("overwrite and validation contracts reject non-boolean flags and invalid paths", async () => fixture(async (root, _files, input) => {
  for (const overwrite of [null, "true", 1]) {
    expect(() => parseImport({ ...input, overwrite })).toThrow(AuthorError);
    expect(() => parseExport({ path: input.to, to: join(root, "out"), overwrite })).toThrow(AuthorError);
  }
  expect(parseValidate({ path: "sources/check", runTests: false })).toEqual({ path: "sources/check", runTests: false });
  expect(parseValidate({ path: "packages/check/source" })).toEqual({ path: "packages/check/source" });
  for (const input of [{ path: "packages/check/provenance.json" }, { path: "sources/check", runTests: "yes" }, { path: "sources/check", extra: true }]) expect(() => parseValidate(input)).toThrow(AuthorError);
}));

async function validationFixture(action: (files: ReturnType<typeof createSourceFiles>, path: string, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "author-validate-"));
  try {
    const files = createSourceFiles(root), path = "sources/check";
    await files.write(`${path}/module.json`, JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: "index.ts", tools: [], keepAlive: true, effects: [] }));
    await files.write(`${path}/index.ts`, "export {};\n");
    await action(files, path, root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("[AUTHOR-016] application names and routed uses follow the same slug syntax", () => {
  for (const name of ["x", "x".repeat(42), "x".repeat(100)]) {
    const description = "  多行\n".repeat(300) + "尾  ";
    expect(parseTemplate({ name, description })).toEqual({ name, description, variant: undefined });
    const release = { ...JSON.parse(manifest), name, uses: [`${name}.y`, `x.${name}`, `${name}.*`, "config.read"] };
    const material = [{ path: "module.json", bytes: Buffer.from(JSON.stringify(release)) },
      { path: "bin/runtime", bytes: Buffer.from("fixture"), executable: true }];
    expect(checkMaterial(material).checks).toContainEqual({ name: "module.json", ok: true });
    expect(verifyBindings(material)).toEqual({ name });
  }
});

test("[AUTHOR-016] reserved identities cannot be selected, imported or staged", () => {
  for (const name of ["config", "agent", "modules", "approvals", "settings", "activity", "timers", "secrets",
    "runtime-callback", "tool-delegation", "workspace-local", "module-callback", "x.y", "-x", "X"]) {
    const material = [{ path: "module.json", bytes: Buffer.from(JSON.stringify({ ...JSON.parse(manifest), name })) },
      { path: "bin/runtime", bytes: Buffer.from("fixture"), executable: true }];
    expect(() => parseTemplate({ name, description: "app" })).toThrow();
    expect(() => verifyBindings(material)).toThrow();
    expect(checkMaterial(material).checks).toContainEqual(expect.objectContaining({ name: "module.json", ok: false }));
  }
});

test("[SDK-083] [AUTHOR-016] reject unverified protobuf declarations even alongside a valid legacy schema", () => {
  const tool = { name: "rank", description: "Rank folders", parameters: { type: "object" }, output: { type: "object" } };
  const legacy = { ...JSON.parse(manifest), tools: [tool] };
  const check = (candidate: object) => checkMaterial([
    { path: "module.json", bytes: Buffer.from(JSON.stringify(candidate)) },
    { path: "bin/runtime", bytes: Buffer.from("fixture"), executable: true },
  ]).checks.find(row => row.name === "module.json");
  expect(check(legacy)).toMatchObject({ ok: false });
  for (const invalid of [
    { ...legacy, tools: [{ ...tool, method: "chrona.fixture.v1.FoldersService/Rank" }] },
    { ...legacy, protobuf: {} },
    { ...legacy, manifestVersion: 2 },
    { ...legacy, manifestVersion: 2, protobuf: {} },
    { ...legacy, manifestVersion: 2, protobuf: { id: "a", sha256: "a".repeat(64), methods: {}, descriptor: "", schemas: {} } },
    { ...legacy, manifestVersion: 2, protobuf: { id: "../a", sha256: "a".repeat(64), methods: {} } },
    { ...legacy, manifestVersion: 999 },
  ]) expect(check(invalid)).toMatchObject({ ok: false });
});

const observation = {
  id: "fixture.save_failed", operation: "Save fixture", trigger: "Confirmed save failure with user-visible error",
  source: "save.ts", symbol: "save", fields: ["pointId", "eventId", "count", "firstAt", "lastAt"],
  windowMs: 60_000, maxCount: 1000,
};

test("material validation rebuilds the observation inventory and rejects duplicates or drift", () => {
  const declarations = { schema: 1, points: [observation] };
  const file = (path: string, value: unknown) => ({ path, bytes: Buffer.from(`${JSON.stringify(value, null, 2)}\n`) });
  const generated = file("observation-points.json", declarations);
  const record = { schema: 1, source: ["module.json", "observation-declarations.json", observation.source],
    artifacts: [{ path: generated.path, sha256: digest(generated.bytes) }], build };
  const source = [file("chrona-material.json", record), file("observation-declarations.json", declarations),
    { path: observation.source, bytes: Buffer.from("export function save() {}") }];
  const check = (materials: typeof source) => checkMaterial(materials).checks.find(row => row.name === "observation-points");
  expect(check([source[2]!])).toBeUndefined();
  expect(check([source[0]!, source[2]!, generated])).toMatchObject({ ok: false, detail: expect.stringContaining("Include observation-declarations.json") });
  expect(check([...source, generated])).toMatchObject({ ok: true });
  const firstOnly = { schema: 1, points: [{ ...observation, fields: observation.fields.filter(field => field !== 'lastAt') }] };
  const firstOnlyInventory = file(generated.path, firstOnly);
  const firstOnlyRecord = { ...record, artifacts: [{ path: generated.path, sha256: digest(firstOnlyInventory.bytes) }] };
  expect(check([file('chrona-material.json', firstOnlyRecord), file('observation-declarations.json', firstOnly), source[2]!, firstOnlyInventory]))
    .toMatchObject({ ok: true });
  expect(check([...source, file("observation-points.json", { schema: 1, points: [] })])).toMatchObject({ ok: false, detail: expect.stringContaining("Rebuild") });
  const staleDigest = { ...record, artifacts: [{ ...record.artifacts[0], sha256: "0".repeat(64) }] };
  expect(check([file("chrona-material.json", staleDigest), ...source.slice(1), generated])).toMatchObject({ ok: false, detail: expect.stringContaining("SHA-256") });
  const duplicate = { schema: 1, points: [observation, observation] };
  expect(check([source[0]!, source[2]!, file("observation-declarations.json", duplicate), file("observation-points.json", duplicate)]))
    .toMatchObject({ ok: false, detail: expect.stringContaining("unique ID") });
  const empty = { schema: 1, points: [] };
  const emptyInventory = file("observation-points.json", empty);
  const legacyRecord = { ...record, artifacts: [{ path: emptyInventory.path, sha256: digest(emptyInventory.bytes) }] };
  expect(check([file("chrona-material.json", legacyRecord), file("observation-declarations.json", empty), source[2]!, emptyInventory]))
    .toMatchObject({ ok: true });
});

test("[AUTHOR-010] [CONFIG-003] stage accepts optional review files and preserves a declared observation inventory", async () => fixture(async (root, files, input) => {
  const stage = { name: "fixture", from: input.to, to: "packages/release", provenance: { kind: "local", label: "reporting review fixture" } };
  const owner = { kind: "owner" };
  const context = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call() { throw new Error("unexpected kernel call"); } };
  const stageMaterial = ({ from, source, artifacts, build }: Pick<typeof input, "from" | "source" | "artifacts" | "build">, destination = stage) =>
    authorTool(context, "stage", { input: { ...destination, material: { from, source, artifacts, build } } }, owner);
  const noReview = { ...stage, from: "sources/no-review", to: "packages/no-review" };
  const manifestPath = join(input.from, "module.json");
  await writeFile(manifestPath, JSON.stringify({ ...JSON.parse(manifest), entry: "missing.ts" }));
  await expect(stageMaterial(input, noReview)).rejects.toThrow("Module entry must be a file");
  expect(await readdir(join(root, "content"))).toEqual([]);
  await writeFile(manifestPath, manifest);
  const prepared = await stageMaterial(input, noReview) as { materialDigest: string };
  const material = "packages/no-review/source";
  const receipt = `.chrona-deliveries/${digest(material)}/receipt.json`;
  expect(JSON.parse(await readFile(join(root, "content", receipt), "utf8"))).toEqual({
    schema: 1, ...context.self, resource: "workspace", material, name: "fixture", materialDigest: prepared.materialDigest,
  });
  await expect(files.write(receipt, "{}")).rejects.toThrow(AuthorError);
  expect(prepared).toMatchObject({
    dir: "packages/no-review/source", files: 4,
    name: "fixture", materialDigest: prepared.materialDigest,
    moduleConfig: { source: { package: join(root, "content/packages/no-review/source") } },
    next: expect.stringMatching(/modules\["fixture"\].*chrona apply/),
  });
  await expect(readFile(join(root, "content/packages/no-review/source/observation-points.json"))).rejects.toMatchObject({ code: "ENOENT" });

  const declaration = { schema: 1, points: [observation] };
  const declarationPath = join(input.from, "observation-declarations.json");
  await writeFile(declarationPath, JSON.stringify(declaration));
  const plan = "## Self-Audit (Day-1, Day-7, and Anti-Bloat)\nDay 1: Save a fixture.\n- [ ] Verify after activation.\n";
  const planPath = join(input.from, "PLAN.md");
  await writeFile(planPath, "  \n");
  const selection = { ...input, source: [...input.source, "observation-declarations.json", "PLAN.md"] };
  await expect(stageMaterial(selection)).rejects.toThrow("PLAN.md must be non-empty UTF-8 text");
  await writeFile(planPath, plan);
  await expect(stageMaterial(selection)).rejects.toThrow("selected source file and symbol");
  await writeFile(join(input.from, observation.source), "export function save() {}\n");
  selection.source.push(observation.source);
  await writeFile(declarationPath, JSON.stringify({ ...declaration, points: [{ ...observation, fields: [...observation.fields.slice(1), "page"] }] }));
  await expect(stageMaterial(selection)).rejects.toThrow("Observation fields must include");
  await writeFile(declarationPath, JSON.stringify(declaration));
  const inventory = `${JSON.stringify(declaration, null, 2)}\n`;
  const prebuilt = { ...selection, artifacts: [...selection.artifacts, { path: "observation-points.json" }] };
  await writeFile(join(input.from, "observation-points.json"), '{"schema":1,"points":[]}\n');
  await expect(stageMaterial(prebuilt)).rejects.toThrow("Rebuild observation-points.json");
  const staged = await stageMaterial(selection) as { dir: string; materialDigest: string };
  expect(staged).toMatchObject({ dir: "packages/release/source", checks: expect.arrayContaining([{ name: "observation-points", ok: true }]) });
  const artifactPath = join(root, "content", staged.dir, "observation-points.json");
  expect(await readFile(artifactPath, "utf8")).toBe(inventory);
  expect(await readFile(join(root, "content", staged.dir, "PLAN.md"), "utf8")).toBe(plan);
  expect(await validateWorkspace(files, { path: staged.dir, runTests: false })).toMatchObject({ ok: false, tests: { reason: "not_requested" }, materialDigest: staged.materialDigest });
  expect(await readFile(join(input.from, "observation-points.json"), "utf8")).toBe('{"schema":1,"points":[]}\n');
  await writeFile(join(input.from, "observation-points.json"), inventory);
  expect(await stageMaterial(prebuilt, { ...stage, from: "sources/prebuilt", to: "packages/prebuilt" }))
    .toMatchObject({ dir: "packages/prebuilt/source", materialDigest: staged.materialDigest });
}));

test("validateWorkspace passes a valid module and discovers a passing local test", async () => validationFixture(async (files, path, root) => {
  expect(await files.workspacePath(path)).toBe(join(root, path));
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: false, path, tests: { ran: false, reason: "no_tests" } });
  await files.write(`${path}/pass.bun.test.ts`, 'import { test, expect } from "bun:test"; test("local pass", () => expect(1).toBe(1));');
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: true, tests: { ran: true, ok: true, exitCode: 0 } });
}));

test("[AUTHOR-023] validation catches missing migration material", async () => validationFixture(async (files, path) => {
  await files.write(`${path}/module.json`, JSON.stringify({ manifestVersion: 1, version: "1.0.0", name: "fixture", entry: "index.ts", requires: { "kernel.lifecycle": "^1.1.0" }, register: true, data: { schema: 2, migrate: "migrate.ts" } }));
  const result = await validateWorkspace(files, { path });
  expect(result.ok).toBe(false);
  expect(result.checks.find(check => !check.ok)?.detail).toContain("data.migrate");
}));

test.skipIf(!process.env.CHRONA_SDK)("[AUTHOR-023] validateWorkspace preloads the host SDK in the snapshot without passing its application identity", async () => validationFixture(async (files, path) => {
  const previous = { ...process.env };
  process.env.CHRONA_MODULE = "/different-application";
  process.env.CHRONA_IPC_TOKEN = "parent-token";
  try {
    await files.write(`${path}/module.json`, JSON.stringify({ manifestVersion: 1, version: "1.0.0", name: "fixture", entry: "index.ts", requires: { "kernel.lifecycle": "^1.1.0" }, register: true, storage: { state: { kind: "kv" } } }));
    await files.write(`${path}/index.ts`, `import { storage } from 'chrona/storage';
      export const save = () => storage.resource('state', 'kv').set('key', 42);`);
    await files.write(`${path}/sdk.bun.test.ts`, `import { save } from './index'; import { storage } from 'chrona/storage';
      import { test, expect } from 'bun:test'; import { startModule } from 'chrona/testing';
      test('SDK loaded without host identity', () => { save(); expect(storage.resource('state', 'kv').get('key')).toBe(42); expect(typeof startModule).toBe('function'); expect(process.env.CHRONA_MODULE).toBeUndefined(); expect(process.env.CHRONA_IPC_TOKEN).toBeUndefined(); });`);
    expect(await validateWorkspace(files, { path })).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
  } finally {
    for (const name of ["CHRONA_SDK", "CHRONA_SDK_LOADER", "CHRONA_MODULE", "CHRONA_IPC_TOKEN"]) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}));

test("validateWorkspace requires bun.lock for every package.json", async () => validationFixture(async (files, path) => {
  for (const key of ["dependencies", "devDependencies"]) {
    await files.write(`${path}/package.json`, JSON.stringify({ [key]: { fixture: "1.0.0" } }));
    const result = await validateWorkspace(files, { path });
    expect(result.ok).toBe(false);
    expect(result.checks).toEqual(expect.arrayContaining([expect.objectContaining({ name: "dependencies", ok: false, detail: "package.json requires bun.lock in the workspace (including empty packages).", guidance: "Include bun.lock with package.json before importing the material." })]));
  }
  await files.write(`${path}/bun.lock`, "{}\n");
  expect((await validateWorkspace(files, { path })).checks).toContainEqual({ name: "dependencies", ok: true });
}));

test("validateWorkspace rejects malformed manifests, missing entries and duplicate tool/page identifiers", async () => validationFixture(async (files, path) => {
  for (const manifest of ["{", "[]", JSON.stringify({ name: "BAD", entry: "index.ts" }), JSON.stringify({ name: "fixture", entry: "../index.ts" }), JSON.stringify({ name: "fixture", entry: "missing.ts" }), JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: "index.ts", tools: [{ name: "same", parameters: {} }, { name: "same", parameters: {} }] }), JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "fixture", entry: "index.ts", tools: [{ name: "bad", parameters: [] }] }), JSON.stringify({ name: "fixture", entry: "index.ts", pages: [{ id: "same" }, { id: "same" }] }), JSON.stringify({ name: "fixture", entry: "index.ts", pages: [{ id: "home", layout: "invalid" }] })]) {
    await files.write(`${path}/module.json`, manifest);
    const result = await validateWorkspace(files, { path });
    expect(result.ok).toBe(false);
    expect(result.checks.some(check => check.name === "module.json" && !check.ok)).toBe(true);
  }
}));

test("validateWorkspace reports failing test output and supports explicitly skipping tests", async () => validationFixture(async (files, path) => {
  await files.write(`${path}/fail.test.ts`, 'import { test, expect } from "bun:test"; test("local failure", () => { console.log("x".repeat(20000)); expect(1).toBe(2); });');
  const result = await validateWorkspace(files, { path });
  expect(result.ok).toBe(false);
  expect(result.tests).toMatchObject({ ran: true, ok: false });
  expect(result.tests!.exitCode).not.toBe(0);
  expect(Buffer.byteLength(result.tests!.output)).toBeLessThanOrEqual(8192);
  expect(result.tests!.output.length).toBeGreaterThan(0);
  expect(await validateWorkspace(files, { path, runTests: false })).toMatchObject({ ok: false, materialDigest: result.materialDigest, tests: { ran: false, reason: "not_requested" } });
}));

test("validateWorkspace rejects symlinks, special files, and missing workspaces", async () => validationFixture(async (files, path, root) => {
  const target = join(root, path, "unsafe");
  await symlink(join(root, path, "index.ts"), target);
  expect((await validateWorkspace(files, { path })).ok).toBe(false);
  await rm(target);
  expect(Bun.spawnSync(["mkfifo", target]).exitCode).toBe(0);
  expect((await validateWorkspace(files, { path })).ok).toBe(false);
  await rm(target);
  await writeFile(target, Buffer.alloc(2 * 1024 * 1024 + 1));
  expect((await files.snapshot(path)).some(file => file.bytes.length > 2 * 1024 * 1024)).toBe(true);
  expect(await validateWorkspace(files, { path: "sources/missing" })).toMatchObject({ ok: false, tests: { ran: false, reason: "checks_failed" } });
}));


test("validateWorkspace rejects obsolete run paths, supports recorded native entries and reports missing manifests", async () => {
  await validationFixture(async (files, path, root) => {
    await files.write(`${path}/module.json`, JSON.stringify({ name: "fixture", run: "index.ts" }));
    expect((await validateWorkspace(files, { path })).ok).toBe(false);
    await rm(join(root, path, "module.json"));
    expect((await validateWorkspace(files, { path })).checks).toEqual(expect.arrayContaining([expect.objectContaining({ name: "module.json", ok: false, detail: "Missing module.json." })]));
  });
  await fixture(async (_root, files, input) => {
    await files.import(input);
    expect(await validateWorkspace(files, { path: input.to })).toMatchObject({ ok: false, tests: { reason: "no_tests" } });
  });
});

test("no-test materials stay locally usable with truthful skipped test results", async () => validationFixture(async (files, path) => {
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: false, tests: { ran: false, reason: "no_tests" } });
  expect(await validateWorkspace(files, { path, runTests: false })).toMatchObject({ ok: false, tests: { ran: false, reason: "not_requested" } });
  await files.write(`${path}/module.json`, "{}");
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: false, tests: { ran: false, reason: "checks_failed" } });
  expect(await validateWorkspace(files, { path: "sources/missing" })).toMatchObject({ ok: false, tests: { ran: false, reason: "checks_failed" } });
}));

test("declared standalone test.ts and shell scripts execute alongside JavaScript Bun suites", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  manifest.tests = ["test.ts", "check.sh"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await files.write(`${path}/test.ts`, 'console.log("DECLARED_TS");');
  await files.write(`${path}/check.sh`, 'echo DECLARED_SH\n');
  await files.write(`${path}/action.spec.js`, 'import { test } from "bun:test"; test("suite", () => console.log("BUN_SUITE"));');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: true, tests: { ran: true, ok: true, exitCode: 0 } });
  for (const marker of ["DECLARED_TS", "DECLARED_SH", "BUN_SUITE"]) expect(result.tests.output).toContain(marker);
  await files.write(`${path}/test.ts`, 'console.log("declared failure"); process.exit(7);');
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: false, tests: { ran: true, ok: false, exitCode: 7, reason: "failed" } });
  manifest.tests = ["missing.ts"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: false, tests: { ran: false, reason: "checks_failed" } });
}));

test("stage reuses exact-snapshot checks, leaves invalid material unstaged and never runs tests", async () => validationFixture(async (files, path, root) => {
  const input = parseStage({ name: "fixture", from: path, to: "packages/checked", provenance: { kind: "local", label: "local checks" } });
  const original = (await files.read(`${path}/module.json`)).content;
  await files.write(`${path}/package.json`, '{"name":"fixture"}');
  await expect(stagePackage(files, issuer, input)).rejects.toThrow("bun.lock");
  await expect(lstat(join(root, input.to))).rejects.toMatchObject({ code: "ENOENT" });
  await files.write(`${path}/bun.lock`, '{"lockfileVersion":1,"configVersion":1,"workspaces":{"":{"name":"fixture"}},"packages":{}}\n');
  const manifest = JSON.parse(original);
  manifest.tools.push({ name: "inline", parameters: {}, output: {} });
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await expect(stagePackage(files, issuer, input)).rejects.toThrow("Protobuf");
  await expect(lstat(join(root, input.to))).rejects.toMatchObject({ code: "ENOENT" });
  await files.write(`${path}/module.json`, original);
  await files.write(`${path}/fail.test.ts`, 'throw new Error("tests only run when requested");');
  await expect(stagePackage(files, issuer, input)).rejects.toThrow("chrona-material.json");
  await files.write(`${path}/chrona-material.json`, JSON.stringify({ schema: 1, source: ["module.json", "index.ts", "package.json", "bun.lock", "fail.test.ts"], artifacts: [], build: { commands: [], toolchain: "bun", target: "host" } }));
  const staged = await stagePackage(files, issuer, input);
  const checked = await validateWorkspace(files, { path: staged.dir, runTests: false });
  expect(staged.checks.every(check => check.ok)).toBe(true);
  expect(checked.checks.filter(check => check.name !== "workspace" && check.name !== "typecheck")).toEqual(staged.checks);
  expect(checked.tests).toMatchObject({ ran: false, reason: "not_requested" });
  await files.write(`${path}/module.json`, "{}");
  expect((await validateWorkspace(files, { path: staged.dir, runTests: false })).checks.every(check => check.ok)).toBe(true);
  expect(await validateWorkspace(files, { path: staged.dir })).toMatchObject({ ok: false, tests: { ran: false, ok: false, reason: "dependency_install_failed" } });
}));

test("snapshot installs locked local Bun dependencies before running tests", async () => validationFixture(async (files, path, root) => {
  const dependency = join(root, path, "dep");
  await mkdir(dependency);
  await writeFile(join(dependency, "package.json"), '{"name":"fixture-dep","version":"1.0.0","main":"index.js"}');
  await writeFile(join(dependency, "index.js"), 'export default 42;');
  await files.write(`${path}/package.json`, '{"name":"fixture","dependencies":{"fixture-dep":"file:./dep"}}');
  const locked = Bun.spawnSync([process.execPath, "install", "--lockfile-only", "--ignore-scripts"], { cwd: join(root, path) });
  expect(locked.exitCode).toBe(0);
  await files.write(`${path}/dependency.test.ts`, 'import value from "fixture-dep"; if (value !== 42) throw new Error("dependency missing");');
  expect(await validateWorkspace(files, { path })).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
}));

test("snapshot tests retain selected imports without rewriting recorded source or stage digests", async () => fixture(async (root, files, input) => {
  const workspace = input.from;
  const module = JSON.parse(await readFile(join(workspace, "module.json"), "utf8"));
  module.tests = ["test.ts"];
  await writeFile(join(workspace, "module.json"), JSON.stringify(module));
  await mkdir(join(workspace, "lib"));
  await writeFile(join(workspace, "lib/helper.ts"), "export const value = 42;\n");
  await writeFile(join(workspace, "test.ts"), [
    'import { value } from "./lib/helper.ts";',
    'if (value !== 42) throw new Error("selected import failed");',
    'await Bun.write("module.json", "{}"); await Bun.write("test-output", "temporary");',
    'console.log("SNAPSHOT_IMPORT_PASSED");',
  ].join("\n"));
  const imported = await files.import({ ...input, source: [...input.source, "test.ts", "lib/helper.ts"] });
  const staged = await stagePackage(files, issuer, parseStage({ name: "fixture", from: input.to, to: "packages/stable", provenance: { kind: "local", label: "snapshot checks" } }));
  const metadata = (await files.read(staged.metadata)).content;
  for (const path of [input.to, staged.dir]) {
    const result = await validateWorkspace(files, { path });
    expect(result).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
    expect(result.tests.output).toContain("SNAPSHOT_IMPORT_PASSED");
    expect(materialSummary(await files.snapshot(path)).materialDigest).toBe(imported.materialDigest);
    await expect(files.read(`${path}/test-output`)).rejects.toMatchObject({ code: "not_found" });
  }
  expect((await files.read(staged.metadata)).content).toBe(metadata);
  const exported = await files.export(staged.dir, join(root, "exported-after-tests"));
  expect(exported.materialDigest).toBe(staged.materialDigest);
}));

test("[AUTHOR-016] local manifest checks catch common kernel entry/tool/lock mismatches", async () => validationFixture(async (files, path) => {
  const original = JSON.parse((await files.read(`${path}/module.json`)).content);
  const patches = [
    { entry: "lib/index.ts" }, { entry: { path: "index.ts" } }, { entry: { path: "index.ts", runtime: "bun --no-install" } },
    { entry: { path: "index.ts", runtime: "bun", args: [12] } },
    { effects: ["network", "network"] }, { effects: ["filesystem"] }, { name: "modules" }, { pages: [] },
    { scopes: [] }, { description: "" }, { admin: "true" }, { uses: null }, { uses: ["modules."] }, { uses: ["*.read"] }, { uses: ["*"] }, { uses: ["modules.list", "files.*", "*"] }, { uses: ["files.*", "files.*"] },
    { tools: [{ ...original.tools[0], parameters: { type: "object", required: ["missing"] } }] },
    { tools: [{ ...original.tools[0], parameters: { type: "object", properties: { inner: { type: "object", properties: {}, required: ["missing"] } } } }] },
    { tools: [{ ...original.tools[0], agentCallable: "false" }] },
    { tools: [], keepAlive: false }, { tools: [{ ...original.tools[0], output: undefined }] },
    { tools: [{ ...original.tools[0], parameters: { type: "object", additionalProperties: false } }] },
    { tools: [{ ...original.tools[0], visibility: ["provider", "provider"] }] },
  ];
  for (const patch of patches) {
    await files.write(`${path}/module.json`, JSON.stringify({ ...original, ...patch }));
    expect((await validateWorkspace(files, { path, runTests: false })).checks.some(check => !check.ok), JSON.stringify(patch)).toBe(true);
  }
  await files.write(`${path}/module.json`, JSON.stringify({ ...original, entry: { path: "index.ts", runtime: "bun", args: ["--no-install"] }, tests: [],
    admin: true, uses: ["modules.list", "files.*"], tools: [] }));
  expect((await validateWorkspace(files, { path })).checks.every(check => check.ok)).toBe(true);
  await files.write(`${path}/pyproject.toml`, "[project]\nname = 'fixture'\n");
  expect((await validateWorkspace(files, { path })).checks).toEqual(expect.arrayContaining([expect.objectContaining({ name: "dependencies", ok: false, detail: "pyproject.toml requires uv.lock in the workspace." })]));
  await files.write(`${path}/uv.lock`, "version = 1\n");
  expect((await validateWorkspace(files, { path })).checks.every(check => check.ok)).toBe(true);
}));

test("declared suite-like filenames retain standalone execution order", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  manifest.tests = ["setup_test.ts", "verify.ts"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await files.write(`${path}/setup_test.ts`, 'await Bun.write("setup-marker", "ready"); console.log("SETUP_ONCE");');
  await files.write(`${path}/verify.ts`, 'if (await Bun.file("setup-marker").text() !== "ready") process.exit(1); console.log("VERIFIED_AFTER_SETUP");');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
  expect(result.tests.output.indexOf("SETUP_ONCE")).toBeLessThan(result.tests.output.indexOf("VERIFIED_AFTER_SETUP"));
  expect(result.tests.output.match(/SETUP_ONCE/g)).toHaveLength(1);
}));

test("later runner startup failures preserve evidence that an earlier script ran", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  manifest.tests = ["test.ts", "next.sh"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await files.write(`${path}/test.ts`, 'import { rm } from "node:fs/promises"; console.log("FIRST_SCRIPT_RAN"); await rm(process.cwd(), { recursive: true });');
  await files.write(`${path}/next.sh`, 'echo should-not-start\n');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: false, tests: { ran: true, ok: false, reason: "runner_error" } });
  expect(result.tests.output).toContain("FIRST_SCRIPT_RAN");
}));

test("[AUTHOR-016] TS migrations and side-effect imports are checked even for shell entries", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  await files.write(`${path}/module.json`, JSON.stringify({ ...manifest, entry: "start.sh", data: { schema: 2, migrate: "migrate.ts" } }));
  await files.write(`${path}/start.sh`, "exit 0");
  await files.write(`${path}/migrate.ts`, 'import "missing-migration-package";');
  const result = await validateWorkspace(files, { path });
  expect(result.diagnostics.items).toContainEqual(expect.objectContaining({ file: "migrate.ts", code: 2307 }));
  expect(result.tests.reason).toBe("checks_failed");
}));

test("[AUTHOR-016] locked local JS without declarations fails typechecking before tests", async () => validationFixture(async (files, path, root) => {
  await files.write(`${path}/dep/package.json`, '{"name":"untyped","version":"1.0.0","main":"index.js"}');
  await files.write(`${path}/dep/index.js`, 'export default 42;');
  await files.write(`${path}/package.json`, '{"name":"fixture","dependencies":{"untyped":"file:./dep"}}');
  expect(Bun.spawnSync([process.execPath, "install", "--lockfile-only", "--ignore-scripts"], { cwd: join(root, path) }).exitCode).toBe(0);
  await files.write(`${path}/index.ts`, 'import value from "untyped"; export default value;');
  await files.write(`${path}/pass.test.ts`, 'import { test } from "bun:test"; test("pass", () => {});');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: false, tests: { ran: false, reason: "checks_failed" } });
  expect(result.diagnostics.items).toContainEqual(expect.objectContaining({ code: 7016, file: "index.ts" }));
}));

test("[AUTHOR-016] truncated test output signals unavailable report storage", async () => validationFixture(async (files, path) => {
  const release = JSON.parse((await files.read(`${path}/module.json`)).content);
  await files.write(`${path}/module.json`, JSON.stringify({ ...release, tests: ["log.ts"] }));
  await files.write(`${path}/log.ts`, 'process.stdout.write("x".repeat(9000)); process.exitCode = 7;');
  const result = await validateSnapshot(await files.snapshot(path), { path, runTests: true });
  expect(result.tests).toMatchObject({ exitCode: 7, outputTruncated: true, outputBytes: 9000, reportError: expect.any(String) });
  expect(result.tests.reportId).toBeUndefined();
}));

test("[AUTHOR-016] long logs preserve later failures and page privately without rerunning tests", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  await files.write(`${path}/module.json`, JSON.stringify({ ...manifest, tests: ["first.ts", "last.sh"] }));
  const log = "x".repeat(1999) + "😀中".repeat(2000);
  await files.write(`${path}/first.ts`, `process.stdout.write(${JSON.stringify(log)});`);
  await files.write(`${path}/last.sh`, 'printf "last failed" >&2; exit 7');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: false, tests: { exitCode: 7, ran: true, failedStep: "./last.sh", outputTruncated: true } });
  expect(result.tests.output.endsWith("last failed")).toBe(true);
  expect(Buffer.byteLength(result.tests.output)).toBeLessThanOrEqual(8192);
  const id = result.tests.reportId!;
  expect(id).toBeString();
  await files.write(`${path}/last.sh`, "exit 0");
  const context = { files, self: { moduleId: "author", hash: "" }, async call() { throw Error("must not revalidate"); } };
  const read = (offset: number, caller: { kind: string; moduleId?: string }) => authorTool(context, "validation-report", { id, offset }, caller);
  await expect(read(0, { kind: "provider" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(read(0, { kind: "module", moduleId: "other" })).rejects.toMatchObject({ code: "not_found" });
  await expect(read(2000, { kind: "owner" })).rejects.toMatchObject({ code: "invalid" });
  let content = "";
  for (;;) {
    const page = await read(Buffer.byteLength(content), { kind: "owner" }) as { content: string; nextOffset: number | null };
    content += page.content;
    if (page.nextOffset == null) break;
    expect(page.nextOffset).toBe(Buffer.byteLength(content));
  }
  expect(content).toBe(log + "last failed");
  expect(result.tests.outputBytes).toBe(Buffer.byteLength(content));
  expect((await files.list("")).entries.map(item => item.name)).toEqual(["sources"]);
  await expect(validateWorkspace(files, { path }, { expectedMaterialDigest: result.materialDigest! })).rejects.toMatchObject({ code: "conflict" });
}));

test("[AUTHOR-016] long diagnostics remain readable after the source changes", async () => validationFixture(async (files, path) => {
  const key = "field_" + "x".repeat(13000);
  await files.write(`${path}/index.ts`, `const value: { ${key}: number } = {};`);
  const result = await validateWorkspace(files, { path });
  expect(result.diagnostics.items[0]).toMatchObject({ code: 2741, messageTruncated: true });
  const standalone = await validateSnapshot(await files.snapshot(path), { path, runTests: false });
  expect(standalone.diagnostics.reportError).toBeTruthy();
  await expect(files.readReport("other", result.diagnostics.reportId!)).rejects.toThrow();
  await files.write(`${path}/index.ts`, "export {};");
  const page = await files.readReport("owner", result.diagnostics.reportId!);
  const message = `Property '${key}' is missing in type '{}' but required in type '{ ${key}: number; }'.`;
  expect(result.diagnostics.items[0].message).toBe(message.slice(0, 1024));
  expect(page).toMatchObject({ size: 1, offset: 0, diagnostic: { code: 2741, message } });
}));

test("malformed UTF-8 test output stays within the returned byte limit", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  manifest.tests = ["test.ts"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await files.write(`${path}/test.ts`, 'process.stdout.write(Buffer.alloc(8192, 255));');
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
  expect(Buffer.byteLength(result.tests.output)).toBeLessThanOrEqual(8192);
  expect(result.tests.output.length).toBeGreaterThan(0);
}));

test("local timeout bounds shell descendants holding output pipes", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  manifest.tests = ["wait.sh"];
  await files.write(`${path}/module.json`, JSON.stringify(manifest));
  await files.write(`${path}/wait.sh`, '"' + process.execPath + '" --no-install -e \'process.stdout.write(Buffer.alloc(8192, 255))\'\nsleep 120\necho should-not-complete\n');
  const started = Date.now();
  const result = await validateWorkspace(files, { path });
  expect(result).toMatchObject({ ok: false, tests: { ran: true, ok: false, reason: "timeout" } });
  expect(result.tests.output).toContain("Snapshot test deadline exceeded (30s)");
  expect(Buffer.byteLength(result.tests.output)).toBeLessThanOrEqual(8192);
  expect(Date.now() - started).toBeLessThan(35_000);
}), 40_000);

test("[AUTHOR-024] snapshot typechecking includes migration SDK imports when skipping package installation", async () => validationFixture(async (files, path) => {
  const manifest = JSON.parse((await files.read(`${path}/module.json`)).content);
  await files.write(`${path}/module.json`, JSON.stringify({ ...manifest, data: { schema: 2, migrate: "migrate.ts" } }));
  await files.write(`${path}/index.ts`, `
    import { Button } from "@chrona/web-ui";
    import { extra } from "@chrona/web-ui-extra";
    import { other } from "chrona-extra";
  `);
  await files.write(`${path}/migrate.ts`, 'import { missing } from "chrona/storage";');
  const result = await validateWorkspace(files, { path, runTests: false });
  expect(result.diagnostics.items.map(item => item.file).sort()).toEqual(["index.ts", "index.ts", "index.ts", "migrate.ts"]);
  expect(result.checks).toContainEqual(expect.objectContaining({ name: "typecheck", ok: false, detail: expect.stringContaining("incomplete") }));
  expect(result.diagnostics.items.find(item => item.file === "index.ts")?.message).toContain("'@chrona/web-ui'");
}));

test("[AUTHOR-024] validateWorkspace catches TypeScript contract errors and checks routed calls", async () => validationFixture(async (files, path) => {
  await files.write(`${path}/index.ts`, 'import { chrona } from "chrona"; export async function bad() { return chrona.call("modules.list", { nonexistentOption: 123 }); }\n');
  const brokenTs = await validateWorkspace(files, { path, runTests: false });
  expect(brokenTs.ok).toBe(false);
  expect(brokenTs.checks.find(check => check.name === "typecheck")).toMatchObject({ ok: false, detail: expect.stringMatching(/TS|TypeScript/) });

  const manifestPath = `${path}/module.json`;
  const manifest = JSON.parse((await files.read(manifestPath)).content);
  await files.write(manifestPath, JSON.stringify({ ...manifest, uses: ["modules.list"], admin: true }));
  await files.write(`${path}/index.ts`, 'import { chrona } from "chrona"; export const result = chrona.call("modules.list", { fixture: true });');
  const routed = await validateWorkspace(files, { path, runTests: false }, { async call(target, args) {
    if (target === "modules.compatibility") {
      expect(args).toMatchObject({ offline: true, manifest: { manifestVersion: 1, version: "0.1.0" } });
      return { blockers: [], warnings: [] };
    }
    if (target === "workspace-local.calls") {
      expect(args).toEqual({ uses: ["modules.list"], admin: true });
      return { declaration: 'export interface ChronaCalls { "modules.list": { args: { fixture: true }; output: string } }\n' };
    }
    return undefined;
  } });
  expect(routed.checks.find(check => check.name === "typecheck")).toMatchObject({ ok: true });
}));

describe("[AUTHOR-024] registered Web page artifacts", () => {
  const name = "reading-list", path = `sources/${name}`;
  let release: MaterialFile[];
  beforeAll(async () => fixture(async (root, files) => {
    const { CHRONA_TEST_WEB_PACKAGE: web, CHRONA_TEST_WEB_DIGEST: expected, CHRONA_TEST_BUILD_CACHE: cache } = process.env;
    if (!web || !expected || !cache) throw Error("Set CHRONA_TEST_WEB_PACKAGE, CHRONA_TEST_WEB_DIGEST and CHRONA_TEST_BUILD_CACHE");
    const app = join(root, "app"), output = join(root, name);
    for (const file of moduleTemplate({ name, description: "阅读清单", variant: "page" }).files) {
      await Bun.write(join(app, file.path), Buffer.from(file.content, file.encoding ?? "utf8"));
    }
    const result = Bun.spawnSync([process.execPath, "--no-install", join(import.meta.dir, "../Chrona/apps/cli/src/index.ts"),
      "package", "build", app, output, "--cache", cache, "--sdk-package", `web@${expected}=${web}`]);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    release = await files.snapshotRelease(output);
    expect(validateMaterial(release).record?.build.sdk).toMatchObject({ unbound: false, imports: { web: { digest: expected, unverified: false } } });
  }));

  // Keep the registration and outer hashes consistent so failures reach the Web checks.
  function page({ javascript, artifact, css }: { javascript?: string; artifact?: string; css?: string }) {
    const files = new Map(release.map(file => [file.path, { ...file }]));
    const json = (file: string) => JSON.parse(files.get(file)!.bytes.toString());
    const registration = json("page-registration.json"), paths = json("page-assets.json");
    const record = parseMaterialRecord(files.get(MATERIAL_RECORD)!.bytes);
    const { assets } = registration;
    if (artifact) {
      const original = paths[assets.javascript.name];
      files.set(artifact, { ...files.get(original)!, path: artifact });
      files.delete(original);
      record.artifacts.find(item => item.path === original)!.path = artifact;
      paths[assets.javascript.name] = artifact;
    }
    if (css === undefined) {
      const original = paths[assets.css.name];
      files.delete(original);
      record.artifacts = record.artifacts.filter(item => item.path !== original);
      delete paths[assets.css.name];
      delete assets.css;
    }
    for (const [key, text] of Object.entries({ javascript, css })) {
      if (text === undefined) continue;
      const ref = assets[key];
      files.get(paths[ref.name])!.bytes = Buffer.from(text);
      ref.sha256 = digest(text);
    }
    files.get("page-assets.json")!.bytes = Buffer.from(JSON.stringify(paths));
    files.get("page-registration.json")!.bytes = Buffer.from(JSON.stringify(registration));
    for (const item of record.artifacts) item.sha256 = digest(files.get(item.path)!.bytes);
    files.get(MATERIAL_RECORD)!.bytes = Buffer.from(JSON.stringify(record));
    return [...files.values()];
  }

  test("propagates manifest blockers without sending page text and rejects missing SDK exports", async () => {
    const incompatible = await validateSnapshot(page({}), { path, runTests: false }, { async call(target, args) {
      expect(target).toBe("modules.compatibility");
      expect(Object.keys(args).sort()).toEqual(["manifest", "offline", "protobufMaterial"]);
      expect(args.offline).toBe(true);
      return { blockers: ["manifest incompatible"] };
    } });
    expect(incompatible.ok).toBe(false);
    expect(incompatible.checks).toContainEqual(expect.objectContaining({ ok: false, detail: "manifest incompatible" }));
    const invalid = page({ javascript: 'import { missingExport } from "@chrona/web-ui"; export default missingExport;' });
    expect(checkMaterial(invalid).checks).toContainEqual(expect.objectContaining({ name: "page-artifacts", ok: false,
      detail: expect.stringContaining("@chrona/web-ui import missingExport missing") }));
  });

  test("accepts no CSS, literal colors and quoted rules but rejects external imports", () => {
    for (const css of [undefined, '.box { color: #ff0000; font-size: 11px; }\n'.repeat(200), '/* @import */ .box::after {content: "@scope"}']) {
      const { checks } = checkMaterial(page({ css }));
      expect(checks.every(check => check.ok)).toBe(true);
      expect(checks).toContainEqual({ name: "page-artifacts", ok: true });
    }
    expect(checkMaterial(page({ css: '@import "other.css";' })).checks).toContainEqual(expect.objectContaining({
      name: "page-artifacts", ok: false, detail: expect.stringContaining("scope") }));
  });

  for (const artifact of ["dist/ui.js", "dist/workspace.js", "page-bundle.js"]) {
    test(`checks the Web import map for registered ${artifact}`, () => {
      const invalid = page({ artifact, javascript: 'import browser from "undeclared-browser-package"; export default browser;' });
      expect(checkMaterial(invalid).checks).toContainEqual(expect.objectContaining({ name: "page-artifacts", ok: false,
        detail: expect.stringContaining(`${artifact}: undeclared-browser-package is not in the shared Web import map`) }));
      const valid = page({ artifact, javascript: 'import { defineChronaPage } from "@chrona/web-ui"; export default defineChronaPage(() => null);' });
      expect(checkMaterial(valid).checks).toContainEqual({ name: "page-artifacts", ok: true });
    });
  }
});

test("[SDK-083] [AUTHOR-009] selected binary descriptor and schema artifacts retain bytes and modes across export and reimport", async () => fixture(async (root, files, input) => {
  const method = "chrona.starter.v1.EchoService/Execute";
  const prefix = "contracts/protobuf/starter/";
  const generated = join(import.meta.dirname, "templates/tool/generated");
  const paths = ["descriptor.bin", ...(await readdir(join(generated, "schema"))).map(name => `schema/${name}`)];
  await mkdir(join(input.from, prefix, "schema"), { recursive: true });
  for (const path of paths) {
    await writeFile(join(input.from, prefix, path), await readFile(join(generated, path)));
    input.artifacts.push({ path: prefix + path });
  }
  await expect(files.import(input)).rejects.toThrow();
  const bytes = await Promise.all(paths.sort().map(async path => {
    const data = await readFile(join(generated, path));
    return Buffer.concat([Buffer.from(`${prefix}${path}\0${data.length}\0`), data, Buffer.from("\0")]);
  }));
  const description = "  多行\né".repeat(300) + "尾  ";
  const names = ["x", "x".repeat(42), "x".repeat(100), ...Array.from({ length: 64 }, (_, i) => `tool-${i}`)];
  const release = { ...JSON.parse(manifest), manifestVersion: 2, description,
    entry: { path: "bin/runtime", runtime: "r".repeat(129), args: [...Array(33).fill(""), " a ", " a ", description] },
    uses: ["config.read", "x.*"], settingsSchema: { label: { title: "Label", description, scope: "module", apply: "reload", schema: { type: "string", default: description } } },
    tools: names.map(name => ({ name, description, method, visibility: ["modules"], agentCallable: false })),
    protobuf: { id: "starter", sha256: digest(Buffer.concat(bytes)), methods: Object.fromEntries(names.map(name => [name, method])) } };
  await writeFile(join(input.from, "module.json"), JSON.stringify(release));
  const imported = await files.import(input);
  const calls: unknown[] = [];
  const validation = await validateWorkspace(files, { path: input.to, runTests: false }, {
    call: async (target, args) => { calls.push({ target, args }); return { blockers: [] }; },
  });
  expect(validation.checks).toContainEqual({ name: "module.json", ok: true });
  const protocolFiles = Object.fromEntries(await Promise.all(paths.map(async path =>
    [prefix + path, (await readFile(join(generated, path))).toString("base64")])));
  expect(calls).toEqual([{ target: "modules.compatibility", args: {
    manifest: release, offline: true, protobufMaterial: { id: "starter", files: protocolFiles },
  } }]);
  const out = join(root, "exported");
  expect((await files.export(input.to, out)).materialDigest).toEqual(imported.materialDigest);
  const record = parseMaterialRecord(await readFile(join(out, MATERIAL_RECORD)));
  for (const path of paths) {
    const file = join(out, prefix, path);
    const bytes = await readFile(join(generated, path));
    expect(await readFile(file)).toEqual(bytes);
    expect((await lstat(file)).mode & 0o111).toBe(0);
    expect(record.artifacts.find(file => file.path === prefix + path)?.sha256).toBe(digest(bytes));
  }
  expect((await files.import({ ...input, from: out, to: "sources/again" })).materialDigest).toEqual(imported.materialDigest);
  expect(JSON.parse(await readFile(join(out, "module.json"), "utf8"))).toEqual(release);
  const loaded = await previewMaterials(out, "starter");
  for (const path of paths) expect(Buffer.from(loaded.read(prefix + path))).toEqual(await readFile(join(generated, path)));
  await expect(previewMaterials(out, "../starter")).rejects.toThrow("Invalid Protobuf material id");
  const extra = join(out, prefix, "schema/Unused.jsonschema.strict.bundle.json");
  await writeFile(extra, "{}");
  await expect(previewMaterials(out, "starter")).rejects.toThrow("Unlisted");
  await rm(extra);
  const bin = join(out, prefix, "descriptor.bin");
  await link(bin, join(root, "hardlink"));
  await expect(previewMaterials(out, "starter")).rejects.toThrow("Invalid release file");
  await rm(join(root, "hardlink"));
  await chmod(bin, 0o755);
  await expect(previewMaterials(out, "starter")).rejects.toThrow("differs");
  await chmod(bin, 0o600);
  await writeFile(bin, "tampered");
  await expect(previewMaterials(out, "starter")).rejects.toThrow("differs");
  await rm(bin);
  await symlink(join(generated, "descriptor.bin"), bin);
  await expect(previewMaterials(out, "starter")).rejects.toThrow("Unsafe release path");
  const snapshot = await files.snapshot("sources/again");
  const descriptor = snapshot.find(file => file.path === prefix + "descriptor.bin")!;
  descriptor.executable = true;
  expect(() => validateMaterial(snapshot)).toThrow("executable mode");
  descriptor.executable = false;
  descriptor.bytes[0] ^= 1;
  expect(() => validateMaterial(snapshot)).toThrow("Artifact bytes");
}));

test("[AUTHOR-018] material selection preserves workspace paths and long build notes", () => {
  const from = "/dir".repeat(1025);
  const input = { from, to: "sources/check", source: ["module.json"], artifacts: [], build };
  const notes = { commands: Array(100).fill("x".repeat(8192)), toolchain: "x".repeat(4096), target: "y".repeat(1024) };
  expect(parseImport({ ...input, build: notes })).toEqual({ ...input, build: notes });
  expect(() => parseImport({ ...input, from: `${from}/../other` })).toThrow(/normalized absolute/);
  expect(parseImport({ ...input, source: ["module.json", "x".repeat(4097)] }).source[1]).toHaveLength(4097);
});

test("import and export preserve large sources and complete selections", async () => fixture(async (root, files, input) => {
  const paths = Array.from({length: 205}, (_, i) => `src-${i}`);
  for (const path of paths) await writeFile(join(input.from, path), path);
  const text = "页面".repeat(400000);
  await writeFile(join(input.from, "large"), text);
  const saved = await files.import({...input, source: [...input.source, ...paths, "large"]});
  const out = join(root, "large-out");
  expect((await files.export(input.to, out)).materialDigest).toBe(saved.materialDigest);
  expect(await readFile(join(out, "large"), "utf8")).toBe(text);
}));

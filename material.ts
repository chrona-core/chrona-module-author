import { createHash } from "node:crypto";
import { z } from "zod";
import { AuthorError, fail, object, relative, slug, sourceDir, materialDir, workspaceDirectory } from "./contracts";
export type MaterialFile = { path: string; bytes: Buffer; executable?: boolean };

export const MATERIAL_RECORD = "chrona-material.json";
export const SOURCE_LIMITS = { outputBytes: 16384, readCharacters: 2000 } as const;
export type Build = { commands: string[]; toolchain: string; target: string };
export type Artifact = { path: string; executable?: boolean };
export type MaterialRecord = { schema: 1; source: string[]; artifacts: (Artifact & { sha256: string })[]; build: Build & { sdk?: z.infer<typeof sdkEvidence> } };
export type ImportMaterial = { from: string; to: string; source: string[]; artifacts: Artifact[]; build: Build; overwrite?: boolean };
export type ExportMaterial = { path: string; to: string; overwrite?: boolean };
export const digest = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
export { workspaceDirectory };
function checkPaths(paths: string[]) {
  const files = new Set(paths);
  if (files.size !== paths.length) return fail("Duplicate material paths.");
  for (const path of paths) {
    for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
      if (files.has(path.slice(0, i))) return fail("Material file paths must not overlap.");
    }
  }
}
function materialPath(value: unknown) {
  const path = relative(value);
  if (["node_modules", ".venv", ".chrona"].includes(path.split("/")[0]!)) return fail("Expected a material path outside installed dependencies.");
  return path;
}
function selection(source: unknown, artifacts: unknown, recorded: boolean) {
  if (!Array.isArray(source) || !source.length || !Array.isArray(artifacts)) return fail("Expected explicit source and artifact file selections.");
  const sources = source.map(materialPath);
  if (!sources.includes("module.json")) return fail("Select module.json as source.");
  const outputs = artifacts.map(value => {
    const row = object(value, recorded ? ["path", "sha256", "executable"] : ["path", "executable"], recorded ? ["path", "sha256"] : ["path"]);
    if (row.executable !== undefined && typeof row.executable !== "boolean") return fail("Expected a boolean executable flag.");
    if (recorded && (typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256))) return fail("Expected an artifact SHA-256 digest.");
    return { path: materialPath(row.path), ...(row.executable === undefined ? {} : { executable: row.executable }), ...(recorded ? { sha256: row.sha256 as string } : {}) };
  });
  const paths = [...sources, ...outputs.map(file => file.path), MATERIAL_RECORD];
  checkPaths(paths);
  return { source: sources, artifacts: outputs };
}
// The injected SDK does not expose the module-material schema. Mirror only its
// SDK evidence here; provider identity and approval are verified by the host.
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const specifier = z.string().refine(value => value.trim().length > 0);
const symbols = z.array(z.string().min(1));
const external = z.strictObject({ path: z.string().transform(materialPath), sha256 });
const runtime = external.extend({ specifier, externals: z.record(specifier, external).optional(),
  resourceLoader: external.extend({ prefix: z.string().regex(/^\/(?:[\w-]+\/)+$/) }).optional() });
const sdkEvidence = z.strictObject({
  runtime: runtime.extend({ exports: symbols.optional(),
    externals: z.record(specifier, external.extend({ exports: symbols.optional() })).optional() }).optional(),
  unbound: z.boolean(),
  imports: z.record(z.string().regex(slug), z.strictObject({ digest: sha256, entry: sha256, builder: sha256,
    protobuf: sha256.optional(), runtime: runtime.optional(), symbols, unverified: z.boolean(),
    externalSymbols: z.record(specifier, symbols).optional() })),
});
export function buildInfo(value: unknown): Build {
  const row = object(value, ["commands", "toolchain", "target"]);
  if (!Array.isArray(row.commands)) return fail("build.commands must be an array of commands.");
  function note(field: string, value: unknown) {
    if (typeof value !== "string" || !value.length) return fail(`build.${field} must be a non-empty string.`);
    return value;
  }
  return { commands: row.commands.map((command, i) => note(`commands[${i}]`, command)),
    toolchain: note("toolchain", row.toolchain), target: note("target", row.target) };
}
export function parseImport(value: unknown): ImportMaterial {
  const row = object(value, ["from", "to", "source", "artifacts", "build", "overwrite"], ["from", "to", "source", "artifacts", "build"]);
  const overwrite = row.overwrite === undefined ? undefined : typeof row.overwrite === "boolean" ? row.overwrite : fail("Expected a boolean overwrite flag.");
  return { from: workspaceDirectory(row.from), to: sourceDir(row.to), ...selection(row.source, row.artifacts, false), build: buildInfo(row.build), ...(overwrite === undefined ? {} : { overwrite }) };
}
export function parseExport(value: unknown): ExportMaterial {
  const row = object(value, ["path", "to", "overwrite"], ["path", "to"]);
  const overwrite = row.overwrite === undefined ? undefined : typeof row.overwrite === "boolean" ? row.overwrite : fail("Expected a boolean overwrite flag.");
  return { path: materialDir(row.path), to: workspaceDirectory(row.to), ...(overwrite === undefined ? {} : { overwrite }) };
}
export function parseMaterialRecord(bytes: Buffer): MaterialRecord {
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return fail("Material record must be UTF-8 JSON."); }
  const row = object(value, ["schema", "source", "artifacts", "build"]);
  if (row.schema !== 1) return fail("Expected material record schema 1.");
  const { sdk, ...notes } = object(row.build, ["commands", "toolchain", "target", "sdk"], ["commands", "toolchain", "target"]);
  const build: MaterialRecord["build"] = buildInfo(notes);
  if (sdk !== undefined) {
    const result = sdkEvidence.safeParse(sdk);
    if (!result.success) return fail(`Invalid build.sdk at ${result.error.issues[0]!.path.join(".") || "root"}.`);
    build.sdk = result.data;
  }
  return { schema: 1, ...selection(row.source, row.artifacts, true), build } as MaterialRecord;
}
/** Validate full snapshots, including the record's actual bytes/modes and exact membership. */
export function validateMaterial(files: MaterialFile[]) {
  const recordFile = files.find(file => file.path === MATERIAL_RECORD);
  const record = recordFile ? parseMaterialRecord(recordFile.bytes) : undefined;
  if (!files.length) return fail("Empty material.");
  const paths = files.map(file => materialPath(file.path));
  checkPaths(paths);
  const sources = new Set(record?.source ?? paths);
  const artifacts = new Map(record?.artifacts.map(file => [file.path, file]));
  let total = 0;
  for (const file of files) {
    const artifact = artifacts.get(file.path);
    const source = sources.has(file.path);
    if (record && !source && !artifact && file.path !== MATERIAL_RECORD) return fail("Material contains a file outside its record.");
    total += file.bytes.length;
    if (artifact && (digest(file.bytes) !== artifact.sha256 || Boolean(file.executable) !== Boolean(artifact.executable))) throw new AuthorError("conflict", "Artifact bytes or executable mode differ from the material record.");
  }
  if (record && files.length !== record.source.length + record.artifacts.length + 1) return fail("Material record names missing files.");
  const runtime = record?.build.sdk?.runtime;
  if (runtime) {
    // Only the provider's own runtime is in this snapshot, not its imported SDKs.
    for (const entry of [runtime, ...Object.values(runtime.externals ?? {}), runtime.resourceLoader]) {
      if (!entry) continue;
      const actual = artifacts.size ? artifacts.get(entry.path)?.sha256 :
        sources.has(entry.path) && digest(files.find(file => file.path === entry.path)!.bytes);
      if (actual !== entry.sha256) throw new AuthorError("conflict", `build.sdk.runtime does not match ${entry.path}.`);
    }
  }
  return { bytes: total, record };
}
export function materialSummary(files: MaterialFile[]) {
  // The stage proof and kernel digest must identify the same frozen bytes.
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(file.path).update("\0");
    hash.update(`${file.executable ? "755" : "644"}:${file.bytes.length}:`);
    hash.update(file.bytes).update("\0");
  }
  return { files: files.length, bytes: files.reduce((total, file) => total + file.bytes.length, 0), materialDigest: hash.digest("hex") };
}

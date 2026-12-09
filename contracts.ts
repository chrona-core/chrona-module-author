/** Ordinary application contracts. None of these values confer kernel authority. */
export class AuthorError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
export const fail = (message: string): never => { throw new AuthorError("invalid", message); };
export type Intent = { changes: string[]; preserves: string[] };
export type Target = { name: string; moduleId: string | null; expectedActiveHash: string | null };
type SubmissionItem = { name: string; dir: string; intent: Intent };
export type MaterialItem = SubmissionItem & { materialDigest?: string };
export type GitItem = SubmissionItem & { commit: string };
export type Submit = { admissionId: string; requestKey: string; item: MaterialItem | GitItem };
export type Source = { admissionId: string; moduleId: string; hash: string; to: string };
export type GitSourceSeed = { dir: string; commit: string };
export type Receipt = { receiptId: string } | { requestKey: string } | { admissionId: string; requestKey: string };
export type Provenance = { kind: "local"; label: string } | { kind: "kernel-source"; moduleId: string; hash: string; materialDigest: string };
export type Stage = { name: string; from: string; to: string; provenance: Provenance };
export function object(value: unknown, keys: string[], required = keys): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("Expected an object.");
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !keys.includes(key)) || required.some(key => !Object.hasOwn(result, key))) return fail("Unexpected or missing fields.");
  return result;
}
function hasControl(value: string, allowWhitespace = false): boolean {
  return Array.from(value).some(character => {
    const code = character.charCodeAt(0);
    return (code < 32 || code === 127) && !(allowWhitespace && [9, 10, 13].includes(code));
  });
}
export function text(value: unknown, max = 200): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || hasControl(value, true)) return fail("Expected bounded text.");
  return value;
}
export function name(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z][a-z0-9-]{1,40}$/.test(value) || value === "agent") {
    return fail("Use a lowercase application name like read-later (2–41 letters, digits or hyphens, starting with a letter). The name agent is reserved.");
  }
  return value;
}
export function hash(value: unknown): string {
  const result = text(value, 64);
  if (!/^[a-f0-9]{64}$/.test(result)) return fail("Expected an immutable version hash.");
  return result;
}
function gitCommit(value: unknown): string {
  if (typeof value !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value)) return fail("Expected a full lowercase Git commit ID.");
  return value;
}
export function intent(value: unknown): Intent {
  const row = object(value, ["changes", "preserves"], ["changes"]);
  const lines = (value: unknown, min: number) => {
    if (!Array.isArray(value) || value.length < min || value.length > 20) return fail("Expected bounded intent lines.");
    return value.map(line => text(line, 500).trim());
  };
  return { changes: lines(row.changes, 1), preserves: lines(row.preserves ?? [], 0) };
}
export function relative(value: unknown): string {
  const result = text(value, 4096);
  const parts = result.split("/");
  if (result.includes("\\") || result.includes(":") || hasControl(result) || parts.some(part => !part || part === "." || part === ".." || part === ".git")) return fail("Expected a safe relative source path.");
  return result;
}
export function sourceDir(value: unknown): string {
  const result = relative(value);
  if (!/^sources\/[a-z][a-z0-9-]{0,63}$/.test(result)) return fail("Expected sources/<workspace>.");
  return result;
}
export function submitDir(value: unknown): string {
  const result = relative(value);
  if (!/^sources\/[a-z][a-z0-9-]{0,63}$/.test(result) && !/^packages\/[a-z][a-z0-9-]{0,63}\/source$/.test(result)) return fail("Expected an own source workspace or staged package source.");
  return result;
}
export function parseTemplate(value: unknown): { name: string; description: string; variant?: "tool" | "page"; to?: string } {
  const row = object(value, ["name", "description", "variant", "to"], ["name", "description"]);
  const variant = row.variant;
  if (variant !== undefined && variant !== "tool" && variant !== "page") return fail("Expected template variant tool or page.");
  return { name: name(row.name), description: text(row.description, 500), variant, ...(row.to === undefined ? {} : { to: text(row.to, 1000) }) };
}
export function parseSubmit(value: unknown): Submit {
  const row = object(value, ["admissionId", "requestKey", "item"]);
  return { admissionId: text(row.admissionId), requestKey: text(row.requestKey), item: parseSubmitItem(row.item) };
}
function gitDirectory(value: unknown): string {
  const dir = text(value, 4096);
  return dir.startsWith("/") ? dir : submitDir(dir);
}
function parseSubmitItem(value: unknown, staged = true): Submit["item"] {
  const item = object(value, ["name", "dir", "intent", "commit", ...(staged ? ["materialDigest"] : [])], ["name", "dir", "intent"]);
  const common = { name: name(item.name), intent: intent(item.intent) };
  if (item.commit !== undefined) {
    if (item.materialDigest !== undefined) return fail("Use a Git commit or a material digest.");
    return { ...common, dir: gitDirectory(item.dir), commit: gitCommit(item.commit) };
  }
  return { ...common, dir: staged ? submitDir(item.dir) : sourceDir(item.dir),
    ...(item.materialDigest === undefined ? {} : { materialDigest: hash(item.materialDigest) }) };
}
export function parseWorkspaceSubmitItem(value: unknown): Submit["item"] {
  return parseSubmitItem(value, false);
}
export function parseCheckout(row: Record<string, unknown>): Omit<Source, "admissionId"> {
  return { moduleId: text(row.moduleId), hash: hash(row.hash), to: row.to === "git" ? "git" : sourceDir(row.to) };
}
export function parseSource(value: unknown): Source {
  const row = object(value, ["admissionId", "moduleId", "hash", "to"]);
  return { admissionId: text(row.admissionId), moduleId: text(row.moduleId), hash: hash(row.hash), to: sourceDir(row.to) };
}
export function parseGitSource(row: Record<string, unknown>): Omit<Source, "to"> & { format: "git"; seed?: GitSourceSeed } {
  const input = object(row, ["admissionId", "moduleId", "hash", "format", "seed"], ["admissionId", "moduleId", "hash", "format"]);
  const source = { admissionId: text(input.admissionId), moduleId: text(input.moduleId), hash: hash(input.hash), format: "git" as const };
  if (input.seed === undefined) return source;
  const seed = object(input.seed, ["dir", "commit"]);
  return { ...source, seed: { dir: gitDirectory(seed.dir), commit: gitCommit(seed.commit) } };
}
export function parseReceipt(value: unknown): Receipt {
  if (value && typeof value === "object" && "receiptId" in value) {
    const row = object(value, ["receiptId"]);
    return { receiptId: text(row.receiptId) };
  }
  const row = object(value, ["admissionId", "requestKey"], ["requestKey"]);
  return { ...(row.admissionId === undefined ? {} : { admissionId: text(row.admissionId) }), requestKey: text(row.requestKey) };
}
export function parseStage(value: unknown): Stage {
  const row = object(value, ["name", "from", "to", "provenance"]);
  const to = relative(row.to);
  if (!/^packages\/[a-z][a-z0-9-]{0,63}$/.test(to)) return fail("Expected packages/<stage>.");
  let provenance: Provenance;
  if (row.provenance && typeof row.provenance === "object" && "kind" in row.provenance && row.provenance.kind === "local") {
    const p = object(row.provenance, ["kind", "label"]);
    provenance = { kind: "local", label: text(p.label, 300) };
  } else {
    const p = object(row.provenance, ["kind", "moduleId", "hash", "materialDigest"]);
    if (p.kind !== "kernel-source") return fail("Expected local or kernel-source provenance.");
    provenance = { kind: "kernel-source", moduleId: text(p.moduleId), hash: hash(p.hash), materialDigest: hash(p.materialDigest) };
  }
  return { name: name(row.name), from: submitDir(row.from), to, provenance };
}
export function limitInputBytes(value: unknown, max: number): void {
  if (Buffer.byteLength(JSON.stringify(value)) > max) fail("Input exceeds its byte budget.");
}
export function structuredInput(args: Record<string, unknown>, max = 24000): unknown {
  object(args, ["input"]);
  if (!args.input || typeof args.input !== "object" || Array.isArray(args.input)) return fail("Expected structured input.");
  limitInputBytes(args.input, max);
  return args.input;
}
export function integer(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > max) return fail("Expected a bounded nonnegative integer.");
  return value as number;
}

export type Validate = { path: string; runTests?: boolean; diagnosticOffset?: number };
export function parseValidate(value: unknown): Validate {
  const row = object(value, ["path", "runTests", "diagnosticOffset"], ["path"]);
  const runTests = row.runTests === undefined ? undefined : typeof row.runTests === "boolean" ? row.runTests : fail("Expected a boolean runTests flag.");
  return { path: submitDir(row.path), ...(runTests === undefined ? {} : { runTests }),
    ...(row.diagnosticOffset === undefined ? {} : { diagnosticOffset: integer(row.diagnosticOffset, 0, Number.MAX_SAFE_INTEGER) }) };
}

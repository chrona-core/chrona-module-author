import { isAbsolute, normalize } from "node:path";

/** Ordinary application contracts. None of these values confer kernel authority. */
export class AuthorError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
export const fail = (message: string): never => { throw new AuthorError("invalid", message); };
export type Source = { admissionId: string; moduleId: string; hash: string; to: string };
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
export function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || hasControl(value, true)) return fail("Expected non-empty text.");
  return value;
}
export const slug = /^[a-z][a-z0-9-]*$/;
// Mirror the kernel and local capability identities. They remain legal routed targets.
const reservedNames = new Set([
  "modules", "approvals", "settings", "config", "secrets", "activity", "timers", "agent",
  "runtime-callback", "tool-delegation", "workspace-local", "module-callback",
]);
export function name(value: unknown): string {
  if (typeof value !== "string" || !slug.test(value)) {
    return fail("Use a lowercase application name like read-later (letters, digits or hyphens, starting with a letter).");
  }
  if (reservedNames.has(value)) return fail("Reserved module name.");
  return value;
}
export function hash(value: unknown): string {
  const result = text(value);
  if (!/^[a-f0-9]{64}$/.test(result)) return fail("Expected an immutable version hash.");
  return result;
}
export function workspaceDirectory(path: unknown): string {
  if (typeof path !== "string" || !isAbsolute(path) || normalize(path) !== path || path === "/" || path.includes("\\") || hasControl(path)) {
    return fail("Expected an explicit normalized absolute workspace directory.");
  }
  return path;
}
export function relative(value: unknown): string {
  const result = text(value);
  const parts = result.split("/");
  if (result.includes("\\") || result.includes(":") || hasControl(result) || parts.some(part => !part || part === "." || part === ".." || part === ".git")) return fail("Expected a safe relative source path.");
  return result;
}
export function sourceDir(value: unknown): string {
  const result = relative(value);
  if (!/^sources\/[a-z][a-z0-9-]*$/.test(result)) return fail("Expected sources/<workspace>.");
  return result;
}
export function materialDir(value: unknown): string {
  const result = relative(value);
  if (!/^sources\/[a-z][a-z0-9-]*$/.test(result) && !/^packages\/[a-z][a-z0-9-]*\/source$/.test(result)) return fail("Expected an own source workspace or staged package source.");
  return result;
}
export function parseTemplate(value: unknown): { name: string; description: string; variant?: "tool" | "page"; to?: string } {
  const row = object(value, ["name", "description", "variant", "to"], ["name", "description"]);
  const variant = row.variant;
  if (variant !== undefined && variant !== "tool" && variant !== "page") return fail("Expected template variant tool or page.");
  if (typeof row.description !== "string" || !row.description.length) return fail("Module description must be a non-empty string.");
  return { name: name(row.name), description: row.description, variant, ...(row.to === undefined ? {} : { to: workspaceDirectory(row.to) }) };
}
export function parseCheckout(row: Record<string, unknown>): Omit<Source, "admissionId" | "to"> & { to?: string } {
  return { moduleId: text(row.moduleId), hash: hash(row.hash), ...(row.to === undefined ? {} : { to: row.to === "git" ? "git" : sourceDir(row.to) }) };
}
export function parseSource(value: unknown): Source {
  const row = object(value, ["admissionId", "moduleId", "hash", "to"]);
  return { admissionId: text(row.admissionId), moduleId: text(row.moduleId), hash: hash(row.hash), to: sourceDir(row.to) };
}
export function parseGitSource(row: Record<string, unknown>) {
  const input = object(row, ["admissionId", "moduleId", "hash", "format"]);
  return { admissionId: text(input.admissionId), moduleId: text(input.moduleId), hash: hash(input.hash), format: "git" as const };
}
export function parseStage(value: unknown): Stage {
  const row = object(value, ["name", "from", "to", "provenance"]);
  const to = relative(row.to);
  if (!/^packages\/[a-z][a-z0-9-]*$/.test(to)) return fail("Expected packages/<stage>.");
  let provenance: Provenance;
  if (row.provenance && typeof row.provenance === "object" && "kind" in row.provenance && row.provenance.kind === "local") {
    const p = object(row.provenance, ["kind", "label"]);
    provenance = { kind: "local", label: text(p.label) };
  } else {
    const p = object(row.provenance, ["kind", "moduleId", "hash", "materialDigest"]);
    if (p.kind !== "kernel-source") return fail("Expected local or kernel-source provenance.");
    provenance = { kind: "kernel-source", moduleId: text(p.moduleId), hash: hash(p.hash), materialDigest: hash(p.materialDigest) };
  }
  return { name: name(row.name), from: materialDir(row.from), to, provenance };
}
export function structuredInput(args: Record<string, unknown>): unknown {
  object(args, ["input"]);
  if (!args.input || typeof args.input !== "object" || Array.isArray(args.input)) return fail("Expected structured input.");
  return args.input;
}
export function integer(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > max) return fail("Expected a bounded nonnegative integer.");
  return value as number;
}

export type Validate = { path: string; runTests?: boolean; diagnosticOffset?: number };
export function parseValidate(value: unknown, localSelection = false): Validate {
  const row = object(value, ["path", "runTests", "diagnosticOffset"], localSelection ? [] : ["path"]);
  const runTests = row.runTests === undefined ? undefined : typeof row.runTests === "boolean" ? row.runTests : fail("Expected a boolean runTests flag.");
  let path: string;
  try {
    path = localSelection ? sourceDir(row.path === undefined ? "sources/check" : row.path) : materialDir(row.path);
  } catch (error) {
    if (!(error instanceof AuthorError)) throw error;
    return fail(localSelection
      ? 'For local validation use path: "sources/check" and put the absolute build directory in material.from.'
      : 'Use an existing Author path such as "sources/check" or "packages/check/source". For local files supply name and release or material.');
  }
  return { path, ...(runTests === undefined ? {} : { runTests }),
    ...(row.diagnosticOffset === undefined ? {} : { diagnosticOffset: integer(row.diagnosticOffset, 0, Number.MAX_SAFE_INTEGER) }) };
}

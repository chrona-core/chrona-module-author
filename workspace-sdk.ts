import { existsSync, lstatSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const defaultRuntimeImports: Record<string, string> = {
  react: "/runtime/react.js",
  "react/jsx-runtime": "/runtime/jsx-runtime.js",
  "react-dom": "/runtime/react-dom.js",
  "react-dom/client": "/runtime/react-dom-client.js",
  "@tanstack/react-query": "/runtime/react-query.js",
  "lucide-react": "/runtime/icons.js",
  "@chrona/web-ui": "/runtime/web-ui.js",
};

export const WORKSPACE_GLOBALS_DTS = `declare namespace Bun {
  const env: Record<string, string | undefined>;
  function file(path: string | URL): { text(): Promise<string>; json(): Promise<any>; arrayBuffer(): Promise<ArrayBuffer>; bytes(): Promise<Uint8Array>; exists(): Promise<boolean> };
  function write(destination: string | URL, input: string | Uint8Array | ArrayBuffer): Promise<number>;
  class Transpiler {
    constructor(options?: { loader?: "js" | "jsx" | "ts" | "tsx" });
    scan(code: string | Uint8Array): { exports: string[]; imports: { path: string; kind: string }[] };
    transformSync(code: string | Uint8Array): string;
  }
  function serve(options: { port?: number; hostname?: string; unix?: string; idleTimeout?: number; fetch(request: Request, server?: any): Response | Promise<Response> }): { port: number; url: URL; stop(closeActiveConnections?: boolean): void };
  function plugin(input: { name: string; setup(build: any): void | Promise<void> }): void;
  function build(options: { entrypoints: string[]; target?: string; format?: string; external?: string[]; minify?: boolean; sourcemap?: any; define?: Record<string, string>; plugins?: { name: string; setup(build: any): void | Promise<void> }[] }): Promise<{ success: boolean; logs: any[]; outputs: { path: string; kind: string; loader?: string; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }[] }>;
  function spawn(cmd: string[], options?: any): any;
  function spawnSync(cmd: string[], options?: any): any;
  function sleep(ms: number): Promise<void>;
  function which(bin: string): string | null;
  function resolveSync(specifier: string, parent: string): string;
}
interface ImportMeta {
  dir: string;
  dirname: string;
  filename: string;
  path: string;
  url: string;
  main: boolean;
}
declare namespace NodeJS {
  interface ProcessEnv { [key: string]: string | undefined; }
  interface ErrnoException extends Error { errno?: number; code?: string; path?: string; syscall?: string; }
  type Platform = string;
  type Signals = string;
}
declare const process: {
  env: NodeJS.ProcessEnv;
  cwd(): string;
  argv: string[];
  execPath: string;
  platform: string;
  arch: string;
  pid: number;
  getuid?(): number;
  exit(code?: number): never;
  exitCode?: number;
  kill(pid: number, signal?: string | number): boolean;
  stdout: { write(chunk: string | Uint8Array): boolean };
  stderr: { write(chunk: string | Uint8Array): boolean };
  on(event: string, listener: (...args: any[]) => void): any;
  once(event: string, listener: (...args: any[]) => void): any;
  off(event: string, listener: (...args: any[]) => void): any;
};
interface Buffer extends Uint8Array {
  toString(encoding?: string, start?: number, end?: number): string;
  equals(other: Uint8Array): boolean;
  subarray(start?: number, end?: number): Buffer;
  writeUInt32BE(value: number, offset?: number): number;
  readUInt32BE(offset?: number): number;
}
declare const Buffer: {
  from(value: string | ArrayLike<number> | ArrayBufferView | ArrayBuffer, encoding?: string): Buffer;
  alloc(size: number, fill?: number | string): Buffer;
  allocUnsafe(size: number): Buffer;
  concat(list: ReadonlyArray<Uint8Array>, totalLength?: number): Buffer;
  byteLength(string: string | Uint8Array, encoding?: string): number;
  isBuffer(obj: any): obj is Buffer;
};
declare module "bun" {
  export const env: typeof Bun.env;
  export const file: typeof Bun.file;
  export const write: typeof Bun.write;
  export const serve: typeof Bun.serve;
  export const plugin: typeof Bun.plugin;
  export const build: typeof Bun.build;
  export const spawn: typeof Bun.spawn;
  export const spawnSync: typeof Bun.spawnSync;
  export const sleep: typeof Bun.sleep;
  export const which: typeof Bun.which;
  export const Transpiler: typeof Bun.Transpiler;
}
declare module "bun:sqlite" { export interface DatabaseOptions { readonly?: boolean; create?: boolean; readwrite?: boolean; safeIntegers?: boolean; strict?: boolean } export class Database { constructor(filename?: string, options?: any); exec(sql: string): void; run(sql: string, params?: any): { changes: number }; query<T = unknown, P = unknown>(sql: string): any; prepare(sql: string): any; transaction<T extends (...args: any[]) => any>(fn: T): T; close(throwOnError?: boolean): void; } }
declare module "bun:test" { export function test(name: string, fn: () => any, timeout?: number): void; export function describe(name: string, fn: () => void): void; export function beforeEach(fn: () => any): void; export function afterEach(fn: () => any): void; export function expect(actual: any): any; }
declare module "node:fs" {
  export function existsSync(path: string | URL): boolean;
  export function readFileSync(path: string | URL, encoding: BufferEncoding | "utf8" | "utf-8"): string;
  export function readFileSync(path: string | URL, options?: any): Buffer;
  export function writeFileSync(path: string | URL, data: string | Uint8Array, options?: any): void;
  export function appendFileSync(path: string | URL, data: string | Uint8Array, options?: any): void;
  export function mkdirSync(path: string | URL, options?: any): string | undefined;
  export function rmSync(path: string | URL, options?: any): void;
  export function renameSync(oldPath: string | URL, newPath: string | URL): void;
  export function copyFileSync(src: string | URL, dest: string | URL, mode?: number): void;
  export function cpSync(src: string | URL, dest: string | URL, options?: any): void;
  export function statSync(path: string | URL, options?: any): any;
  export function lstatSync(path: string | URL, options?: any): any;
  export function readdirSync(path: string | URL, options?: any): any[];
  export function realpathSync(path: string | URL, options?: any): string;
  export function chmodSync(path: string | URL, mode: number | string): void;
  export function unlinkSync(path: string | URL): void;
  export function symlinkSync(target: string | URL, path: string | URL, type?: string): void;
  export function accessSync(path: string | URL, mode?: number): void;
  export function openSync(path: string | URL, flags: string | number, mode?: number): number;
  export function closeSync(fd: number): void;
  export const constants: Record<string, number>;
}
declare module "node:fs/promises" {
  export function readFile(path: string | URL, encoding: BufferEncoding | "utf8" | "utf-8"): Promise<string>;
  export function readFile(path: string | URL, options?: any): Promise<Buffer>;
  export function writeFile(path: string | URL, data: string | Uint8Array, options?: any): Promise<void>;
  export function appendFile(path: string | URL, data: string | Uint8Array, options?: any): Promise<void>;
  export function mkdir(path: string | URL, options?: any): Promise<string | undefined>;
  export function mkdtemp(prefix: string, options?: any): Promise<string>;
  export function rm(path: string | URL, options?: any): Promise<void>;
  export function rename(oldPath: string | URL, newPath: string | URL): Promise<void>;
  export function copyFile(src: string | URL, dest: string | URL, mode?: number): Promise<void>;
  export function cp(src: string | URL, dest: string | URL, options?: any): Promise<void>;
  export function stat(path: string | URL, options?: any): Promise<any>;
  export function lstat(path: string | URL, options?: any): Promise<any>;
  export function readdir(path: string | URL, options?: any): Promise<any[]>;
  export function realpath(path: string | URL, options?: any): Promise<string>;
  export function chmod(path: string | URL, mode: number | string): Promise<void>;
  export function unlink(path: string | URL): Promise<void>;
  export function link(existingPath: string | URL, newPath: string | URL): Promise<void>;
  export function symlink(target: string | URL, path: string | URL, type?: string): Promise<void>;
  export function access(path: string | URL, mode?: number): Promise<void>;
  export function open(path: string | URL, flags?: string | number, mode?: number): Promise<any>;
  export function opendir(path: string | URL, options?: any): Promise<any>;
}
declare module "node:path" {
  export function join(...paths: string[]): string;
  export function resolve(...paths: string[]): string;
  export function dirname(path: string): string;
  export function basename(path: string, ext?: string): string;
  export function extname(path: string): string;
  export function relative(from: string, to: string): string;
  export function normalize(path: string): string;
  export function isAbsolute(path: string): boolean;
  export function parse(path: string): { root: string; dir: string; base: string; ext: string; name: string };
  export const sep: string;
  export const delimiter: string;
}
declare module "node:assert" { const m: any; export const strict: any; export default m; }
declare module "node:assert/strict" {
  function assert(value: unknown, message?: string | Error): asserts value;
  namespace assert {
    function equal(actual: unknown, expected: unknown, message?: string | Error): void;
    function notEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function deepEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function ok(value: unknown, message?: string | Error): asserts value;
    function throws(block: () => unknown, error?: unknown, message?: string | Error): void;
    function rejects(block: Promise<unknown> | (() => Promise<unknown>), error?: unknown, message?: string | Error): Promise<void>;
    function match(string: string, regexp: RegExp, message?: string | Error): void;
  }
  export = assert;
}
declare module "node:crypto" {
  export function randomUUID(): string;
  export function randomBytes(size: number): Buffer;
  export function createHash(algorithm: string): { update(data: string | Uint8Array): any; digest(encoding: "hex"): string; digest(): Buffer };
  export function createHmac(algorithm: string, key: string | Uint8Array): { update(data: string | Uint8Array): any; digest(encoding: "hex"): string; digest(): Buffer };
  export function timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean;
}
declare module "node:os" { export function tmpdir(): string; export function homedir(): string; export function platform(): string; }
declare module "node:url" { export function fileURLToPath(url: string | URL): string; export function pathToFileURL(path: string): URL; }
declare module "node:child_process" {
  export function spawn(command: string, args?: readonly string[], options?: any): any;
  export function spawnSync(command: string, args?: readonly string[], options?: any): any;
  export function execFile(file: string, args?: readonly string[], options?: any, callback?: any): any;
  export function execFileSync(file: string, args?: readonly string[], options?: any): any;
}
declare module "node:async_hooks" { export class AsyncLocalStorage<T> { run<R>(store: T, callback: () => R): R; getStore(): T | undefined; } }
declare module "node:net" { export function createServer(options?: any, connectionListener?: any): any; export function createConnection(options: any, connectionListener?: any): any; export class Socket { [key: string]: any; } }
declare module "node:http" { export function createServer(options?: any, requestListener?: any): any; export function request(options: any, callback?: any): any; }
declare module "node:https" { export function request(options: any, callback?: any): any; }
declare module "node:events" { export class EventEmitter { on(event: string, listener: (...args: any[]) => void): this; once(event: string, listener: (...args: any[]) => void): this; off(event: string, listener: (...args: any[]) => void): this; emit(event: string, ...args: any[]): boolean; } }
declare module "node:stream" { export class Readable { [key: string]: any; } export class Writable { [key: string]: any; } }
declare module "node:util" { export function promisify<T extends (...args: any[]) => any>(fn: T): (...args: any[]) => Promise<any>; export function inspect(object: any, options?: any): string; }
declare module "node:string_decoder" { export class StringDecoder { constructor(encoding?: string); write(buffer: Uint8Array): string; end(buffer?: Uint8Array): string; } }
type BufferEncoding = "ascii" | "utf8" | "utf-8" | "utf16le" | "ucs2" | "ucs-2" | "base64" | "base64url" | "latin1" | "binary" | "hex";
`;

export function resolveHostSdkDir(): string | undefined {
  const dir = process.env.CHRONA_SDK;
  return dir && existsSync(join(dir, "sdk.d.ts")) ? resolve(dir) : undefined;
}

/** Keep the same explicit package selection on both commands. No directory is inferred. */
export function workspaceSdkNext(providers: string[]) {
  const args = providers.map((provider, i) => ` --sdk-package "${provider}@\${SDK_DIGEST_${i + 1}:?}=\${SDK_DIR_${i + 1}:?}"`).join("");
  return [
    ...providers.map((provider, i) => `SDK preparation unavailable without an authorized target for ${provider}. For offline use set SDK_DIGEST_${i + 1} and SDK_DIR_${i + 1} to its approved runtime material digest and complete package directory.`),
    `chrona package sdk .${args}`,
    "chrona package prepare . --cache ../cache",
    `chrona package build . ../release --cache ../cache${args}`,
  ];
}

export async function workspaceProviders(workspace: string) {
  const path = join(workspace, "module.config.ts");
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw Error("Expected a regular module.config.ts");
  const ts = await import("typescript");
  const file = ts.createSourceFile(path, await readFile(path, "utf8"), ts.ScriptTarget.Latest);
  const providers = new Set<string>();
  for (const node of file.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const clause = node.importClause, bindings = clause?.namedBindings;
    if (clause?.isTypeOnly || (!clause?.name && bindings && ts.isNamedImports(bindings) &&
      bindings.elements.length && bindings.elements.every(item => item.isTypeOnly))) continue;
    const match = /^@chrona\/([a-z][a-z0-9-]*)-sdk$/.exec(node.moduleSpecifier.text);
    if (match) providers.add(match[1]!);
  }
  return [...providers];
}

export function workspaceCompilerOptions(options: { hasChrona: boolean; hasWebUi: boolean }) {
  const paths: Record<string, string[]> = {};
  if (options.hasChrona) {
    Object.assign(paths, {
      chrona: ["./.chrona/chrona/sdk.d.ts"],
      "chrona/storage": ["./.chrona/chrona/storage.d.ts"],
      "chrona/testing": ["./.chrona/chrona/testing.d.ts"],
      "chrona/preview": ["./.chrona/chrona/preview.d.ts"],
      "chrona/protobuf": ["./.chrona/chrona/protobuf.d.ts"],
      "chrona/process": ["./.chrona/chrona/process.d.ts"],
      "chrona/transport": ["./.chrona/chrona/transport.d.ts"],
    });
  }
  return {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    isolatedModules: true,
    moduleDetection: "force",
    esModuleInterop: true,
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
    lib: ["ESNext", "DOM", "DOM.Iterable"],
    types: [],
    paths,
  };
}

/** Only declarations go into an exported project. Provider artifacts stay with the standard CLI. */
export async function writeWorkspaceShims(workspace: string, options: { uses?: string[]; admin?: boolean; call?: (target: string, args: Record<string, unknown>) => Promise<unknown>; writeProjectConfigs?: boolean } = {}) {
  const root = join(workspace, ".chrona"), sdkDir = resolveHostSdkDir();
  const create = { mode: 0o600, flag: "wx" };
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, "globals.d.ts"), WORKSPACE_GLOBALS_DTS, create);
  if (sdkDir) {
    const types = join(root, "chrona");
    await mkdir(types, { mode: 0o700 });
    const manifest = join(workspace, "module.json");
    let calls: string | undefined;
    if (options.call && (options.uses || lstatSync(manifest, { throwIfNoEntry: false })?.isFile())) {
      const { uses = [], admin = false } = options.uses ? options : JSON.parse(await readFile(manifest, "utf8"));
      const response = await options.call("workspace-local.calls", { uses, admin }) as { declaration?: unknown } | null;
      if (typeof response?.declaration !== "string" || !response.declaration.trim()) throw new Error("Workspace call declarations are unavailable.");
      calls = response.declaration;
    }
    for (const file of await readdir(sdkDir)) if (file.endsWith(".d.ts")) {
      await writeFile(join(types, file), file === "calls.d.ts" && calls ? calls : await readFile(join(sdkDir, file)), create);
    }
    // Only validate.ts's disposable test directory needs a preload, never the user's workspace.
    if (options.writeProjectConfigs === false && !process.env.CHRONA_SDK_LOADER) {
      const loader = pathToFileURL(join(sdkDir, "chrona-sdk-loader.ts")).href;
      await writeFile(join(root, "preload.ts"), `process.env.CHRONA_SDK = ${JSON.stringify(sdkDir)};\nawait import(${JSON.stringify(loader)});\n`, create);
    }
  }
  return { hasChrona: !!sdkDir, hasWebUi: false };
}

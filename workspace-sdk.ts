import { existsSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export type WebSdkBundle = {
  buildPageJs: string;
  buildPageDts: string;
  webUiDts: string;
  runtimeImports: Record<string, string>;
};

const defaultRuntimeImports: Record<string, string> = {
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
declare module "bun:sqlite" { export class Database { constructor(filename?: string, options?: any); exec(sql: string): void; query(sql: string): any; prepare(sql: string): any; transaction<T extends (...args: any[]) => any>(fn: T): T; close(throwOnError?: boolean): void; } }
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
  if (process.env.CHRONA_SDK && existsSync(join(process.env.CHRONA_SDK, "sdk.ts"))) return resolve(process.env.CHRONA_SDK);
  const sibling = fileURLToPath(new URL("../Chrona/packages/app-sdk", import.meta.url));
  return existsSync(join(sibling, "sdk.ts")) ? sibling : undefined;
}

export async function resolveWebSdk(call?: (target: string, args: Record<string, unknown>) => Promise<unknown>): Promise<WebSdkBundle | undefined> {
  if (call) {
    try {
      const response = await call("web.catalog", { sdk: true }) as { sdk?: Partial<WebSdkBundle> } | null;
      if (response?.sdk?.buildPageJs && response.sdk.webUiDts) {
        return {
          buildPageJs: response.sdk.buildPageJs,
          buildPageDts: response.sdk.buildPageDts ?? 'export declare function buildChronaPage(options: { entry: string; module: string; css?: string }): Promise<{ javascript: string; css?: string }>;\n',
          webUiDts: response.sdk.webUiDts,
          runtimeImports: response.sdk.runtimeImports ?? defaultRuntimeImports,
        };
      }
    } catch {
      // Fall back to local sibling checkout in offline/dev harnesses when Web is not active.
    }
  }
  const sibling = fileURLToPath(new URL("../chrona-module-web/sdk", import.meta.url));
  if (!existsSync(join(sibling, "build-page.js")) || !existsSync(join(sibling, "web-ui.d.ts"))) return undefined;
  const [buildPageJs, buildPageDts, webUiDts] = await Promise.all([
    readFile(join(sibling, "build-page.js"), "utf8"),
    readFile(join(sibling, "build-page.d.ts"), "utf8").catch(() => 'export declare function buildChronaPage(options: { entry: string; module: string; css?: string }): Promise<{ javascript: string; css?: string }>;\n'),
    readFile(join(sibling, "web-ui.d.ts"), "utf8"),
  ]);
  return { buildPageJs, buildPageDts, webUiDts, runtimeImports: defaultRuntimeImports };
}

export function renderWorkspacePreload(options: { processHelper?: string; hasWebUi: boolean }): string {
  const helperLine = options.processHelper
    ? `process.env.CHRONA_PROCESS_HELPER ??= ${JSON.stringify(options.processHelper)};\n`
    : "";
  const webUiBlock = options.hasWebUi
    ? `    build.module("@chrona/web-ui/build-page", () => ({\n      contents: \`export * from \${JSON.stringify(join(root, "web-ui", "build-page.js"))};\`,\n      loader: "js",\n    }));\n`
    : "";
  return [
    'import { plugin } from "bun";',
    'import { mkdirSync } from "node:fs";',
    'import { tmpdir } from "node:os";',
    'import { dirname, join } from "node:path";',
    'import { fileURLToPath } from "node:url";',
    "",
    "const root = dirname(fileURLToPath(import.meta.url));",
    'const sdk = process.env.CHRONA_SDK ?? join(root, "chrona-runtime");',
    "process.env.CHRONA_SDK ??= sdk;",
    helperLine + 'if (!process.env.CHRONA_DATA) {',
    '  const scratch = join(tmpdir(), `chrona-workspace-${process.pid}`);',
    '  const data = join(scratch, "data");',
    '  const content = join(scratch, "content");',
    "  mkdirSync(data, { recursive: true });",
    "  mkdirSync(content, { recursive: true });",
    "  process.env.CHRONA_DATA = data;",
    "  process.env.CHRONA_CONTENT ??= content;",
    "}",
    "",
    "plugin({",
    '  name: "chrona-workspace-sdk",',
    "  setup(build) {",
    "    for (const [name, file] of [",
    '      ["chrona", "sdk.ts"],',
    '      ["chrona/testing", "testing.ts"],',
    '      ["chrona/preview", "preview.ts"],',
    '      ["chrona/process", "process.ts"],',
    '      ["chrona/transport", "transport.ts"],',
    "    ]) {",
    '      build.module(name, () => ({ contents: `export * from ${JSON.stringify(join(sdk, file))};`, loader: "js" }));',
    "    }",
    webUiBlock + "  },",
    "});",
    "",
  ].join("\n");
}

export function renderWorkspaceTsconfig(options: { hasChrona: boolean; hasWebUi: boolean }): string {
  const paths: Record<string, string[]> = {};
  if (options.hasChrona) {
    Object.assign(paths, {
      chrona: ["./.chrona/chrona/sdk.d.ts"],
      "chrona/testing": ["./.chrona/chrona/testing.d.ts"],
      "chrona/preview": ["./.chrona/chrona/preview.d.ts"],
      "chrona/process": ["./.chrona/chrona/process.d.ts"],
      "chrona/transport": ["./.chrona/chrona/transport.d.ts"],
    });
  }
  if (options.hasWebUi) {
    Object.assign(paths, {
      "@chrona/web-ui": ["./.chrona/web-ui/web-ui.d.ts"],
      "@chrona/web-ui/build-page": ["./.chrona/web-ui/build-page.d.ts"],
    });
  }
  return `${JSON.stringify({
    compilerOptions: {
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
    },
    include: ["**/*.ts", "**/*.tsx", ".chrona/globals.d.ts"],
    exclude: ["node_modules", "dist", ".chrona/chrona", ".chrona/chrona-runtime", ".chrona/web-ui"],
  }, null, 2)}\n`;
}

/** Write non-submitted local SDK shims into an external authoring workspace so plain `bun` and `tsc` work out of the box. */
export async function writeWorkspaceShims(workspace: string, options: { call?: (target: string, args: Record<string, unknown>) => Promise<unknown>; writeProjectConfigs?: boolean } = {}) {
  const chronaRoot = join(workspace, ".chrona");
  await mkdir(chronaRoot, { recursive: true, mode: 0o700 });
  await writeFile(join(chronaRoot, "globals.d.ts"), WORKSPACE_GLOBALS_DTS, { mode: 0o600 });
  const sdkDir = resolveHostSdkDir();
  if (sdkDir) {
    const manifestPath = join(workspace, "module.json");
    let declaration: string | undefined;
    if (options.call && existsSync(manifestPath)) {
      const { uses = [], admin = false } = JSON.parse(await readFile(manifestPath, "utf8")) as { uses?: string[]; admin?: boolean };
      const response = await options.call("workspace-local.calls", { uses, admin }) as { declaration?: unknown } | null;
      if (typeof response?.declaration !== "string" || !response.declaration.trim()) throw new Error("Workspace call declarations are unavailable.");
      declaration = response.declaration;
    }
    const runtimeDir = join(chronaRoot, "chrona-runtime");
    const typesDir = join(chronaRoot, "chrona");
    await mkdir(typesDir, { recursive: true, mode: 0o700 });
    await cp(sdkDir, runtimeDir, {
      recursive: true,
      filter: (src: string) => !src.includes(`${sep}typecheck`) && !src.endsWith(".bun.test.ts") && !src.endsWith(".d.ts"),
    });
    await cp(sdkDir, typesDir, {
      recursive: true,
      filter: (src: string) => (declaration === undefined || src !== join(sdkDir, "calls.d.ts")) &&
        (src === sdkDir || src.endsWith(".d.ts") || src.endsWith("package.json")),
    });
    if (declaration !== undefined) await writeFile(join(typesDir, "calls.d.ts"), declaration, { mode: 0o600 });
  }
  const webSdk = await resolveWebSdk(options.call);
  if (webSdk) {
    const webUiDir = join(chronaRoot, "web-ui");
    await mkdir(webUiDir, { recursive: true, mode: 0o700 });
    await Promise.all([
      writeFile(join(webUiDir, "build-page.js"), webSdk.buildPageJs, { mode: 0o600 }),
      writeFile(join(webUiDir, "build-page.d.ts"), webSdk.buildPageDts, { mode: 0o600 }),
      writeFile(join(webUiDir, "web-ui.d.ts"), webSdk.webUiDts, { mode: 0o600 }),
      writeFile(join(webUiDir, "runtime-imports.json"), `${JSON.stringify(webSdk.runtimeImports, null, 2)}\n`, { mode: 0o600 }),
      writeFile(join(webUiDir, "package.json"), `${JSON.stringify({
        name: "@chrona/web-ui",
        private: true,
        type: "module",
        types: "./web-ui.d.ts",
        exports: {
          ".": { types: "./web-ui.d.ts" },
          "./build-page": { types: "./build-page.d.ts", default: "./build-page.js" },
        },
      }, null, 2)}\n`, { mode: 0o600 }),
    ]);
  }
  const processHelper = process.env.CHRONA_PROCESS_HELPER;
  await writeFile(join(chronaRoot, "preload.ts"), renderWorkspacePreload({ processHelper, hasWebUi: Boolean(webSdk) }), { mode: 0o600 });
  if (options.writeProjectConfigs !== false) {
    const bunfigPath = join(workspace, "bunfig.toml");
    if (!existsSync(bunfigPath)) {
      await writeFile(bunfigPath, 'preload = ["./.chrona/preload.ts"]\n', { mode: 0o600 });
    }
    const tsconfigPath = join(workspace, "tsconfig.json");
    if (!existsSync(tsconfigPath)) {
      await writeFile(tsconfigPath, renderWorkspaceTsconfig({ hasChrona: Boolean(sdkDir), hasWebUi: Boolean(webSdk) }), { mode: 0o600 });
    }
  }
  return { hasChrona: Boolean(sdkDir), hasWebUi: Boolean(webSdk), webSdk };
}

export async function writeConfigIfAbsent(filePath: string, content: string) {
  if (existsSync(filePath)) return;
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  await writeFile(filePath, content, { mode: 0o600 });
}

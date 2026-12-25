import { expect, test } from "bun:test";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compileModuleOutput, moduleManifestSchema } from "@chrona/contracts/steward";
import { buildModule, prepareModule } from "../Chrona/apps/cli/src/config";
import { buildDeclaration } from "../Chrona/packages/host/src/runtime/build-declaration";
import { createScriptSandbox } from "../Chrona/packages/host/src/runtime/script-sandbox";
import { normalizedToolInputSchema } from "../Chrona/packages/kernel/src/modules/module-tool-input";
import { validateToolArgs } from "../Chrona/packages/kernel/src/modules/module-tool-contract";
import { authorTool, type AuthorContext } from "./workflow";
import { explainValidation } from "./validate";
import { createSourceFiles } from "./files";
import { digest, materialSummary } from "./material";

const workspaceCalls = { declaration: "export interface ChronaCalls {}\n" };

function checkGuidance(steps: string[]) {
  expect(steps[0]).toContain("latest request and corrections");
  expect(steps[0]).toContain("explicit exclusions");
  expect(steps.join(" ")).toContain("defineHandlers<typeof config>");
  expect(steps.join(" ")).toContain("chrona/storage");
  expect(steps.join(" ")).toContain("data.migrate");
  expect(steps.join(" ")).toContain("ctx.params");
  const test = steps.findIndex(step => step.includes("bun test.ts"));
  const review = steps.findIndex(step => step.includes("returned values or saved state"));
  const submit = steps.findIndex(step => step.includes("Call author.submit"));
  expect(test).toBeGreaterThan(0);
  expect(review).toBeGreaterThan(test);
  expect(submit).toBeGreaterThan(review);
  return steps[submit]!;
}

async function templateDeclaration(files: Map<string, string>) {
  const source = files.get("module.config.ts")!;
  expect(source).toContain("export default defineModule(");
  expect(source).toContain("from 'zod'");
  expect(files.get("index.ts")).toContain("defineHandlers<typeof config>");
  expect(JSON.parse(files.get("package.json")!).devDependencies.zod).toBe("4.6.7");
  expect(Bun.JSONC.parse(files.get("bun.lock")!)).toMatchObject({ packages: { zod: ["zod@4.6.7", "", {}, expect.any(String)] } });
  const root = await mkdtemp("/tmp/chrona-template-");
  try {
    const project = join(root, "source"), cache = process.env.CHRONA_TEST_CACHE ?? join(root, "cache");
    for (const [path, content] of files) {
      await mkdir(join(project, path, ".."), { recursive: true });
      await writeFile(join(project, path), content);
    }
    await prepareModule(project, cache);
    return (await buildDeclaration(project, cache)).declaration;
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("[AUTHOR-023] [AUTHOR-001] [CONFIG-004] template returns a deterministic valid starter without touching files", async () => {
  const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, get files(): never { throw new Error("template must not access files"); }, async call() { throw new Error("template must not make routed calls"); } };
  const description = 'Track "expenses"\nby category';
  const output = await authorTool(context, "template", { name: "expenses", description }, { kind: "owner" }) as { kind: string; files: { path: string; content: string }[]; next: string[] };
  expect(output.kind).toBe("module-template");
  const files = new Map(output.files.map(file => [file.path, file.content]));
  expect([...files.keys()]).toEqual([".gitignore", "module.config.ts", "package.json", "bun.lock", "index.ts", "test.ts"]);
  const { manifest, build } = await templateDeclaration(files);
  expect(manifest).toMatchObject({ manifestVersion: 1, version: "0.1.0", name: "expenses", description, entry: "index.ts", uses: [], tests: ["test.ts"] });
  expect(manifest.tools).toMatchObject([{ name: "execute", visibility: ["owner"], idempotent: true,
    parameters: { properties: { input: { type: "string" } }, required: ["input"] },
    output: { properties: { json: { type: "string" } }, required: ["json"], additionalProperties: false } }]);
  expect(build.map(step => step.outputs)).toEqual([["index.ts"], ["test.ts"]]);
  const submit = checkGuidance(output.next);
  expect(output.next.join(' ')).toContain('Do not register a page');
  expect(submit).toContain("commit: <full lowercase commit ID>");
  expect(output.next.join(" ")).toContain('"<module>.<tool>", "<module>.*" or "*"');
  expect(output.next.join(" ")).toContain('agent: "never"');
  expect(output.next.join(" ")).toContain("Omit the declaration when there are no points.");
  await expect(authorTool(context, "template", { name: "read_later", description: "A reading list" }, { kind: "owner" }))
    .rejects.toThrow("Use a lowercase application name like read-later");
});

test("[AUTHOR-023] [AUTHOR-001] [CONFIG-004] [WEB-073] page template ships the actual locked source and an activatable Web manifest", async () => {
  const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, get files(): never { throw new Error("template must not access workspace files"); }, async call() { throw new Error("template must not make routed calls"); } };
  const request = { name: "expenses", description: "Track expenses", variant: "page" };
  const output = await authorTool(context, "template", request, { kind: "owner" }) as { files: { path: string; content: string }[]; next: string[] };
  expect(await authorTool(context, "template", request, { kind: "owner" })).toEqual(output);
  const files = new Map(output.files.map(file => [file.path, file.content]));
  expect([...files.keys()].filter(path => path.endsWith(".config.ts"))).toEqual(["module.config.ts"]);
  const { manifest, build } = await templateDeclaration(files);
  expect(manifest).toMatchObject({ name: "expenses", register: true, registrationKeys: { "web.page-set": ["main"] }, uses: ["web.page-set"],
    storage: { checklist: { kind: "kv" } }, data: { schema: 1 } });
  expect(manifest.tools).toMatchObject([
    { name: "list", readOnly: true, parameters: { properties: {} } },
    { name: "add", parameters: { required: ["id", "title"] } },
    { name: "rename", parameters: { required: ["id", "title"] } },
    { name: "remove", parameters: { required: ["id"] } },
  ]);
  expect(build.find(step => step.type === "page")).toMatchObject({ entry: "src/App.tsx", outputs: ["dist/page.js"] });
  expect(files.get("src/App.tsx")).toContain("@chrona/web-ui");
  expect(files.get("index.ts")).toContain("chrona/storage");
  expect(files.get("AGENTS.md")).toContain("chrona/storage");
  expect(files.get("src/pages.ts")).toContain("provideSidebar = false");
  expect(files.get("src/Workspace.tsx")).toContain("SplitWorkspace");
  expect(files.get("bun.lock")).toContain("@types/react");
  expect(files.has("vite.config.ts")).toBe(false);
  expect(files.has("PLAN.md")).toBe(false);
  expect(files.has("observation-declarations.json")).toBe(false);
  expect(checkGuidance(output.next)).toContain("commit:");
  expect(output.next.join(' ')).toContain('both Chat and Web');
  expect(output.next.join(' ')).toContain('chrona package build');
  expect(output.next.join(' ')).toContain('Optional local debugging');
  expect(files.get("AGENTS.md")).toContain("截图可用于本地布局调试");
  await expect(authorTool(context, "template", { ...request, variant: "invalid" }, { kind: "owner" })).rejects.toThrow("Expected template variant");
});

test("[AUTHOR-023] page template writes the same bytes to a new workspace and returns paths only", async () => {
  const root = await mkdtemp("/tmp/chrona-author-template-");
  try {
    const content = join(root, "private"), to = join(root, "application");
    await mkdir(content);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target, args) {
      if (target === "workspace-local.calls") {
        expect(args).toEqual({ uses: ["web.page-set"], admin: false });
        return workspaceCalls;
      }
      if (target === "web.catalog") {
        expect(args).toEqual({ sdk: true });
        const sdk = join(import.meta.dir, "../chrona-module-web/sdk");
        return { sdk: { buildPageJs: await readFile(join(sdk, "build-page.js"), "utf8"), webUiDts: await readFile(join(sdk, "web-ui.d.ts"), "utf8") } };
      }
      throw new Error(`unexpected call: ${target}`);
    } };
    const input = { name: "expenses", description: "Track expenses", variant: "page" };
    const inline = await authorTool(context, "template", input, { kind: "owner" }) as { files: { path: string; content: string }[] };
    const saved = await authorTool(context, "template", { ...input, to }, { kind: "owner" });
    expect(saved).toMatchObject({ path: to, files: inline.files.map(({ path }) => ({ path })) });
    checkGuidance(saved.next);
    expect(saved.files.every(file => Object.keys(file).length === 1 && "path" in file)).toBe(true);
    for (const file of inline.files) expect(await readFile(join(to, file.path), "utf8")).toEqual(file.content);
    expect(await readFile(join(to, "bunfig.toml"), "utf8")).toContain(".chrona/preload.ts");
    const config = JSON.parse(await readFile(join(to, "tsconfig.json"), "utf8"));
    expect(config.compilerOptions.paths["@chrona/web-ui"]).toBeDefined();
    expect(config.compilerOptions.paths["chrona/storage"]).toEqual(["./.chrona/chrona/storage.d.ts"]);
    const release = join(root, "release"), cache = join(root, "cache");
    await prepareModule(to, cache);
    await buildModule(to, release, { cache, webSdk: join(to, ".chrona/web-ui/build-page.js") });
    const pageTest = Bun.spawnSync([process.execPath, "--no-install", "test.ts"], { cwd: release });
    expect(pageTest.exitCode, pageTest.stderr.toString()).toBe(0);
    const data = join(root, "test-data");
    await mkdir(data);
    const check = Bun.spawnSync([process.execPath, "--no-install", "-e", `
      import { startModule } from 'chrona/testing';
      import assert from 'node:assert/strict';
      const item = { id: crypto.randomUUID(), title: 'saved' };
      for (const id of ['add', 'list']) {
        const app = await startModule('index.ts');
        try {
          const now = new Date().toISOString();
          const result = await app.send({ trigger: { kind: 'tool', id, args: id === 'add' ? item : {}, firedAt: now, caller: { kind: 'owner', via: null } }, now, params: {} });
          assert.deepEqual(result.result?.result, { items: [item] });
        } finally { await app.stop(); }
      }
    `], { cwd: to, env: { PATH: process.env.PATH, CHRONA_MODULE: release, CHRONA_DATA: data } });
    expect(check.stderr.toString()).toBe("");
    expect(check.exitCode).toBe(0);
    expect(await readFile(join(to, ".chrona/web-ui/build-page.js"), "utf8")).toContain("buildChronaPage");
    expect(await readFile(join(to, ".chrona/chrona/calls.d.ts"), "utf8")).toBe(workspaceCalls.declaration);
    await expect(authorTool(context, "template", { ...input, to }, { kind: "owner" })).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

test("validation guidance translates common material errors into the next edit", () => {
  expect(explainValidation("module.json", "Missing module.json.")).toContain("generated module.json");
  expect(explainValidation("tests", "tests failed")).toContain("Read tests.output");
  expect(explainValidation("typecheck", "TypeScript errors (1): index.ts:1:1 TS2558: Expected 0 type arguments, but got 2.")).toContain("workspace SDK declarations");
});

test("[AUTHOR-014] direct submit validates before publication and retries with the same directory and key", async () => {
  const root = await mkdtemp("/tmp/chrona-author-submit-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    const calls: { target: string; args: unknown; key?: string }[] = [];
    const receipt = { receiptId: "fixed-receipt", state: "submitted" };
    let lookup: (() => unknown) | undefined;
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target, args, options) {
      if (target === "modules.compatibility") return { blockers: [], warnings: [] };
      if (target === "workspace-local.calls") return workspaceCalls;
      if (target === "web.catalog") return { runtime: "react" };
      calls.push({ target, args, key: options?.key });
      if (target === "modules.list") return { items: [] };
      if (target === "modules.submit") return receipt;
      if (target === "modules.receipt" && lookup) return lookup();
      throw new Error(`Unexpected call: ${target}`);
    } };
    const owner = { kind: "owner" };
    await authorTool(context, "template", { name: "expenses", description: "Track expenses", to: join(root, "source") }, owner);
    const cache = join(root, "cache");
    await prepareModule(join(root, "source"), cache);
    await buildModule(join(root, "source"), workspace, { cache });
    const item = { name: "expenses", dir: "sources/expenses", intent: { changes: ["Create expenses"], preserves: [] } };
    const input = { item, material: { from: workspace,
      source: ["module.json", "index.ts", "test.ts"], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    const run = (selection: Record<string, unknown> = input) => authorTool(context, "submit", selection, owner);
    await expect(authorTool(context, "submit", {}, owner)).rejects.toThrow("Unexpected or missing fields");
    await expect(authorTool(context, "submit", { target: { name: item.name }, item, requestKey: "mixed", input }, owner))
      .rejects.toThrow("Unexpected or missing fields");
    for (const [selection, error] of [
      [{ ...input, item: { ...item, dir: item.name } }, "Expected sources/<workspace>."],
      [{ ...input, material: { ...input.material, from: item.dir } }, "Expected an explicit normalized absolute workspace directory"],
      [{ ...input, item: { ...item, dir: workspace } }, "Expected a safe relative source path"],
      ...[-1, 1.5, 61, "5"].map(wait => [{ ...input, wait }, "Expected a bounded nonnegative integer."] as const),
    ] as const) {
      await expect(run(selection)).rejects.toThrow(error);
    }
    expect(await readdir(content)).toEqual([]);

    const manifestPath = join(workspace, "module.json"), entry = join(workspace, "index.ts");
    await chmod(manifestPath, 0o600);
    await chmod(entry, 0o600);
    const manifest = await readFile(manifestPath, "utf8"), originalEntry = await readFile(entry, "utf8");
    const invalid = JSON.parse(manifest);
    invalid.tools[0].parameters.additionalProperties = false;
    await writeFile(manifestPath, JSON.stringify(invalid));
    expect(await run()).toMatchObject({ status: "validation_failed", path: item.dir,
      checks: [{ name: "module.json", ok: false, guidance: expect.stringContaining("Remove additionalProperties from the tool's parameters object") }],
      diagnostics: { total: 0, shown: 0, omitted: 0, nextOffset: null, items: [] } });
    await writeFile(manifestPath, manifest);
    await writeFile(entry, 'const count: number = "bad";');
    const rejected = await run({ ...input, wait: 60 });
    expect(rejected).toMatchObject({ status: "validation_failed", path: item.dir, checks: [{ name: "typecheck", ok: false }],
      diagnostics: { total: 1, shown: 1, omitted: 0, offset: 0, nextOffset: null,
        items: [{ file: "index.ts", line: 1, column: 7, code: 2322, message: "Type 'string' is not assignable to type 'number'." }] } });
    expect(rejected).not.toHaveProperty("receiptId");
    await writeFile(entry, originalEntry);
    await expect(run({ ...input, item: { ...item, materialDigest: "0".repeat(64) } }))
      .rejects.toMatchObject({ code: "invalid" });
    expect(calls.every(call => call.target === "modules.list")).toBe(true);
    expect(await readdir(content)).toEqual([]);

    expect(await run()).toEqual(receipt);
    const snapshot = await context.files.snapshot(item.dir);
    expect(snapshot.map(file => file.path)).toEqual(["chrona-material.json", "index.ts", "module.json", "test.ts"]);
    const { materialDigest } = materialSummary(snapshot);
    const target = { name: item.name, moduleId: null, expectedActiveHash: null };
    const fixed = { target, item: { ...item, materialDigest } };
    const expectedCall = { target: "modules.submit", args: fixed, key: digest(JSON.stringify([target, materialDigest])) };
    expect(await run()).toEqual(receipt);
    expect(calls.at(-1)).toEqual(expectedCall);
    expect(await run()).toEqual(receipt);
    expect(calls.at(-1)).toEqual(expectedCall);
    await mkdir(join(workspace, 'src'));
    await writeFile(join(workspace, 'src/extra.ts'), 'export const version = 2;');
    const changed = { ...input, material: { ...input.material, source: [...input.material.source, 'src/extra.ts'] } };
    await expect(run(changed)).rejects.toMatchObject({ code: 'conflict' });
    const upgrade = { ...changed, item: { ...item, dir: 'sources/expenses-v2' } };
    expect(await run(upgrade)).toEqual(receipt);
    expect(await run(upgrade)).toEqual(receipt);
    expect(await context.files.snapshot(item.dir)).toEqual(snapshot);
    const withKey = { ...input, requestKey: "explicit-key" };
    expect(await run(withKey)).toEqual(receipt);
    expect(calls.at(-1)).toEqual({ ...expectedCall, key: withKey.requestKey });
    expect(await run({ ...input, wait: 0 })).toEqual(receipt);
    expect(calls.at(-1)).toEqual(expectedCall);
    const approved = { ...receipt, state: "approved", member: { selected: true } };
    let reads = 0;
    lookup = () => ++reads === 1 ? receipt : approved;
    expect(await run({ ...input, wait: 3 })).toEqual(approved);
    const receiptCall = { target: "modules.receipt", args: { receiptId: receipt.receiptId }, key: undefined };
    expect(calls.slice(-3)).toEqual([expectedCall, receiptCall, receiptCall]);
    for (const state of ["pending_approval", "rejected"]) {
      const next = { ...receipt, state };
      lookup = () => next;
      expect(await run({ ...input, wait: 3 })).toEqual(next);
      expect(calls.slice(-2)).toEqual([expectedCall, receiptCall]);
    }
    lookup = () => new Promise(() => {});
    expect(await run({ ...input, wait: 1 })).toEqual(receipt);
    expect(calls.slice(-2)).toEqual([expectedCall, receiptCall]);
    const nearDeadline = new Date(Date.now() + 400).toISOString();
    expect(await authorTool(context, "submit", { ...input, wait: 60 }, owner, nearDeadline)).toEqual(receipt);
    expect(calls.at(-1)).toEqual(expectedCall);
    await expect(run({ ...withKey, admissionId: "admitted" })).rejects.toMatchObject({ code: "invalid" });
    expect(await authorTool(context, "submit-admitted", { ...withKey, admissionId: "admitted" }, owner)).toEqual(receipt);
    expect(calls.at(-1)).toEqual({ target: "modules.submit", args: { admissionId: "admitted", item: fixed.item }, key: withKey.requestKey });
    await writeFile(entry, `${originalEntry}\n// different source bytes`);
    await expect(run()).rejects.toMatchObject({ code: "conflict" });
    expect(await readFile(join(content, item.dir, "index.ts"), "utf8")).toBe(originalEntry);
    expect((await readdir(join(content, "sources"))).sort()).toEqual(["expenses", "expenses-v2"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-014] direct submit installs locked JSX types before checking a page snapshot", async () => {
  const root = await mkdtemp("/tmp/chrona-author-page-submit-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    await mkdir(join(workspace, "src"), { recursive: true });
    await mkdir(join(workspace, "dist"));
    await mkdir(join(workspace, "deps/react"), { recursive: true });
    await Promise.all([
      writeFile(join(workspace, "module.json"), JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "reading", entry: "index.ts", keepAlive: true, tests: ["test.ts"] })),
      writeFile(join(workspace, "index.ts"), "export {};"),
      writeFile(join(workspace, "test.ts"), 'throw new Error("Submit must not run application tests");'),
      writeFile(join(workspace, "src/App.tsx"), "export default function App() { return <p>Reading list</p>; }"),
      writeFile(join(workspace, "dist/page.js"), "export default function App() { return null; }"),
      writeFile(join(workspace, "package.json"), '{"name":"reading","devDependencies":{"react":"file:./deps/react"}}'),
      writeFile(join(workspace, "deps/react/package.json"), '{"name":"react","version":"1.0.0"}'),
      writeFile(join(workspace, "deps/react/jsx-runtime.d.ts"), "export namespace JSX { interface IntrinsicElements { p: { children: string } } }"),
    ]);
    const locked = Bun.spawnSync([process.execPath, "install", "--lockfile-only", "--ignore-scripts"], { cwd: workspace });
    expect(locked.exitCode).toBe(0);
    const receipt = { receiptId: "page-receipt", state: "submitted" };
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target) {
      if (target === "modules.compatibility") return { blockers: [], warnings: [] };
      if (target === "workspace-local.calls") return workspaceCalls;
      if (target === "web.catalog") return { runtime: "react" };
      if (target === "modules.list") return { items: [] };
      if (target === "modules.submit") return receipt;
      throw new Error(`Unexpected call: ${target}`);
    } };
    const input = { item: { name: "reading", dir: "sources/reading", intent: { changes: ["Add reading page"], preserves: [] } },
      material: { from: workspace, source: ["module.json", "index.ts", "test.ts", "src/App.tsx", "package.json", "bun.lock", "deps/react/package.json", "deps/react/jsx-runtime.d.ts"],
        artifacts: [{ path: "dist/page.js" }], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    expect(await authorTool(context, "submit", input, { kind: "owner" })).toEqual(receipt);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-014] submit-admitted rejects unsupported nested parameter keywords before staging", async () => {
  const root = await mkdtemp("/tmp/chrona-author-parameter-submit-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    const receipt = { receiptId: "parameter-receipt", state: "submitted" };
    const files = createSourceFiles(content);
    const dir = "sources/folders";
    let submissions = 0;
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call(target) {
      if (target === "modules.compatibility") return { blockers: [], warnings: [] };
      if (target === "workspace-local.calls") return workspaceCalls;
      if (target === "web.catalog") return { runtime: "react" };
      if (target !== "modules.submit") throw new Error(`Unexpected call: ${target}`);
      submissions++;
      const storedManifest = (await files.snapshot(dir)).find(file => file.path === "module.json")!;
      moduleManifestSchema.parse(JSON.parse(storedManifest.bytes.toString("utf8")));
      return receipt;
    } };
    const owner = { kind: "owner" };
    await authorTool(context, "template", { name: "folders", description: "Rank folders", to: join(root, "source") }, owner);
    const cache = join(root, "cache");
    await prepareModule(join(root, "source"), cache);
    await buildModule(join(root, "source"), workspace, { cache });
    const manifestPath = join(workspace, "module.json");
    await chmod(manifestPath, 0o600);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const input = { admissionId: "fixed-admission", requestKey: "rank-folders", item: { name: "folders", dir, intent: { changes: ["Rank folders"], preserves: [] } },
      material: { from: workspace, source: ["module.json", "index.ts", "test.ts"], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    for (const [key, parameter] of Object.entries({
      minLength: { type: "string", minLength: 1, maxLength: 80 },
      maxLength: { type: "string", maxLength: 80 },
      pattern: { type: "string", pattern: "[A-Z]+" },
      default: { type: "integer", minimum: 1, default: 10 },
    })) {
      manifest.tools[0].parameters.properties.options = { type: "object", properties: { value: parameter } };
      expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
      await writeFile(manifestPath, JSON.stringify(manifest));
      expect(await authorTool(context, "submit-admitted", input, owner)).toMatchObject({ status: "validation_failed",
        checks: [{ name: "module.json", ok: false, detail: expect.stringContaining(`options.value uses unsupported keyword "${key}"`) }] });
      expect(submissions).toBe(0);
      expect(await readdir(content)).toEqual([]);
    }
    manifest.tools[0].parameters.properties.options = { type: "object", properties: {
      label: { type: "string", enum: ["all"] }, limit: { type: "integer", minimum: 1, maximum: 20 },
    }, additionalProperties: false };
    await writeFile(manifestPath, JSON.stringify(manifest));
    expect(await authorTool(context, "submit-admitted", input, owner)).toEqual(receipt);
    expect(submissions).toBe(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-014] submit-admitted rejects invalid output schemas before publication and accepts corrections at the same directory and key", async () => {
  const root = await mkdtemp("/tmp/chrona-author-output-submit-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    await mkdir(workspace);
    await writeFile(join(workspace, "index.ts"), "export {};");
    const dir = "sources/project-glossary", requestKey = "project-glossary-initial";
    const target = { name: "project-glossary", moduleId: null, expectedActiveHash: null };
    const receipt = { receiptId: "glossary-receipt", state: "submitted" };
    const calls: { tool: string; key?: string }[] = [];
    const files = createSourceFiles(content);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call(tool, _args, options) {
      if (tool === "modules.compatibility") return { blockers: [], warnings: [] };
      if (tool === "workspace-local.calls") return workspaceCalls;
      if (tool === "web.catalog") return { runtime: "react" };
      calls.push({ tool, key: options?.key });
      if (tool !== "modules.submit") throw new Error(`Unexpected call: ${tool}`);
      const manifest = (await files.snapshot(dir)).find(file => file.path === "module.json")!;
      moduleManifestSchema.parse(JSON.parse(manifest.bytes.toString("utf8")));
      return receipt;
    } };
    const input = { admissionId: "fixed-admission", requestKey, item: { name: target.name, dir, intent: { changes: ["Search glossary"] } },
      material: { from: workspace, source: ["module.json", "index.ts"], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    const submit = () => authorTool(context, "submit-admitted", input, { kind: "owner" });
    const manifestWithOutput = (output: unknown) => ({ manifestVersion: 1, version: "0.1.0", name: target.name, entry: "index.ts", tools: [{
      name: "search", description: "Search glossary", parameters: { type: "object" }, output,
    }] });
    const entry = (term: object) => ({ type: "object", properties: { term }, required: ["term"], additionalProperties: false });
    const results = (term: object) => ({ type: "object", properties: { entries: { type: "array", items: entry(term) } }, required: ["entries"], additionalProperties: false });
    const manifestPath = join(workspace, "module.json");
    for (const [output, issue] of [
      [results({ type: "string", minLength: 1, maxLength: 80 }), /output\.properties\.entries\.items\.properties\.term uses unsupported keyword.*minLength/],
      [results({ type: "string", maxLength: 80 }), /output\.properties\.entries\.items\.properties\.term uses unsupported keyword.*maxLength/],
      [{ type: "object", required: ["entries"] }, /output\.required must list only keys declared in properties/],
      [{ type: "object", additionalProperties: { anyOf: [{ $ref: "#/$defs/term" }] } }, /output\.additionalProperties\.anyOf\[0\] uses unsupported keyword/],
      [{ description: "x".repeat(8000) }, /output schema exceeds 8000 characters/],
    ] as const) {
      const manifest = manifestWithOutput(output);
      expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
      await writeFile(manifestPath, JSON.stringify(manifest));
      expect(await submit()).toMatchObject({ status: "validation_failed",
        checks: [{ name: "module.json", ok: false, detail: expect.stringMatching(issue) }] });
      expect(calls).toEqual([]);
      expect(await readdir(content)).toEqual([]);
    }
    const corrected = JSON.stringify(manifestWithOutput(results({ type: "string" })));
    await writeFile(manifestPath, corrected);
    expect(await submit()).toEqual(receipt);
    expect(await readFile(join(content, dir, "module.json"), "utf8")).toBe(corrected);
    expect(calls).toEqual([{ tool: "modules.submit", key: requestKey }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-014] direct submit pins new, active and registered targets", async () => {
  const root = await mkdtemp("/tmp/chrona-author-fixed-");
  try {
    const workspace = join(root, "build"), content = join(root, "content");
    await mkdir(workspace);
    await mkdir(content);
    const files = createSourceFiles(content);
    await writeFile(join(workspace, "module.json"), JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "mail", entry: "index.ts", tools: [], effects: [], keepAlive: true }));
    await writeFile(join(workspace, "index.ts"), "export {};");
    const item = { name: "mail", dir: "sources/mail", intent: { changes: ["Connect mail"], preserves: [] } };
    const material = { from: workspace, source: ["module.json", "index.ts"], build: { commands: [], toolchain: "bun", target: "fixture" } };
    for (const activeHash of [undefined, null, "a".repeat(64)]) {
      const calls: { target: string; args: unknown; options: unknown }[] = [];
      const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call(target, args, options) {
        if (target === "modules.compatibility") return { blockers: [], warnings: [] };
        if (target === "workspace-local.calls") return workspaceCalls;
        if (target === "web.catalog") return { runtime: "react" };
        calls.push({ target, args, options });
        return target === "modules.list" ? { items: activeHash === undefined ? [] : [{ name: "mail", id: "mail-id", activeHash }] } : { receiptId: "receipt" };
      } };
      expect(await authorTool(context, "submit", { item, material }, { kind: "owner" })).toEqual({ receiptId: "receipt" });
      const target = { name: "mail", moduleId: activeHash === undefined ? null : "mail-id", expectedActiveHash: activeHash ?? null };
      const { materialDigest } = materialSummary(await files.snapshot(item.dir));
      expect(calls).toEqual([{ target: "modules.list", args: { name: "mail", limit: 1 }, options: undefined },
        { target: "modules.submit", args: { target, item: { ...item, materialDigest } }, options: { key: digest(JSON.stringify([target, materialDigest])) } }]);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("ordinary author material workflow passes the offline SDK author harness", async () => {
  const dataDir = await mkdtemp("/tmp/chrona-author-harness-");
  try {
    const code = join(dataDir, "platform", "store", "author");
    await mkdir(code, { recursive: true });
    await cp(join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dirname, "../release"), "author"), code, { recursive: true });
    const manifest = moduleManifestSchema.parse(JSON.parse(await readFile(join(code, "module.json"), "utf8")));
    expect(manifest.tools.every(tool => tool.output)).toBe(true);
    const checkout = manifest.tools.find(tool => tool.name === "checkout")!;
    const checkoutArgs = { moduleId: "fixture-id", hash: "a".repeat(64), to: "sources/mail-review" };
    expect(validateToolArgs(checkout, checkoutArgs)).toEqual(checkoutArgs);
    expect(() => validateToolArgs(checkout, { moduleId: checkoutArgs.moduleId, hash: checkoutArgs.hash })).toThrow("to");
    expect(normalizedToolInputSchema(checkout)).toMatchObject({ required: ["moduleId", "hash", "to"], properties: {
      to: { type: "string", description: expect.stringContaining("sources/mail-review") },
      workspace: { type: "string", description: expect.stringContaining("Optional new absolute host workspace") },
    } });
    expect([...manifest.uses].sort()).toEqual(["modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
    for (const tool of manifest.tools) expect(tool.visibility).toEqual(["write", "read", "list", "submit-admitted"].includes(tool.name) ? ["modules", "owner"] : ['observation-points', 'build'].includes(tool.name) ? ['modules'] : ['owner']);
    const sandbox = createScriptSandbox({ dataDir, executionMode: "trusted-local" });
    const contentDir = join(dataDir, "content"), moduleData = join(dataDir, "module-data");
    await mkdir(contentDir); await mkdir(moduleData);
    // Same offline SDK author process as runTests, without importing the changing kernel graph.
    expect(manifest.tests).toEqual(["test.ts"]);
    const report = await sandbox.runModule({ codeDir: code, dataDir: moduleData, contentDir, resources: manifest.storage, entry: "test.ts", input: { now: "2026-11-08T00:00:00Z", params: {} }, network: false, timeoutMs: 60_000, maxOutputBytes: 64 * 1024 });
    expect(report.status, JSON.stringify(report)).toBe("succeeded");
    expect(report.exitCode, JSON.stringify(report)).toBe(0);
    const examples = JSON.parse(await readFile(join(moduleData, "output-examples.json"), "utf8")) as { tool: string; output: unknown }[];
    expect(new Set(examples.map(example => example.tool)).size).toBe(manifest.tools.length);
    for (const example of examples) {
      const declaration = manifest.tools.find(tool => tool.name === example.tool)!;
      expect(compileModuleOutput(declaration.output!).safeParse(example.output).success, example.tool).toBe(true);
    }
  } finally { await rm(dataDir, { recursive: true, force: true }); }
}, 120_000);

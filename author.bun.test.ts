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
  expect(test).toBeGreaterThan(0);
  expect(review).toBeGreaterThan(test);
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
  checkGuidance(output.next);
  expect(output.next.join(' ')).toContain('Do not register a page');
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
  checkGuidance(output.next);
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

test("[AUTHOR-016] validate installs locked JSX types before checking a page snapshot", async () => {
  const root = await mkdtemp("/tmp/chrona-author-page-validate-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    await mkdir(join(workspace, "src"), { recursive: true });
    await mkdir(join(workspace, "dist"));
    await mkdir(join(workspace, "deps/react"), { recursive: true });
    await Promise.all([
      writeFile(join(workspace, "module.json"), JSON.stringify({ manifestVersion: 1, version: "0.1.0", name: "reading", entry: "index.ts", keepAlive: true, tests: ["test.ts"] })),
      writeFile(join(workspace, "index.ts"), "export {};"),
      writeFile(join(workspace, "test.ts"), 'throw new Error("Selected material validation must not run application tests");'),
      writeFile(join(workspace, "src/App.tsx"), "export default function App() { return <p>Reading list</p>; }"),
      writeFile(join(workspace, "dist/page.js"), "export default function App() { return null; }"),
      writeFile(join(workspace, "package.json"), '{"name":"reading","devDependencies":{"react":"file:./deps/react"}}'),
      writeFile(join(workspace, "deps/react/package.json"), '{"name":"react","version":"1.0.0"}'),
      writeFile(join(workspace, "deps/react/jsx-runtime.d.ts"), "export namespace JSX { interface IntrinsicElements { p: { children: string } } }"),
    ]);
    const locked = Bun.spawnSync([process.execPath, "install", "--lockfile-only", "--ignore-scripts"], { cwd: workspace });
    expect(locked.exitCode).toBe(0);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target) {
      if (target === "modules.compatibility") return { blockers: [], warnings: [] };
      if (target === "workspace-local.calls") return workspaceCalls;
      if (target === "web.catalog") return { runtime: "react" };
      throw new Error(`Unexpected call: ${target}`);
    } };
    const input = { name: "reading", path: "sources/reading",
      material: { from: workspace, source: ["module.json", "index.ts", "test.ts", "src/App.tsx", "package.json", "bun.lock", "deps/react/package.json", "deps/react/jsx-runtime.d.ts"],
        artifacts: [{ path: "dist/page.js" }], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    expect(await authorTool(context, "validate", input, { kind: "owner" })).toMatchObject({ ok: true, tests: { ran: false } });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-016] validate rejects unsupported nested parameter keywords", async () => {
  const root = await mkdtemp("/tmp/chrona-author-parameter-validate-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target) {
      if (target === "modules.compatibility") return { blockers: [], warnings: [] };
      if (target === "workspace-local.calls") return workspaceCalls;
      if (target === "web.catalog") return { runtime: "react" };
      throw new Error(`Unexpected call: ${target}`);
    } };
    const owner = { kind: "owner" };
    await authorTool(context, "template", { name: "folders", description: "Rank folders", to: join(root, "source") }, owner);
    const cache = join(root, "cache");
    await prepareModule(join(root, "source"), cache);
    await buildModule(join(root, "source"), workspace, { cache });
    const manifestPath = join(workspace, "module.json");
    await chmod(manifestPath, 0o600);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const input = { name: "folders", path: "sources/folders",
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
      expect(await authorTool(context, "validate", input, owner)).toMatchObject({ ok: false,
        checks: expect.arrayContaining([expect.objectContaining({ name: "module.json", ok: false, detail: expect.stringContaining(`options.value uses unsupported keyword "${key}"`) })]) });
      expect(await readdir(content)).toEqual([]);
    }
    manifest.tools[0].parameters.properties.options = { type: "object", properties: {
      label: { type: "string", enum: ["all"] }, limit: { type: "integer", minimum: 1, maximum: 20 },
    }, additionalProperties: false };
    await writeFile(manifestPath, JSON.stringify(manifest));
    expect(await authorTool(context, "validate", input, owner)).toMatchObject({ ok: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-016] validate rejects invalid output schemas and accepts corrections", async () => {
  const root = await mkdtemp("/tmp/chrona-author-output-validate-");
  try {
    const content = join(root, "private"), workspace = join(root, "application");
    await mkdir(content);
    await mkdir(workspace);
    await writeFile(join(workspace, "index.ts"), "export {};");
    const files = createSourceFiles(content);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files, async call(tool) {
      if (tool === "modules.compatibility") return { blockers: [], warnings: [] };
      if (tool === "workspace-local.calls") return workspaceCalls;
      if (tool === "web.catalog") return { runtime: "react" };
      throw new Error(`Unexpected call: ${tool}`);
    } };
    const input = { name: "project-glossary", path: "sources/project-glossary",
      material: { from: workspace, source: ["module.json", "index.ts"], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    const validate = () => authorTool(context, "validate", input, { kind: "owner" });
    const manifestWithOutput = (output: unknown) => ({ manifestVersion: 1, version: "0.1.0", name: input.name, entry: "index.ts", tools: [{
      name: "search", description: "Search glossary", parameters: { type: "object" }, output,
    }] });
    const entry = (term: object) => ({ type: "object", properties: { term }, required: ["term"], additionalProperties: false });
    const results = (term: object) => ({ type: "object", properties: { entries: { type: "array", items: entry(term) } }, required: ["entries"], additionalProperties: false });
    const manifestPath = join(workspace, "module.json");
    for (const [output, issue] of [
      [results({ type: "string", minLength: -1 }), /output\.properties\.entries\.items\.properties\.term\.minLength must be a nonnegative integer/],
      [results({ type: "string", maxLength: 1.5 }), /output\.properties\.entries\.items\.properties\.term\.maxLength must be a nonnegative integer/],
      [results({ type: "string", pattern: "[" }), /output\.properties\.entries\.items\.properties\.term\.pattern must be a valid regular expression/],
      [{ type: "object", required: ["entries"] }, /output\.required must list only keys declared in properties/],
      [{ type: "object", additionalProperties: { anyOf: [{ $ref: "#/$defs/term" }] } }, /output\.additionalProperties\.anyOf\[0\] uses unsupported keyword/],
      [{ description: "x".repeat(8000) }, /output schema exceeds 8000 characters/],
    ] as const) {
      const manifest = manifestWithOutput(output);
      expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
      await writeFile(manifestPath, JSON.stringify(manifest));
      expect(await validate()).toMatchObject({ ok: false,
        checks: expect.arrayContaining([expect.objectContaining({ name: "module.json", ok: false, detail: expect.stringMatching(issue) })]) });
      expect(await readdir(content)).toEqual([]);
    }
    const output = results({ type: "string", minLength: 1, maxLength: 80, pattern: "^[a-z]*$" });
    const corrected = JSON.stringify(moduleManifestSchema.parse(manifestWithOutput(output)));
    const compiled = compileModuleOutput(output);
    for (const term of ["", "a".repeat(81), "A"]) expect(compiled.safeParse({ entries: [{ term }] }).success).toBe(false);
    expect(compiled.safeParse({ entries: [{ term: "a".repeat(80) }] }).success).toBe(true);
    await writeFile(manifestPath, corrected);
    expect(await validate()).toMatchObject({ ok: true });
    expect(await readdir(content)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-025] deliver accepts a tested official tool build and retains its skill", async () => {
  const root = await mkdtemp("/tmp/chrona-delivery-");
  try {
    const project = join(root, "project"), release = join(root, "release"), cache = join(root, "cache");
    await mkdir(join(root, "private"));
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(join(root, "private")),
      async call(target) {
        if (target === "modules.compatibility") return { blockers: [], warnings: [] };
        if (target === "workspace-local.calls") return workspaceCalls;
        if (target === "web.catalog") return { runtime: "react" };
        throw Error(target);
      } };
    const owner = { kind: "owner" }, name = "review-app";
    await authorTool(context, "template", { name, description: "Review fixture", variant: "tool", to: project }, owner);
    const config = join(project, "module.config.ts");
    await writeFile(config, (await readFile(config, "utf8")).replace("defineModule({", 'defineModule({ skills: [{ name: "review-guide", description: "Review", entry: "SKILL.md" }],'));
    await writeFile(join(project, "SKILL.md"), "Review guide");
    await prepareModule(project, cache);
    await buildModule(project, release, { cache });
    const { source, artifacts, build } = await Bun.file(join(release, "chrona-material.json")).json();
    const material = { from: release, source, artifacts: artifacts.map(({ path }: { path: string }) => ({ path })), build };
    const report = await authorTool(context, "validate", { name, path: "sources/review-app", material }, owner) as { ok: boolean; materialDigest: string };
    expect(report, JSON.stringify(report).slice(0, 1400)).toMatchObject({ ok: true });
    const result = await authorTool(context, "deliver", { name, material, project: { from: project, files: ["module.config.ts", "SKILL.md"] }, materialDigest: report.materialDigest, to: "packages/review-app" }, owner);
    expect(result).toMatchObject({ tested: true, materialDigest: report.materialDigest });
    const restored = join(root, "restored");
    await context.files.export("packages/review-app/source", restored, false, report.materialDigest, "packages/review-app");
    expect(await readFile(join(restored, "module.config.ts"), "utf8")).toBe(await readFile(config, "utf8"));
    await writeFile(join(root, "private/packages/review-app/project/SKILL.md"), "changed");
    await expect(context.files.export("packages/review-app/source", restored + "2", false, report.materialDigest, "packages/review-app")).rejects.toThrow("Stored project changed");
    expect(await readFile(join(root, "private/packages/review-app/source/SKILL.md"), "utf8")).toBe("Review guide");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 60000);

test("[AUTHOR-011] [AUTHOR-025] ordinary author material workflow passes the offline SDK author harness", async () => {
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
    expect([...manifest.uses].sort()).toEqual(["agent.skill-set", "modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
    for (const tool of manifest.tools) expect(tool.visibility).toEqual(["write", "read", "list"].includes(tool.name) ? ["modules", "owner"] : ['observation-points', 'build'].includes(tool.name) ? ['modules'] : ['owner']);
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

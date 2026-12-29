import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compileModuleOutput, loadModuleProtobuf, moduleManifestSchema } from "@chrona/contracts/steward";
import { buildModule, prepareModule } from "../Chrona/apps/cli/src/config";
import { buildDeclaration } from "../Chrona/packages/host/src/runtime/build-declaration";
import { createScriptSandbox } from "../Chrona/packages/host/src/runtime/script-sandbox";
import { normalizedToolInputSchema } from "../Chrona/packages/kernel/src/modules/module-tool-input";
import { validateToolArgs } from "../Chrona/packages/kernel/src/modules/module-tool-contract";
import { authorTool, type AuthorContext } from "./workflow";
import { checkMaterial, explainValidation } from "./validate";
import { previewMaterials } from "./templates/page/preview-tools";
import { toolAssets } from "./tool-assets";
import { createSourceFiles } from "./files";

const workspaceCalls = { declaration: "export interface ChronaCalls {}\n" };

function checkGuidance(steps: string[], page = false, saved = false) {
  expect(steps).toHaveLength(saved ? 4 : 5);
  expect(steps.join(" ").includes("Write the returned files")).toBe(!saved);
  expect(steps.at(-4)).toContain(page ? "src/pages.ts" : "echo");
  expect(steps.at(-3)).toContain("chrona package prepare");
  expect(steps.at(-2)).toContain("chrona package build");
  expect(steps.at(-2)?.includes("--web-sdk")).toBe(page);
  expect(steps.at(-1)).toContain("bun test.ts");
}

async function templateDeclaration(files: Map<string, string>) {
  const source = files.get("module.config.ts")!;
  expect(source).toContain("export default defineModule(");
  if (files.has("generated/descriptor.bin")) {
    expect(source).toContain("EchoService.method.execute");
    expect(source).not.toContain("from 'zod'");
  } else expect(source).toContain("from 'zod'");
  expect(files.get("index.ts")).toContain("defineHandlers<typeof config>");
  expect(JSON.parse(files.get("package.json")!).devDependencies.zod).toBe("4.6.7");
  expect(Bun.JSONC.parse(files.get("bun.lock")!)).toMatchObject({ packages: { zod: ["zod@4.6.7", "", {}, expect.any(String)] } });
  const root = await mkdtemp("/tmp/chrona-template-");
  try {
    const project = join(root, "source"), cache = process.env.CHRONA_TEST_CACHE ?? join(root, "cache");
    for (const [path, content] of files) {
      await mkdir(join(project, path, ".."), { recursive: true });
      await writeFile(join(project, path), content, path.endsWith(".bin") ? "base64" : "utf8");
    }
    await prepareModule(project, cache);
    return (await buildDeclaration(project, cache)).declaration;
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("[SDK-084] [AUTHOR-023] [AUTHOR-001] [CONFIG-004] template returns a deterministic valid starter without touching files", async () => {
  const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, get files(): never { throw new Error("template must not access files"); }, async call() { throw new Error("template must not make routed calls"); } };
  const description = 'Track "expenses"\nby category';
  const output = await authorTool(context, "template", { name: "expenses", description }, { kind: "owner" }) as { kind: string; files: { path: string; content: string }[]; next: string[] };
  expect(output.kind).toBe("module-template");
  const files = new Map(output.files.map(file => [file.path, file.content]));
  expect([...files.keys()]).toEqual([".gitignore", "module.config.ts", ...toolAssets, "index.ts", "test.ts"]);
  const { manifest, build } = await templateDeclaration(files);
  expect(manifest).toMatchObject({ manifestVersion: 2, version: "0.1.0", name: "expenses", description, entry: "index.ts", uses: [], tests: ["test.ts"] });
  expect(manifest.tools).toMatchObject([{ name: "execute", visibility: ["owner"], idempotent: true,
    readOnly: true, description: "Echo the input as JSON." }]);
  expect(manifest.protobuf?.methods).toEqual({ execute: "chrona.starter.v1.EchoService/Execute" });
  expect(build.map(step => step.outputs)).toEqual([["index.ts"], ["test.ts"]]);
  checkGuidance(output.next);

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
  checkGuidance(output.next, true);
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
        const sdk = process.env.CHRONA_TEST_WEB_SDK;
        if (!sdk) throw new Error("Set CHRONA_TEST_WEB_SDK to the Web SDK directory.");
        return { sdk: { buildPageJs: await readFile(join(sdk, "build-page.js"), "utf8"), webUiDts: await readFile(join(sdk, "web-ui.d.ts"), "utf8") } };
      }
      throw new Error(`unexpected call: ${target}`);
    } };
    const input = { name: "expenses", description: "Track expenses", variant: "page" };
    const inline = await authorTool(context, "template", input, { kind: "owner" }) as { files: { path: string; content: string }[] };
    const saved = await authorTool(context, "template", { ...input, to }, { kind: "owner" });
    expect(saved).toMatchObject({ path: to, files: inline.files.map(({ path }) => ({ path })) });
    checkGuidance(saved.next, true, true);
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

test("[AUTHOR-001] page and module descriptions preserve long Unicode text", async () => {
  const description = "a".repeat(159) + "😀" + "长描述".repeat(200) + "tail";
  const template = await authorTool({} as AuthorContext, "template", { name: "notes", variant: "page", description }, { kind: "owner" }) as { files: { content: string }[]; next: string[] };
  expect(template.files[0].content.split(JSON.stringify(description))).toHaveLength(3);
  expect(template.next.join(" ")).not.toContain("shortened");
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
    expect(await authorTool(context, "validate", { ...input, runTests: false }, { kind: "owner" })).toMatchObject({ ok: false,
      checks: expect.arrayContaining([{ name: "typecheck", ok: true }]), tests: { ran: false, reason: "not_requested" } });
    expect(await authorTool(context, "validate", input, { kind: "owner" })).toMatchObject({ ok: false, tests: { ran: true, ok: false, reason: "failed" } });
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
    // This case targets the legacy keyword subset. The tool starter now uses a method.
    await mkdir(workspace);
    await writeFile(join(workspace, "index.ts"), "export {};\n");
    await writeFile(join(workspace, "test.ts"), "export {};\n");
    const manifestPath = join(workspace, "module.json");
    const manifest = { manifestVersion: 1, version: "0.1.0", name: "folders", entry: "index.ts", tests: ["test.ts"], tools: [{
      name: "rank", description: "Rank folders", parameters: { type: "object", properties: {} as Record<string, unknown> }, output: { type: "object" },
    }] };
    const input = { name: "folders", path: "sources/folders",
      material: { from: workspace, source: ["module.json", "index.ts", "test.ts"], build: { commands: [], toolchain: "bun", target: "runtime" } } };
    for (const [key, parameter] of Object.entries({
      format: { type: "string", format: "email" },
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
      label: { type: "string", enum: ["all"], minLength: 1, maxLength: 80, pattern: "[a-z]+" }, limit: { type: "integer", minimum: 1, maximum: 20 },
    }, additionalProperties: false };
    await writeFile(manifestPath, JSON.stringify(manifest));
    expect(moduleManifestSchema.safeParse(manifest).success).toBe(true);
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
    ] as const) {
      const manifest = manifestWithOutput(output);
      expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
      await writeFile(manifestPath, JSON.stringify(manifest));
      expect(await validate()).toMatchObject({ ok: false,
        checks: expect.arrayContaining([expect.objectContaining({ name: "module.json", ok: false, detail: expect.stringMatching(issue) })]) });
      expect(await readdir(content)).toEqual([]);
    }
    const output = results({ type: "string", description: "x".repeat(8001), minLength: 1, maxLength: 80, pattern: "^[a-z]*$" });
    const corrected = JSON.stringify(moduleManifestSchema.parse(manifestWithOutput(output)));
    const compiled = compileModuleOutput(output);
    for (const term of ["", "a".repeat(81), "A"]) expect(compiled.safeParse({ entries: [{ term }] }).success).toBe(false);
    expect(compiled.safeParse({ entries: [{ term: "a".repeat(80) }] }).success).toBe(true);
    await writeFile(manifestPath, corrected);
    expect(await validate()).toMatchObject({ ok: false, checks: expect.arrayContaining([{ name: "module.json", ok: true }]), tests: { reason: "no_tests" } });
    expect(await readdir(content)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("[AUTHOR-026] [AUTHOR-025] deliver accepts a tested official tool build and retains its skill", async () => {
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
    const content = '# 记账\n\n```mermaid\nflowchart TD\n输入 --> 金额明确吗{金额明确吗}\n金额明确吗 -->|是| 保存\n金额明确吗 -->|否| 询问\n```\n午饭 25 元 → 本周合计增加 25。周日开始，缺少金额先询问，补充后再保存；打算购买不入账。';
    const owner = { kind: "owner" }, name = "review-app";
    await expect(authorTool(context,'template',{name:'failed-name', description:'Occupied', to:join(root,'private')},owner)).rejects.toThrow();
    await authorTool(context, "template", { name, description: "Review fixture", variant: "tool", to: project }, owner);
    const proto = join(project, "proto/chrona/starter/v1/echo.proto");
    await writeFile(proto, (await readFile(proto, "utf8")).replace('Echo the input as JSON.', '记录消费或查询合计。'));
    const generator = process.env.CHRONA_PROTO_GENERATOR;
    if (!generator) throw new Error("Set CHRONA_PROTO_GENERATOR to the Chrona generator executable.");
    const generated = Bun.spawnSync([generator, "--input", "proto", "--out", "generated"], { cwd: project });
    expect(generated.exitCode, generated.stderr.toString()).toBe(0);
    const config = join(project, "module.config.ts");
    await writeFile(config, (await readFile(config, "utf8")).replace("defineModule({", 'defineModule({ data: {schema:1, storage:{ledger:{kind:"sqlite"}}}, skills: [{ name: "review-guide", description: "Review", entry: "SKILL.md" }],').replace('readOnly: true,','').replace('idempotent: true','idempotent: false'));
    await writeFile(join(project,'index.ts'), `import { defineHandlers } from 'chrona';
import { storage } from 'chrona/storage';
import type config from './module.config';
const ledger = storage.resource('ledger','sqlite')();
ledger.exec('CREATE TABLE IF NOT EXISTS expenses (request TEXT PRIMARY KEY, time INTEGER, label TEXT, amount INTEGER)');
let question = '';
export default defineHandlers<typeof config>({
  execute(args, {call}) {
    if (!args || typeof args !== 'object' || !('input' in args) || typeof args.input !== 'string') throw Error('缺少输入');
    const {input} = args;
    const day = new Date(input.slice(0,10) + 'T00:00:00Z');
    const start = day.getTime() - day.getUTCDay() * 86400000;
    const text = input.slice(11);
    if (text === '查询') {
      const result = ledger.query<{total:number},[number,number]>('SELECT coalesce(sum(amount),0) AS total FROM expenses WHERE time>=? AND time<?').get(start,start+7*86400000)!;
      return {json:String(result.total)};
    }
    if (text.includes('打算')) return {json:'未记账'};
    const amount = text.match(/([0-9]+) 元/);
    if (!amount) { question = text; return {json:'金额是多少？'}; }
    const label = text.slice(0,amount.index).trim() || question;
    if (!call) throw Error('缺少请求编号');
    ledger.run('INSERT INTO expenses VALUES (?,?,?,?) ON CONFLICT(request) DO NOTHING',[call.id, day.getTime(), label, Number(amount[1])]);
    question = '';
    return {json:'已保存：'+label};
  },
});`);
    await writeFile(join(project,'test.ts'), `import assert from 'node:assert/strict';
import { startModule } from 'chrona/testing';
import { storage } from 'chrona/storage';
const runtime = await startModule('index.ts',{stubs:{}});
function send(input:string,id = String(crypto.randomUUID())) {
  const now = new Date().toISOString();
  return runtime.send({trigger:{kind:'tool',id:'execute',firedAt:now,args:{input},caller:{kind:'owner',via:null},call:{id,key:null,attempt:1,chain:[]}},now,params:{}});
}
try {
  for (const [input,json] of [['2026-12-26 车票 7 元','已保存：车票'],['2026-12-27 午饭 25 元','已保存：午饭'],
    ['2026-12-28 查询','25'],['2026-12-28 咖啡','金额是多少？'],['2026-12-28 查询','25'],
    ['2026-12-28 10 元','已保存：咖啡'],['2026-12-28 查询','35'],
    ['2026-12-28 明天打算买 200 元的鞋','未记账'],['2026-12-28 查询','35'],['2026-12-26 查询','7']]) {
    const id = crypto.randomUUID();
    assert.deepEqual((await send(input,id)).result?.result,{json});
    if (input.includes('午饭')) assert.deepEqual((await send(input,id)).result?.result,{json});
  }
  using db = storage.resource('ledger','sqlite')();
  db.exec("CREATE TRIGGER unavailable BEFORE INSERT ON expenses BEGIN SELECT raise(ABORT, 'write failed'); END");
  assert.ok((await send('2026-12-28 早餐 5 元')).error);
  assert.deepEqual((await send('2026-12-28 查询')).result?.result,{json:'35'});
  db.exec('ALTER TABLE expenses RENAME TO offline');
  assert.ok((await send('2026-12-28 查询')).error);
  db.exec('ALTER TABLE offline RENAME TO expenses');
  assert.deepEqual((await send('2026-12-28 查询')).result?.result,{json:'35'});
} finally { await runtime.stop(); }`);
    await writeFile(join(project, "SKILL.md"), "Review guide");
    await prepareModule(project, cache);
    await buildModule(project, release, { cache });
    const { source, artifacts, build } = await Bun.file(join(release, "chrona-material.json")).json();
    const material = { from: release, source, artifacts: artifacts.map(({ path }: { path: string }) => ({ path })), build };
    const report = await authorTool(context, "validate", { name, path: "sources/review-app", material }, owner) as { ok: boolean; materialDigest: string };
    expect(report, JSON.stringify(report).slice(0, 1400)).toMatchObject({ ok: true });
    await writeFile(join(project, 'README.md'), content);
    const deliver = (to: string, files: string[]) => authorTool(context, 'deliver', {
      name, material, materialDigest: report.materialDigest, project: {from: project, files}, to,
    }, owner);
    const restore = (release: string, to: string) => authorTool(context, 'restore', {release, to, materialDigest: report.materialDigest}, owner);
    const files = ['README.md','module.config.ts','SKILL.md','test.ts',...toolAssets];
    const incomplete = join(root, 'incomplete');
    await deliver('packages/incomplete', files);
    await restore('packages/incomplete', incomplete);
    await prepareModule(incomplete, cache);
    await expect(buildModule(incomplete, join(root, 'missing-entry'), {cache})).rejects.toThrow();
    const result = await deliver('packages/review-app', [...files,'index.ts']);
    expect(result).toMatchObject({ tested: true, materialDigest: report.materialDigest });
    const restored = join(root, 'restored');
    await restore('packages/review-app', restored);
    expect(await readFile(join(restored,'README.md'),'utf8')).toBe(content);
    expect(await readFile(join(restored, "module.config.ts"), "utf8")).toBe(await readFile(config, "utf8"));
    for (const path of toolAssets) expect(await readFile(join(restored, path))).toEqual(await readFile(join(project, path)));
    const rebuilt = join(root, 'rebuilt');
    await prepareModule(restored, cache);
    await buildModule(restored, rebuilt, { cache });
    const retest = await authorTool(context, 'validate', {name, path:'sources/review-app', material:{...material,from:rebuilt},runTests:true}, owner);
    expect(retest).toMatchObject({ok:true, tests:{ran:true,ok:true}});
    await writeFile(join(root, "private/packages/review-app/project/SKILL.md"), "changed");
    await expect(context.files.export("packages/review-app/source", restored + "2", false, report.materialDigest, "packages/review-app")).rejects.toThrow("Stored project changed");
    expect(await readFile(join(root, "private/packages/review-app/source/SKILL.md"), "utf8")).toBe("Review guide");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 60000);

test("[SDK-084] [AUTHOR-011] [AUTHOR-025] ordinary author material workflow passes the offline SDK author harness", async () => {
  const dataDir = await mkdtemp("/tmp/chrona-author-harness-");
  try {
    const code = join(dataDir, "platform", "store", "author");
    await mkdir(code, { recursive: true });
    await cp(join(process.env.CHRONA_TEST_RELEASE ?? join(import.meta.dirname, "../release"), "author"), code, { recursive: true });
    const manifest = moduleManifestSchema.parse(JSON.parse(await readFile(join(code, "module.json"), "utf8")));
    const contracts = loadModuleProtobuf(manifest, await previewMaterials(code, manifest.protobuf!.id))!;
    const methods = manifest.protobuf!.methods;
    expect(methods["observation-points"]).toBe("chrona.author.v1.WorkspaceService/ObservationPoints");
    const inventory = manifest.tools.find(tool => tool.name === "observation-points")!;
    expect(inventory).toMatchObject({ contract: "workspace", readOnly: true, visibility: ["modules"] });
    expect(inventory.parameters).toBeUndefined();
    expect(inventory.output).toBeUndefined();
    const rpc = contracts.method(methods[inventory.name]!);
    const request = { moduleId: "", hash: "" };
    expect(rpc.input.toJson(rpc.input.fromBinary(rpc.input.toBinary(rpc.input.fromJson(request))))).toEqual(request);
    expect(rpc.output.toJson(rpc.output.fromJson({ json: "" }))).toEqual({ json: "" });
    for (const invalid of [{}, { hash: "" }, { moduleId: "" }, { ...request, hash: null }, { ...request, moduleId: 0 }, { ...request, extra: true }]) {
      expect(() => rpc.input.fromJson(invalid)).toThrow();
    }
    for (const invalid of [{}, { json: null }, { json: 0 }, { json: "", extra: true }]) {
      expect(() => rpc.output.fromJson(invalid)).toThrow();
    }
    const checkout = manifest.tools.find(tool => tool.name === "checkout")!;
    const checkoutArgs = { moduleId: "fixture-id", hash: "a".repeat(64), to: "sources/mail-review" };
    expect(validateToolArgs(checkout, checkoutArgs)).toEqual(checkoutArgs);
    expect(() => validateToolArgs(checkout, { moduleId: checkoutArgs.moduleId, hash: checkoutArgs.hash })).toThrow("to");
    expect(normalizedToolInputSchema(checkout)).toMatchObject({ required: ["moduleId", "hash", "to"], properties: {
      to: { type: "string", description: expect.stringContaining("sources/mail-review") },
      workspace: { type: "string", description: expect.stringContaining("Optional new absolute host workspace") },
    } });
    const plan = manifest.tools.find(tool => tool.name === 'plan')!;
    const draft = {title:'记账',content:'问金额后保存'};
    expect(validateToolArgs(plan,draft)).toEqual(draft);
    expect(() => validateToolArgs(plan,{...draft,base:{id:'00000000-0000-0000-0000-000000000000',version:1},feedback:'',changes:''})).toThrow();
    expect(normalizedToolInputSchema(plan).required).toEqual(['title','content']);
    expect([...manifest.uses].sort()).toEqual(["agent.skill-set", "chat.proposal-context", "chat.proposal-saved", "modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
    for (const tool of manifest.tools) expect(tool.visibility).toEqual(["write", "read", "list"].includes(tool.name) ? ["modules", "owner"] : ['observation-points', 'build', 'review'].includes(tool.name) ? ['modules'] : ['owner']);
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
      if (Object.hasOwn(methods, declaration.name)) {
        const codec = contracts.method(methods[declaration.name]!).output;
        expect(codec.toJson(codec.fromJson(example.output))).toEqual(example.output);
      } else {
        expect(compileModuleOutput(declaration.output!).safeParse(example.output).success, example.tool).toBe(true);
      }
    }
  } finally { await rm(dataDir, { recursive: true, force: true }); }
}, 120_000);

test("[AUTHOR-016] [SDK-036] [SDK-041] [SDK-042] long manifests retain literal arguments, schemas and declaration order", () => {
  const tests = Array.from({ length: 11 }, (_, i) => `check-${i}.sh`);
  const entry = { path: "main.sh", runtime: "r".repeat(129), args: ["", "a b", "字".repeat(2049), ...tests, ...tests, ...tests] };
  const tools = Array.from({ length: 65 }, (_, i) => ({ name: `tool-${i}`, description: `Tool ${i}`,
    parameters: { type: "object" }, output: i === 64 ? { type: "string", description: "😀".repeat(4001) + "end" } : {} }));
  const manifest = { manifestVersion: 1, name: "sample", version: "1.0.0", description: "  应用".repeat(100), entry, tests, tools };
  const check = (patch = {}) => checkMaterial([
    { path: "module.json", bytes: Buffer.from(JSON.stringify({ ...manifest, ...patch })) },
    ...[entry.path, ...tests].map(path => ({ path, bytes: Buffer.from("exit 0") })),
  ]);
  const result = check();
  expect(result.checks).toContainEqual({ name: "module.json", ok: true });
  expect(result.manifest).toEqual(manifest);
  expect(result.declaredTests).toEqual(tests);
  expect(moduleManifestSchema.parse(manifest).entry).toEqual(entry);
  for (const [patch, error] of [
    [{ entry: { ...entry, args: [...entry.args, "bad\0arg"] } }, /NUL/],
    [{ entry: { ...entry, runtime: "sh -c" } }, /runtime/],
    [{ tests: [...tests, "missing.sh"] }, /existing root/],
    [{ tools: [...tools, tools[0]] }, /unique valid names/],
  ] as const) expect(check(patch).checks).toContainEqual(expect.objectContaining({ name: "module.json", ok: false, detail: expect.stringMatching(error) }));
});

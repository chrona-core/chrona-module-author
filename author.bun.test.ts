import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadModuleProtobuf, moduleManifestSchema } from "@chrona/contracts/steward";
import { buildModule, prepareModule } from "../Chrona/apps/cli/src/config";
import { localSdk, sdkPackage } from "../Chrona/apps/cli/src/sdk-package";
import { prepareProjectSdk } from "../Chrona/apps/cli/src/project-sdk";
import type { TemplateFile } from "./template";
import { buildDeclaration } from "../Chrona/packages/host/src/runtime/build-declaration";
import { createScriptSandbox } from "../Chrona/packages/host/src/runtime/script-sandbox";
import { authorTool, type AuthorContext } from "./workflow";
import { checkMaterial, explainValidation } from "./validate";
import { previewMaterials } from "./templates/page/preview-tools";
import { toolAssets } from "./tool-assets";
import { createSourceFiles } from "./files";

const workspaceCalls = { declaration: "export interface ChronaCalls {}\n" };

function checkGuidance(steps: string[], page = false, saved = false) {
  const text = steps.join("\n");
  expect(text.includes("Write the returned files")).toBe(!saved);
  expect(text).toContain(page ? "src/pages.ts" : "echo");
  expect(text).not.toContain("--web-sdk");
  expect(steps).toContain("chrona package prepare . --cache ../cache");
  const binding = page ? ' --sdk-package "web@${SDK_DIGEST_1:?}=${SDK_DIR_1:?}"' : "";
  expect(steps).toContain(`chrona package sdk .${binding}`);
  expect(steps).toContain(`chrona package build . ../release --cache ../cache${binding}`);
  if (page) expect(text).toContain("complete approved package");
  else expect(text).not.toContain("--sdk-package");
  expect(steps.at(-1)).toContain("bun test.ts");
}

function webSdk() {
  const { CHRONA_TEST_WEB_PACKAGE: path, CHRONA_TEST_WEB_DIGEST: digest } = process.env;
  if (!path || !digest) throw Error("Set CHRONA_TEST_WEB_PACKAGE and CHRONA_TEST_WEB_DIGEST to the verified Web runtime package and digest.");
  return localSdk(sdkPackage(`web@${digest}=${path}`));
}

async function templateDeclaration(files: Map<string, string>, loadSdk?: ReturnType<typeof webSdk>) {
  const source = files.get("module.config.ts")!;
  expect(source).toContain("export default defineModule(");
  expect(source).toContain(".method.");
  expect(source).not.toContain("parameters:");
  expect(files.get("index.ts")).toContain("defineHandlers<typeof config>");
  expect(JSON.parse(files.get("package.json")!).devDependencies.zod).toBe("4.6.7");
  expect(Bun.JSONC.parse(files.get("bun.lock")!)).toMatchObject({ packages: { zod: ["zod@4.6.7", "", {}, expect.any(String)] } });
  const root = await mkdtemp(join(tmpdir(), "chrona-template-"));
  try {
    const project = join(root, "source"), cache = process.env.CHRONA_TEST_BUILD_CACHE ?? process.env.CHRONA_TEST_CACHE ?? join(root, "cache");
    for (const [path, content] of files) {
      await mkdir(join(project, path, ".."), { recursive: true });
      await writeFile(join(project, path), content, path.endsWith(".bin") ? "base64" : "utf8");
    }
    if (!process.env.CHRONA_TEST_BUILD_CACHE) await prepareModule(project, cache);
    return (await buildDeclaration(project, cache, { loadSdk })).declaration;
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
    readOnly: true, method: "chrona.starter.v1.EchoService/Execute" }]);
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
  const { manifest } = await templateDeclaration(files, webSdk());
  expect(manifest).toMatchObject({ name: "expenses", register: true, registrationKeys: { "web.page-set": ["main"] }, uses: ["module-callback.mount", "web.page-set"],
    storage: { checklist: { kind: "kv" } }, data: { schema: 1 } });
  expect(manifest.tools.map(tool => tool.method)).toEqual([
    ...["List", "Add", "Rename", "Remove"].map(name => `chrona.checklist.v1.ChecklistService/${name}`),
    "chrona.web.v1.PageAssetService/Read",
  ]);
  expect(manifest.tools.at(-1)).toMatchObject({ name: "page-assets", visibility: ["modules"], readOnly: true, agentCallable: false });
  expect(files.get("module.config.ts")).toContain("defineModule(base, page({");
  expect(files.get("module.config.ts")).not.toMatch(/\bpage:|web\.page-set|page-assets|module-callback|dependencies:/);
  expect(files.get("preview.ts")).not.toMatch(/page-set|caller:|Bun\.build/);
  expect(files.get("src/App.tsx")).toContain("@chrona/web-ui");
  const source = files.get("module.config.ts");
  expect(source).toContain(".method.");
  expect(source).not.toContain("parameters:");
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
  const root = await mkdtemp(join(tmpdir(), "chrona-author-template-"));
  try {
    const content = join(root, "private"), to = join(root, "application");
    await mkdir(content);
    const context: AuthorContext = { self: { moduleId: "author-id", hash: "a".repeat(64) }, files: createSourceFiles(content), async call(target, args) {
      if (target === "workspace-local.calls") {
        expect(args).toEqual({ uses: ["web.page-set"], admin: false });
        return workspaceCalls;
      }
      throw new Error(`unexpected call: ${target}`);
    } };
    const input = { name: "expenses", description: "Track expenses", variant: "page" };
    const inline = await authorTool(context, "template", input, { kind: "owner" }) as { files: TemplateFile[]; next: string[] };
    const saved = await authorTool(context, "template", { ...input, to }, { kind: "owner" }) as { files: { path: string }[]; next: string[] };
    const unavailable = "SDK preparation for web unavailable. Project preserved. Check the local target and approval for this operation.";
    expect(inline.next).not.toContain(unavailable);
    expect(saved.next).toEqual(inline.next.slice(1));
    const deniedPath = join(root, "unapproved");
    const denied = await authorTool({ ...context, async projectSdk() { throw new Error("Approval required"); } },
      "template", { ...input, to: deniedPath }, { kind: "owner" });
    expect(denied).toEqual({ ...saved, path: deniedPath, next: [unavailable, ...inline.next.slice(1)] });
    expect(await Bun.file(join(deniedPath, ".chrona/sdk.json")).exists()).toBeFalse();
    for (const file of inline.files) expect((await readFile(join(deniedPath, file.path))).toString(file.encoding)).toEqual(file.content);
    expect(saved).toMatchObject({ path: to, files: inline.files.map(({ path }) => ({ path })) });
    checkGuidance(saved.next, true, true);
    expect(saved.files.every(file => Object.keys(file).length === 1 && "path" in file)).toBe(true);
    for (const file of inline.files) expect((await readFile(join(to, file.path))).toString(file.encoding)).toEqual(file.content);
    for (const path of ["bunfig.toml", "tsconfig.json", ".chrona/preload.ts", ".chrona/web-ui/build-page.js"]) expect(await Bun.file(join(to, path)).exists()).toBe(false);
    await expect(prepareProjectSdk(to)).rejects.toThrow("Missing target SDK provider: web");
    const loadSdk = webSdk();
    await prepareProjectSdk(to, loadSdk);
    const config = JSON.parse(await readFile(join(to, ".chrona/tsconfig.json"), "utf8"));
    expect(config.compilerOptions.paths["@chrona/web-ui"]).toBeDefined();
    expect(config.compilerOptions.paths["@chrona/web-sdk"]).toBeDefined();
    const release = join(root, "release"), cache = process.env.CHRONA_TEST_BUILD_CACHE ?? join(root, "cache");
    if (!process.env.CHRONA_TEST_BUILD_CACHE) await prepareModule(to, cache);
    await expect(buildModule(to, release, { cache })).rejects.toThrow("Missing target SDK provider: web");
    expect(await Bun.file(join(release, "module.json")).exists()).toBe(false);
    await buildModule(to, release, { cache, loadSdk });
    const pageTest = Bun.spawnSync([process.execPath, "--no-install", "test.ts"], { cwd: release });
    expect(pageTest.exitCode, pageTest.stderr.toString()).toBe(0);
    const data = join(root, "test-data");
    await mkdir(data);
    const check = Bun.spawnSync([process.execPath, "--no-install", "--preload", join(process.env.CHRONA_SDK!, "chrona-sdk-loader.ts"), "-e", `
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
    `], { cwd: release, env: { PATH: process.env.PATH, CHRONA_SDK: process.env.CHRONA_SDK, CHRONA_PROCESS_HELPER: process.env.CHRONA_PROCESS_HELPER, CHRONA_MODULE: release, CHRONA_DATA: data } });
    expect(check.exitCode, check.stderr.toString()).toBe(0);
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
  expect(template.files[0].content.split(JSON.stringify(description))).toHaveLength(2);
  expect(template.files[0].content).toContain("description: base.description");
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

test('[AUTHOR-028] checkout discovers only matching deliveries and restores a pinned project, never a runtime substitute', async () => {
  const root = await mkdtemp('/tmp/chrona-project-');
  try {
    const files = createSourceFiles(join(root, 'private'));
    await mkdir(join(root, 'private'));
    const runtime = [{path:'index.ts', bytes:Buffer.from('compiled')}];
    const project = [{path:'module.config.ts', bytes:Buffer.from('original')}, {path:'bin', bytes:Buffer.from([0,255]), executable:true}];
    const { materialSummary } = await import('./material');
    const digest = materialSummary(runtime).materialDigest;
    const self = {moduleId:'author', hash:'a'.repeat(64)};
    const ref = {release:'packages/first',projectDigest:materialSummary(project).materialDigest};
    for (const [release,name,materialDigest] of [['first','sample',digest],['other','another',digest],['old','sample','b'.repeat(64)],['second','sample',digest]] as const) {
      const snapshot = release === 'second' ? project.slice(0,1) : project;
      await files.stage('packages/'+release,runtime,JSON.stringify({name,materialDigest,projectDigest:materialSummary(snapshot).materialDigest}),self,snapshot);
    }
    const base = {moduleId:'sample-id',hash:digest};
    const keys: (string | undefined)[] = [];
    const context: AuthorContext = {self,files,async call(target,_args,options) {
      if (target === 'modules.admit') keys.push(options?.key);
      if(target==='modules.describe') return {id:base.moduleId,name:'sample',activeHash:digest};
      if(target==='modules.admit') return {admissionId:'authorized'};
      if(target==='modules.source') return {...base,materialDigest:digest};
      if(target==='workspace-local.calls') return workspaceCalls;
      if(target==='web.catalog') return {runtime:'react'};
      throw Error(target);
    }};
    const checkout = (args:Record<string,unknown>) => authorTool(context,'checkout',{...base,to:'sources/check',...args},{kind:'owner'});
    expect(await checkout({discoverProjects:true})).toMatchObject({projects:{items:[ref,{release:'packages/second',projectDigest:materialSummary(project.slice(0,1)).materialDigest}]}});
    const workspace = join(root,'new');
    await expect(checkout({workspace,project:{...ref,projectDigest:'c'.repeat(64)}})).rejects.toThrow();
    await expect(checkout({workspace,project:{...ref,release:'packages/other'}})).rejects.toThrow();
    await expect(checkout({workspace,hash:'b'.repeat(64),project:ref})).rejects.toThrow();
    expect(await checkout({workspace,project:ref})).toMatchObject({workspace,project:ref,materialDigest:digest});
    expect(await readFile(join(workspace,'bin'))).toEqual(Buffer.from([0,255]));
    expect((await Bun.file(join(workspace,'bin')).stat()).mode & 0o100).toBeTruthy();
    await writeFile(join(workspace,'module.config.ts'),'user edit');
    await expect(checkout({workspace,project:ref})).rejects.toThrow();
    expect(await readFile(join(workspace,'module.config.ts'),'utf8')).toBe('user edit');
    const auto = (workspace: string) => authorTool(context, 'checkout', {...base, workspace}, {kind:'owner'});
    const fresh = join(root, 'automatic');
    expect(await auto(fresh)).toMatchObject({projects:{items:[ref,expect.anything()]}});
    const firstKey = keys.at(-1);
    expect(firstKey).toBeTruthy();
    await auto(fresh);
    expect(keys.at(-1)).toBe(firstKey);
    const upgraded = {...context, self:{...self, hash: 'd'.repeat(64)}};
    await authorTool(upgraded, 'checkout', {...base, workspace:fresh}, {kind:'owner'});
    expect(keys.at(-1)).toBeTruthy();
    expect(keys.at(-1)).not.toBe(firstKey);
    expect(await readdir(root)).not.toContain('automatic');
    const chosen = join(root, 'chosen');
    expect(await authorTool(context, 'checkout', {...base,workspace:chosen,project:ref}, {kind:'owner'})).toMatchObject({workspace:chosen,project:ref});
    await rm(join(root,'private/packages/second'),{recursive:true});
    expect(await auto(fresh)).toMatchObject({workspace:fresh,project:ref});
    await expect(auto(fresh)).rejects.toThrow();
    await writeFile(join(root,'private/packages/first/project/bin'),'drift');
    await expect(auto(join(root,'drift'))).rejects.toThrow();
    await expect(checkout({workspace:join(root,'drift'),project:ref})).rejects.toThrow();
    await rm(join(root,'private/packages/first'),{recursive:true});
    expect(await auto(join(root,'drift'))).toMatchObject({projects:{items:[]}});
    await expect(checkout({workspace:join(root,'drift'),project:ref})).rejects.toThrow();
    expect(await readdir(root)).not.toContain('drift');
  } finally { await rm(root,{recursive:true,force:true}); }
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
    await writeFile(proto, (await readFile(proto, "utf8")).replace('Echo the exact input text.', '记录消费或查询合计。'));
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
      return {text:String(result.total)};
    }
    if (text.includes('打算')) return {text:'未记账'};
    const amount = text.match(/([0-9]+) 元/);
    if (!amount) { question = text; return {text:'金额是多少？'}; }
    const label = text.slice(0,amount.index).trim() || question;
    if (!call) throw Error('缺少请求编号');
    ledger.run('INSERT INTO expenses VALUES (?,?,?,?) ON CONFLICT(request) DO NOTHING',[call.id, day.getTime(), label, Number(amount[1])]);
    question = '';
    return {text:'已保存：'+label};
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
    assert.deepEqual((await send(input,id)).result?.result,{text:json});
    if (input.includes('午饭')) assert.deepEqual((await send(input,id)).result?.result,{text:json});
  }
  using db = storage.resource('ledger','sqlite')();
  db.exec("CREATE TRIGGER unavailable BEFORE INSERT ON expenses BEGIN SELECT raise(ABORT, 'write failed'); END");
  assert.ok((await send('2026-12-28 早餐 5 元')).error);
  assert.deepEqual((await send('2026-12-28 查询')).result?.result,{text:'35'});
  db.exec('ALTER TABLE expenses RENAME TO offline');
  assert.ok((await send('2026-12-28 查询')).error);
  db.exec('ALTER TABLE offline RENAME TO expenses');
  assert.deepEqual((await send('2026-12-28 查询')).result?.result,{text:'35'});
} finally { await runtime.stop(); }`);
    await writeFile(join(project, "SKILL.md"), "Review guide");
    await prepareModule(project, cache);
    await buildModule(project, release, { cache });
    const { source, artifacts, build } = await Bun.file(join(release, "chrona-material.json")).json();
    // SDK evidence belongs to the original record, never to caller-supplied BuildInfo.
    const { commands, toolchain, target } = build;
    const material = { from: release, source, artifacts: artifacts.map(({ path }: { path: string }) => ({ path })), build: { commands, toolchain, target } };
    const report = await authorTool(context, "validate", { name, path: "sources/review-app", material }, owner) as { ok: boolean; materialDigest: string };
    expect(report, JSON.stringify(report).slice(0, 1400)).toMatchObject({ ok: true });
    await writeFile(join(project, 'README.md'), content);
    const deliver = (to: string, files: string[]) => authorTool(context, 'deliver', {
      name, material, materialDigest: report.materialDigest, project: {from: project, files}, to,
    }, owner);
    const files = ['README.md','module.config.ts','SKILL.md','test.ts',...toolAssets];
    const result = await deliver('packages/review-app', [...files,'index.ts']);
    expect(result).toMatchObject({ tested: true, materialDigest: report.materialDigest });
    expect(await readFile(join(root, "private/packages/review-app/source/SKILL.md"), "utf8")).toBe("Review guide");
    expect(await readFile(join(root, "private/packages/review-app/source/chrona-material.json"))).toEqual(await readFile(join(release, "chrona-material.json")));
    const direct = {name,release,project:{from:project,files:[...files,'index.ts']}};
    const delivered = await authorTool(context,'deliver',direct,owner) as {release:string;materialDigest:string};
    expect(delivered.release).toMatch(/^packages\//);
    expect(delivered).toMatchObject({tested:true});
    expect(await readFile(join(root,'private',delivered.release,'source/chrona-material.json'))).toEqual(await readFile(join(release,'chrona-material.json')));
    await expect(authorTool(context,'deliver',{...direct, materialDigest:'f'.repeat(64)},owner)).rejects.toThrow();
    await expect(authorTool(context,'deliver',{...direct,material},owner)).rejects.toThrow();
    await writeFile(join(release,'extra.txt'),'unexpected');
    await expect(authorTool(context,'deliver',direct,owner)).rejects.toThrow(/outside its record/);
    await rm(join(release,'extra.txt'));
    await rm(join(release,artifacts[0].path));
    await writeFile(join(release,artifacts[0].path),'drift');
    await expect(authorTool(context,'deliver',direct,owner)).rejects.toThrow(/differ from the material record/);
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
    expect(manifest.optional?.["qq.channels"]).toBe("^2.0.0");
    const inventory = manifest.tools.find(tool => tool.name === "observation-points")!;
    expect(inventory).toMatchObject({ contract: "workspace", readOnly: true, visibility: ["modules"] });
    expect(inventory.parameters).toBeUndefined();
    expect(inventory.output).toBeUndefined();
    const rpc = contracts.method(methods[inventory.name]!);
    const request = { moduleId: "qq", hash: "a".repeat(64) };
    expect(rpc.input.toJson(rpc.input.fromBinary(rpc.input.toBinary(rpc.input.fromJson(request))))).toEqual(request);
    expect(rpc.output.toJson(rpc.output.fromJson({ schema: 1, points: [] }))).toEqual({ schema: 1, points: [] });
    for (const invalid of [{}, { hash: "" }, { moduleId: "" }, { ...request, hash: null }, { ...request, moduleId: 0 }, { ...request, extra: true }]) {
      expect(() => rpc.input.fromJson(invalid)).toThrow();
    }
    for (const invalid of [{}, { json: null }, { json: 0 }, { json: "", extra: true }]) {
      expect(() => rpc.output.fromJson(invalid)).toThrow();
    }
    expect(methods.plan).toBeUndefined();
    expect(manifest.provides).toMatchObject({submission:'1.0.0'});
    const checkout = contracts.method(methods.checkout!).input;
    expect(() => checkout.fromJson(request)).toThrow();
    checkout.fromJson({...request, workspace:'/tmp/app'});
    const validate = contracts.method(methods.validate!).input;
    validate.fromJson({name:'sample',release:'/tmp/build'});
    expect(() => validate.fromJson({name:'sample'})).toThrow();
    const deliver = contracts.method(methods.deliver!).input;
    deliver.fromJson({name:'sample',release:'/tmp/build',project:{from:'/tmp/project',files:['module.config.ts']}});
    expect([...manifest.uses].sort()).toEqual(["agent.skill-set", "module-callback.describe", "module-callback.invoke", "modules.*", "qq.observation-points", "web.catalog", "workspace-local.calls"]);
    for (const tool of manifest.tools) expect(tool.visibility).toEqual(["write", "read", "list"].includes(tool.name) ? ["modules", "owner"] : ['observation-points', 'build', 'projects', 'submission-set'].includes(tool.name) ? ['modules'] : ['owner']);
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
      const codec = contracts.method(methods[example.tool]!).output;
      expect(codec.toJson(codec.fromJson(example.output)), example.tool).toEqual(example.output);
    }
  } finally { await rm(dataDir, { recursive: true, force: true }); }
}, 120_000);

test("[AUTHOR-016] [SDK-036] [SDK-041] [SDK-042] long manifests retain literal arguments and declaration order", () => {
  const tests = Array.from({ length: 11 }, (_, i) => `check-${i}.sh`);
  const entry = { path: "main.sh", runtime: "r".repeat(129), args: ["", "a b", "字".repeat(2049), ...tests, ...tests, ...tests] };
  const manifest = { keepAlive: true, tools: [], manifestVersion: 1, name: "sample", version: "1.0.0", description: "  应用".repeat(100), entry, tests };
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
  ] as const) expect(check(patch).checks).toContainEqual(expect.objectContaining({ name: "module.json", ok: false, detail: expect.stringMatching(error) }));
});

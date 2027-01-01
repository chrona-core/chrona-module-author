import { snapshotModuleMaterial, storeVersionMaterial } from "../../Chrona/packages/kernel/src/modules/module-artifacts";
import { installTestModuleVersion, selectTestVersion, storeTestModuleMaterial } from "../../Chrona/packages/kernel/src/__testing__/module-release-test-fixture";
import { buildGeneration } from "../../Chrona/packages/kernel/src/modules/generation-store";
import { activateGeneration } from "../../Chrona/packages/kernel/src/modules/module-generation";
import { trialRegistrations } from "../../Chrona/packages/kernel/src/modules/generation-trial";
import { Database } from "bun:sqlite";
import { checkoutModule } from "../../Chrona/packages/kernel/src/modules/module-files";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { moduleManifestSchema, createModuleProtobuf, protobufMaterialDigest, protobufMaterialRoot } from "../../Chrona/packages/contracts/src/steward";
import { moduleSupervisor } from '../../Chrona/packages/kernel/src/modules/module-supervisor';
import { moduleContext } from '../../Chrona/packages/kernel/src/modules/module-context';
import { setStatusIn } from '../../Chrona/packages/kernel/src/modules/module-status';
import { createTools } from "../../Chrona/packages/kernel/src/tools";
import { createStewardRuntime } from "../../Chrona/apps/server/src/steward-runtime";
import { createSqliteAdapter } from "../../Chrona/packages/db/src/db";
import { ensureSqliteDatabase } from "../../Chrona/packages/db/src/sqlite-migrations";
import { PrismaClient } from "../../Chrona/packages/db/src/generated/prisma/client";
import { callSync, kernelOrigin } from "../../Chrona/packages/kernel/src/modules/module-calls";
import { parseMaterialRecord } from "../material";

/** Real router, supervisor, SDK and private content. Author starts from a seeded approved version. */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "chrona-author-runtime-"));
  const databaseUrl = `file:${join(root, "test.db")}`;
  ensureSqliteDatabase({ databaseUrl });
  const db = new PrismaClient({ adapter: createSqliteAdapter(databaseUrl) });
  const runtime = createStewardRuntime(db, { dataDir: root });
  async function close() {
    try { await runtime.stop(); } finally {
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
    }
  }
  try {
    const workspaceId = (await db.workspace.create({ data: { name: "Offline Author runtime" } })).id;
    const files = await snapshotModuleMaterial(process.env.CHRONA_TEST_RELEASE ?? resolve(import.meta.dir, "../../release"), "author");
    const hash = await storeVersionMaterial(join(root, "platform"), files);
    await checkoutModule(join(root, "platform"), `store/${hash}`, files);
    const manifest = moduleManifestSchema.parse(JSON.parse(new TextDecoder().decode(files.find(file => file.path === "module.json")!.bytes)));
    const author = await db.module.create({ data: { workspaceId, name: "author", status: "paused", dataSchema: manifest.data.schema } });
    await db.moduleVersion.create({ data: { moduleId: author.id, hash, manifest, source: "user", status: "approved", intent: {}, report: {} } });
    await selectTestVersion(runtime.ports, author.id, hash);
    author.activeHash = hash;
    async function fileCaller() {
      // An ordinary caller has only the selected file tools.
      const targets = ["author.list", "author.read", "author.write"];
      const entry = await db.module.create({ data: { workspaceId, name: "author-file-client", status: "paused", dataSchema: 1 } });
      const client = moduleManifestSchema.parse({ manifestVersion: 1, version: "0.1.0", name: entry.name, entry: "index.ts", effects: [], keepAlive: true, uses: targets });
      const hash = await installTestModuleVersion(runtime.ports, entry, client);
      const session = await db.agentContext.create({ data: { workspaceId, ownerId: "owner", moduleId: entry.id, hash } });
      const token = "author-offline-run", expires = new Date(Date.now() + 120_000);
      const run = await db.run.create({ data: { workspaceId, sessionId: session.id, lane: "foreground", trigger: "message", status: "running", provider: "offline-fixture", tokenHash: createHash("sha256").update(token).digest("hex"), cwd: root, prompt: "No model execution", deadlineAt: expires, leaseUntil: expires } });
      await db.agentRunAdmission.create({ data: { runId: run.id, moduleId: entry.id, hash: session.hash, targets: targets.map(target => ({ target, moduleId: author.id })), attachments: [] } });
      const tools = createTools(runtime.ports);
      // Keyless calls only retain Run events; use distinct keys to inspect every durable invocation.
      let sequence = 0;
      const request = (tool: string, args: unknown, capability = token) =>
        tools.call(capability, `m_author_${tool}`, args, { key: `file-${++sequence}`, timeoutSeconds: 10 });
      return { entry, run, request };
    }
    const owner = { ...kernelOrigin(workspaceId), caller: { kind: "owner" as const, via: null } };
    const call = async (target: string, args: Record<string, unknown>, key?: string) =>
      (await callSync(runtime.ports, owner, target, args, { key, timeoutMs: 15_000 })).output;
    return { db, workspaceId, authorHash: hash, ports: runtime.ports, fileCaller, call, content: join(root, "platform/content", author.id, ".chrona-resources/workspace"), root, close };
  } catch (error) { await close(); throw error; }
}

async function failure(request: Promise<unknown>, code: string) {
  const error = await request.then(() => { throw new Error(`Expected ${code} from native tool`); }, reason => reason);
  expect(error).toMatchObject({ code });
  return error;
}
async function success(request: Promise<unknown>, result: unknown) {
  expect(await request).toEqual({ result });
}

test("fresh Author returns bounded missing-source errors through the production native SDK route", async () => {
  const f = await fixture();
  try {
    const { request, entry, run } = await f.fileCaller();
    await failure(request("list", { path: "sources" }, "wrong-token"), "forbidden");
    // Before the fix source_io was rejected by the event-reply schema and became Module event timeout.
    await failure(request("list", { path: "sources" }), "not_found");
    expect(await readdir(f.content)).toEqual([]);
    const empty = { path: "", entries: [], offset: 0, total: 0 };
    await success(request("list", { path: "" }), empty);
    await success(request("list", { path: "." }), empty);
    await failure(request("list", { path: "packages" }), "not_found");
    await failure(request("read", { path: "sources/missing/index.ts" }), "not_found");
    await failure(request("list", { path: "../outside" }), "invalid");
    await failure(request("read", { path: "" }), "invalid");
    await failure(request("write", { path: "", content: "no" }), "invalid");
    await success(request("write", { path: "sources/work/index.ts", content: "explicit offline material" }), { path: "sources/work/index.ts", size: 25 });
    await success(request("list", { path: "sources/work" }), { path: "sources/work", offset: 0, total: 1, entries: [{ name: "index.ts", kind: "file" }] });
    // ENOTDIR remains a sanitized failure; source_io must never cross the SDK wire.
    const ioFailure = await failure(request("read", { path: "sources/work/index.ts/child" }), "failed");
    expect(JSON.stringify(ioFailure)).not.toContain(f.root);
    // Root only reveals the two public namespaces, never other private content.
    await writeFile(join(f.content, "private-state.json"), "private");
    await success(request("list", { path: "" }), { path: "", offset: 0, total: 1, entries: [{ name: "sources", kind: "directory" }] });
    await symlink(f.root, join(f.content, "sources/work/escape"));
    await failure(request("list", { path: "sources/work" }), "invalid");
    await symlink(f.root, join(f.content, "packages"));
    await failure(request("list", { path: "" }), "invalid");
    const invocations = await f.db.moduleInvocation.findMany({ where: { target: "author" } });
    expect(invocations.length).toBeGreaterThan(0);
    expect(invocations.every(row => row.callerModuleId === entry.id)).toBe(true);
    expect(invocations.some(row => row.error?.includes("Module event timeout"))).toBe(false);
    expect(await f.db.run.count()).toBe(1);
    expect((await f.db.run.findUniqueOrThrow({ where: { id: run.id } })).status).toBe("running");
    await f.db.run.update({ where: { id: run.id }, data: { status: "finished" } });
  } finally { await f.close(); }
}, 20_000);

const app = "author-release-fixture";
const v1Artifact = Buffer.from([0, 255, 128, 1]);
const declaration = Buffer.from('{ "schema": 1, "points": [], "rationale": "Inspect only reads private fixture state." }\n');
const inventory = Buffer.from('{\n  "schema": 1,\n  "points": []\n}\n');

function git(workspace: string, ...args: string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: workspace,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
  expect(exitCode, stderr.toString()).toBe(0);
  return stdout.toString();
}

async function releaseWorkspace(root: string) {
  const from = join(root, "initial");
  await mkdir(join(from, "bin"), { recursive: true });
  const manifest = { manifestVersion: 1, version: "0.1.0", name: app, entry: "index.ts", effects: [], keepAlive: true, tools: [] };
  const plan = await readFile(new URL("../test-fixtures/delivery-plan.md", import.meta.url));
  const entry = await readFile(new URL("../test-fixtures/inspect.ts", import.meta.url));
  await Promise.all([
    writeFile(join(from, "module.json"), JSON.stringify(manifest)), writeFile(join(from, "index.ts"), entry),
    writeFile(join(from, ".gitignore"), "bin/\n"), writeFile(join(from, "PLAN.md"), plan),
    writeFile(join(from, "observation-declarations.json"), declaration), writeFile(join(from, "bin/payload"), v1Artifact),
  ]);
  await chmod(join(from, "bin/payload"), 0o751);
  return { from, plan, source: ["module.json", "index.ts", ".gitignore", "PLAN.md", "observation-declarations.json"],
    artifacts: [{ path: "bin/payload", executable: true }], build: { commands: [], toolchain: "bun", target: "offline-fixture" } };
}

test('[AUTHOR-029] real registration, rejection, reads and pause at the submission boundary', async () => {
  const f = await fixture();
  try {
    const id = 'submission-fixture', method = 'chrona.author.v1.SubmissionChecker/Check';
    const dir = join(import.meta.dir,'../generated');
    const paths = ['descriptor.bin',...(await readdir(join(dir,'schema'))).map(name=>'schema/'+name)];
    const extraFiles = await Promise.all(paths.map(async path=>({path:`${protobufMaterialRoot(id)}/${path}`,bytes:await readFile(join(dir,path))})));
    const row = await f.db.module.create({data:{workspaceId:f.workspaceId,name:'reviewer',status:'active'}});
    const manifest = moduleManifestSchema.parse({manifestVersion:2,name:row.name,version:'1.0.0',entry:'index.ts',effects:[],
      register:true,requires:{'author.submission':'^1.0.0','kernel.lifecycle':'^1.1.0'},
      uses:['module-callback.mount','author.submission-set'],registrationKeys:{'author.submission-set':['check']},
      tools:[{name:'inspect',method,description:'Inspect selected material',visibility:['modules'],readOnly:true}],
      protobuf:createModuleProtobuf({id,sha256:protobufMaterialDigest(extraFiles),methods:{inspect:method}})});
    const source = `import {on,chrona,applicationCall} from 'chrona';
      import {appendFileSync,existsSync} from 'node:fs';
      on('register',async()=>{
        const mount=await applicationCall('module-callback.mount',{recipientId:chrona.dependencies.author,tool:'inspect'});
        const receipt=await applicationCall('author.submission-set',mount);
        if(receipt.ok!==true || receipt.registrationKey!=='check') throw Error('Invalid submission receipt');
      });
      on('tool',event=>{
        if(existsSync(chrona.paths.data+'/seen')) {
          appendFileSync(chrona.paths.data+'/seen','disconnect\\n');
          process.exit(1);
        }
        appendFileSync(chrona.paths.data+'/seen',event.args.operation+' '+event.args.tested+'\\n');
        return {result:{ok:false,reason:'fixture declined'}};
      });`;
    const context = moduleContext(f.ports, f.workspaceId);
    const hash = await storeTestModuleMaterial(context.platform, manifest, 'reviewer', source, extraFiles);
    await f.db.moduleVersion.create({ data: { moduleId: row.id, hash, manifest: JSON.parse(JSON.stringify(manifest)),
      source: 'user', status: 'approved', intent: { prepare: true }, report: {} } });
    const author = await f.db.module.findFirstOrThrow({where:{workspaceId:f.workspaceId,name:'author'}});
    const database = join(f.root,'platform/data',author.id,'.chrona-resources/submissions/main.sqlite');
    const lock = {author:f.authorHash,reviewer:hash};
    const trial = await trialRegistrations(context,lock,{});
    expect(trial.registrations).toEqual([{target:'author.submission-set',providerId:author.id,providerHash:f.authorHash,
      moduleId:row.id,name:row.name,hash,keys:['check']}]);
    await expect(stat(database)).rejects.toMatchObject({code:'ENOENT'});
    const target = await buildGeneration(context, { sources: {
      'chrona.config.ts': 'export default {modules:{author:{},reviewer:{}}};',
    } }, lock, f.db, { trial: true });
    await activateGeneration(context, target.id);
    const supervisor = moduleSupervisor(f.ports);
    await supervisor.reconcile();
    while (!supervisor.idle()) await Bun.sleep(10);
    expect(supervisor.registration(row.id,hash)).toMatchObject({state:'ready'});
    using registered = new Database(database,{readonly:true});
    expect(registered.query('SELECT owner,hash FROM checks').all()).toEqual([{owner:row.id,hash}]);
    const {plan,...material} = await releaseWorkspace(f.root);
    const submit = () => f.call('author.stage',{input:{name:app,from:'sources/initial',to:'packages/review',material,
      provenance:{kind:'local',label:'check'}}});
    await expect(submit()).rejects.toThrow('fixture declined');
    await expect(stat(join(f.content,'packages/review'))).rejects.toMatchObject({code:'ENOENT'});
    const seen = () => readFile(join(f.root,'platform/data',row.id,'seen'),'utf8');
    await supervisor.settleModule(author.id);
    await supervisor.settleModule(row.id);
    await f.call('modules.health',{}); await f.call('modules.health',{});
    expect(await seen()).toBe('stage false\n');
    await expect(submit()).rejects.toThrow('submission check result unknown');
    await expect(stat(join(f.content,'packages/review'))).rejects.toMatchObject({code:'ENOENT'});
    await supervisor.settleModule(author.id);
    await f.call('modules.health',{}); await f.call('modules.health',{});
    await f.db.$transaction(tx=>setStatusIn(moduleContext(f.ports,f.workspaceId),tx,row.id,'paused','user'));
    await expect(submit()).resolves.toMatchObject({name:app});
    expect(await seen()).toBe('stage false\ndisconnect\n');
  } finally { await f.close(); }
},60_000);

test("[AUTHOR-009] Author stages exact Git workspace bytes without installing a candidate", async () => {
  const f = await fixture();
  try {
    const material = await releaseWorkspace(f.root);
    git(material.from, "init", "--quiet", "--template=");
    expect(git(material.from, "check-ignore", "bin/payload")).toBe("bin/payload\n");
    const { plan, ...selection } = material;
    const initial = await f.call("author.stage", { input: { name: app, from: "sources/initial", to: "packages/initial",
      provenance: { kind: "local", label: "Offline Git workspace" }, material: selection } }) as { dir: string; materialDigest: string;
        name: string };
    const staged = join(f.content, initial.dir);
    expect(await readFile(join(staged, "PLAN.md"))).toEqual(plan);
    expect(await readFile(join(staged, "observation-declarations.json"))).toEqual(declaration);
    expect(await readFile(join(staged, "observation-points.json"))).toEqual(inventory);
    expect(await readFile(join(staged, "bin/payload"))).toEqual(v1Artifact);
    expect((await stat(join(staged, "bin/payload"))).mode & 0o777).toBe(0o700);
    expect(parseMaterialRecord(await readFile(join(staged, "chrona-material.json"))).artifacts).toEqual([
      { path: "bin/payload", executable: true, sha256: createHash("sha256").update(v1Artifact).digest("hex") },
      { path: "observation-points.json", sha256: createHash("sha256").update(inventory).digest("hex") },
    ]);
    await expect(stat(join(staged, ".git"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally { await f.close(); }
}, 60_000);

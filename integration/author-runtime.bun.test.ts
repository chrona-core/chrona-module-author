import { snapshotModuleMaterial, storeVersionMaterial } from "../../Chrona/packages/kernel/src/modules/module-artifacts";
import { checkoutModule } from "../../Chrona/packages/kernel/src/modules/module-files";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { moduleManifestSchema } from "@chrona/contracts/steward";
import { createTools } from "../../Chrona/packages/kernel/src/tools";
import { createStewardRuntime } from "../../Chrona/apps/server/src/steward-runtime";
import { createScriptSandbox } from "../../Chrona/packages/host/src/runtime/script-sandbox";
import { testDb } from "../../Chrona/packages/kernel/src/__testing__/test-db";

/** Real native-tool auth, router, supervisor, SDK and private content; only the Run is fake. */
async function fixture() {
  const db = testDb({ injectedAgent: false });
  const databases = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const database = databases.find(item => item.name === "main")?.file;
  if (!database || basename(database) !== "test.db" || !resolve(database).startsWith(join(resolve(tmpdir()), "chrona-steward-test-"))) {
    await db.$disconnect();
    throw new Error("Author regression requires its own OS-temp test.db");
  }
  const root = await mkdtemp(join(tmpdir(), "chrona-author-runtime-"));
  const sandbox = createScriptSandbox({ executionMode: "trusted-local", dataDir: root });
  const runtime = createStewardRuntime(db, {
    provider: null,
    dataDir: root,
    packages: {
      installNpmDependencies: async () => {},
      installedNpmDependencies: () => true,
      installPythonDependencies: async () => {},
    },
    sandbox: { ...sandbox.health, startModule: sandbox.startModule },
  });
  async function close() {
    try { await runtime.stop(); } finally {
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
      await rm(dirname(database!), { recursive: true, force: true });
    }
  }
  try {
    const workspaceId = (await db.workspace.create({ data: { name: "Offline Author runtime" } })).id;
    const files = await snapshotModuleMaterial(resolve(import.meta.dir, "../.."), "chrona-module-author");
    const hash = await storeVersionMaterial(join(root, "platform"), files);
    await checkoutModule(join(root, "platform"), `store/${hash}`, files);
    const manifest = moduleManifestSchema.parse(JSON.parse(new TextDecoder().decode(files.find(file => file.path === "module.json")!.bytes)));
    const author = await db.module.create({ data: { workspaceId, name: "author", activeHash: hash, status: "active" } });
    await db.moduleVersion.create({ data: { moduleId: author.id, hash, manifest, source: "user", status: "approved", intent: {}, report: {} } });
    // An ordinary caller has only the selected file tools; it never acquires owner authority.
    const targets = ["author.list", "author.read", "author.write"];
    const entry = await db.module.create({ data: { workspaceId, name: "author-file-client", activeHash: "v1", status: "active" } });
    await db.moduleVersion.create({ data: { moduleId: entry.id, hash: "v1", manifest: moduleManifestSchema.parse({ name: entry.name, entry: "index.ts", tests: ["test.ts"], effects: [], keepAlive: true, uses: targets }), source: "user", status: "approved", intent: {}, report: {} } });
    const session = await db.agentContext.create({ data: { workspaceId, ownerId: "owner", moduleId: entry.id, hash: "v1" } });
    const token = "author-offline-run", expires = new Date(Date.now() + 120_000);
    const run = await db.run.create({ data: { workspaceId, sessionId: session.id, lane: "foreground", trigger: "message", status: "running", provider: "offline-fixture", tokenHash: createHash("sha256").update(token).digest("hex"), cwd: root, prompt: "No model execution", deadlineAt: expires, leaseUntil: expires } });
    await db.agentRunAdmission.create({ data: { runId: run.id, moduleId: entry.id, hash: session.hash, targets: targets.map(target => ({ target, moduleId: author.id })), content: [] } });
    const tools = createTools(runtime.ports);
    const request = (tool: string, args: unknown, capability = token) =>
      tools.call(capability, `m_author_${tool}`, args, { timeoutSeconds: 10 });
    return { db, author, entry, run, request, content: join(root, "platform/content", author.id), root, close };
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
    await failure(f.request("list", { path: "sources" }, "wrong-token"), "forbidden");
    // Before the fix source_io was rejected by the event-reply schema and became Module event timeout.
    await failure(f.request("list", { path: "sources" }), "not_found");
    expect(await readdir(f.content)).toEqual([]);
    await success(f.request("list", { path: "" }), { path: "", entries: [] });
    await success(f.request("list", { path: "." }), { path: "", entries: [] });
    await failure(f.request("list", { path: "packages" }), "not_found");
    await failure(f.request("read", { path: "sources/missing/index.ts" }), "not_found");
    await failure(f.request("list", { path: "../outside" }), "invalid");
    await failure(f.request("read", { path: "" }), "invalid");
    await failure(f.request("write", { path: "", content: "no" }), "invalid");
    await failure(f.request("prepare", {}), "forbidden");
    await success(f.request("write", { path: "sources/work/index.ts", content: "explicit offline material" }), { path: "sources/work/index.ts", size: 25 });
    await success(f.request("list", { path: "sources/work" }), { path: "sources/work", entries: [{ name: "index.ts", kind: "file" }] });
    // ENOTDIR remains a sanitized failure; source_io must never cross the SDK wire.
    const ioFailure = await failure(f.request("read", { path: "sources/work/index.ts/child" }), "failed");
    expect(JSON.stringify(ioFailure)).not.toContain(f.root);
    // Root only reveals the two public namespaces, never other private content.
    await writeFile(join(f.content, "private-state.json"), "private");
    await success(f.request("list", { path: "" }), { path: "", entries: [{ name: "sources", kind: "directory" }] });
    await symlink(f.root, join(f.content, "sources/work/escape"));
    await failure(f.request("list", { path: "sources/work" }), "invalid");
    await symlink(f.root, join(f.content, "packages"));
    await failure(f.request("list", { path: "" }), "invalid");
    const invocations = await f.db.moduleInvocation.findMany({ where: { target: "author" } });
    expect(invocations.length).toBeGreaterThan(0);
    expect(invocations.every(row => row.callerModuleId === f.entry.id)).toBe(true);
    expect(invocations.some(row => row.error?.includes("Module event timeout"))).toBe(false);
    expect(await f.db.run.count()).toBe(1);
    expect((await f.db.run.findUniqueOrThrow({ where: { id: f.run.id } })).status).toBe("running");
    await f.db.run.update({ where: { id: f.run.id }, data: { status: "finished" } });
  } finally { await f.close(); }
}, 20_000);

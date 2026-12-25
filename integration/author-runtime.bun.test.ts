import { moduleMaterialDigest, snapshotModuleMaterial, storeVersionMaterial } from "../../Chrona/packages/kernel/src/modules/module-artifacts";
import { installTestModuleVersion, selectTestVersion } from "../../Chrona/packages/kernel/src/__testing__/module-release-test-fixture";
import { checkoutModule } from "../../Chrona/packages/kernel/src/modules/module-files";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { candidateReceiptSchema, lifecycleOperationSchema, moduleManifestSchema } from "@chrona/contracts/steward";
import { createTools } from "../../Chrona/packages/kernel/src/tools";
import { createStewardRuntime } from "../../Chrona/apps/server/src/steward-runtime";
import { testDb } from "../../Chrona/packages/kernel/src/__testing__/test-db";
import { callSync, kernelOrigin } from "../../Chrona/packages/kernel/src/modules/module-calls";
import { collectStore } from "../../Chrona/packages/kernel/src/store-gc";
import { parseMaterialRecord } from "../material";

/** Real router, supervisor, SDK and private content. Author starts from a seeded approved version. */
async function fixture() {
  const db = testDb({ injectedAgent: false });
  const databases = await db.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
  const database = databases.find(item => item.name === "main")?.file;
  if (!database || basename(database) !== "test.db" || !resolve(database).startsWith(join(resolve(tmpdir()), "chrona-steward-test-"))) {
    await db.$disconnect();
    throw new Error("Author regression requires its own OS-temp test.db");
  }
  const root = await mkdtemp(join(tmpdir(), "chrona-author-runtime-"));
  const runtime = createStewardRuntime(db, { dataDir: root });
  async function close() {
    try { await runtime.stop(); } finally {
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
      await rm(dirname(database!), { recursive: true, force: true });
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
      const entry = await db.module.create({ data: { workspaceId, name: "author-file-client", status: "paused" } });
      const client = moduleManifestSchema.parse({ manifestVersion: 1, version: "0.1.0", name: entry.name, entry: "index.ts", effects: [], keepAlive: true, uses: targets });
      const hash = await installTestModuleVersion(runtime.ports, entry, client);
      const session = await db.agentContext.create({ data: { workspaceId, ownerId: "owner", moduleId: entry.id, hash } });
      const token = "author-offline-run", expires = new Date(Date.now() + 120_000);
      const run = await db.run.create({ data: { workspaceId, sessionId: session.id, lane: "foreground", trigger: "message", status: "running", provider: "offline-fixture", tokenHash: createHash("sha256").update(token).digest("hex"), cwd: root, prompt: "No model execution", deadlineAt: expires, leaseUntil: expires } });
      await db.agentRunAdmission.create({ data: { runId: run.id, moduleId: entry.id, hash: session.hash, targets: targets.map(target => ({ target, moduleId: author.id })), attachments: [] } });
      const tools = createTools(runtime.ports);
      const request = (tool: string, args: unknown, capability = token) =>
        tools.call(capability, `m_author_${tool}`, args, { timeoutSeconds: 10 });
      return { entry, run, request };
    }
    const owner = { ...kernelOrigin(workspaceId), caller: { kind: "owner" as const, via: null } };
    const call = async (target: string, args: Record<string, unknown>, key?: string) =>
      (await callSync(runtime.ports, owner, target, args, { key, timeoutMs: 15_000 })).output;
    const settleBuilds = async () => {
      await runtime.tickOnce();
      await runtime.service.tick.settled();
    };
    const sweep = (days: number) => collectStore(runtime.ports, new Date(runtime.ports.now().getTime() + days * 86_400_000));
    return { db, author, fileCaller, call, settleBuilds, sweep, content: join(root, "platform/content", author.id, ".chrona-resources/workspace"), root, close };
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
    await success(request("list", { path: "" }), { path: "", entries: [] });
    await success(request("list", { path: "." }), { path: "", entries: [] });
    await failure(request("list", { path: "packages" }), "not_found");
    await failure(request("read", { path: "sources/missing/index.ts" }), "not_found");
    await failure(request("list", { path: "../outside" }), "invalid");
    await failure(request("read", { path: "" }), "invalid");
    await failure(request("write", { path: "", content: "no" }), "invalid");
    await failure(request("submit_admitted", {}), "forbidden");
    await success(request("write", { path: "sources/work/index.ts", content: "explicit offline material" }), { path: "sources/work/index.ts", size: 25 });
    await success(request("list", { path: "sources/work" }), { path: "sources/work", entries: [{ name: "index.ts", kind: "file" }] });
    // ENOTDIR remains a sanitized failure; source_io must never cross the SDK wire.
    const ioFailure = await failure(request("read", { path: "sources/work/index.ts/child" }), "failed");
    expect(JSON.stringify(ioFailure)).not.toContain(f.root);
    // Root only reveals the two public namespaces, never other private content.
    await writeFile(join(f.content, "private-state.json"), "private");
    await success(request("list", { path: "" }), { path: "", entries: [{ name: "sources", kind: "directory" }] });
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
const missingProgram = "chrona-author-fixture-missing-program";
const originalData = "original fixture data\n";
const v1Artifact = Buffer.from([0, 255, 128, 1]);
const v2Artifact = Buffer.from([0, 255, 128, 2]);
const declaration = Buffer.from('{ "schema": 1, "points": [], "rationale": "Inspect only reads private fixture state." }\n');
const inventory = Buffer.from('{\n  "schema": 1,\n  "points": []\n}\n');

function git(workspace: string, ...args: string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: workspace,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
  expect(exitCode, stderr.toString()).toBe(0);
  return stdout.toString();
}

test("[AUTHOR-021] submit a generated declaration project from its exact Git commit and run the approved tool", async () => {
  const f = await fixture();
  try {
    const name = "fixture-tool", dir = join(f.root, name);
    await f.call("author.template", { name, description: "Echo input", to: dir });
    git(dir, "init", "--quiet", "--template=");
    git(dir, "add", ".");
    git(dir, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Template");
    const commit = git(dir, "rev-parse", "HEAD").trim();
    await writeFile(join(dir, "index.ts"), 'throw Error("uncommitted")');
    const sent = candidateReceiptSchema.parse(await f.call("author.submit", {
      item: { name, dir, commit, intent: { changes: ["Install the generated tool"] } },
    }));
    await f.settleBuilds();
    const receipt = candidateReceiptSchema.parse(await f.call("author.receipt", { receiptId: sent.receiptId }));
    expect(receipt).toMatchObject({ state: "pending_approval", member: { sourceCommit: commit, selected: false } });
    await f.call("approvals.resolve", { approval: receipt.approvalId, decision: "approve" }, "approve-template");
    expect(await f.call(name + ".execute", { input: "approved" })).toEqual({ json: JSON.stringify({ input: "approved" }) });
  } finally { await f.close(); }
}, 30000);

async function releaseWorkspace(root: string, revision: "initial" | "missing" | "interrupted" | "upgraded") {
  const from = join(root, revision);
  await mkdir(join(from, "bin"), { recursive: true });
  const migrates = revision === "interrupted" || revision === "upgraded";
  const assets = revision === "initial" ? v1Artifact : v2Artifact;
  const manifest = { manifestVersion: 1, version: "0.1.0", name: app, entry: "index.ts", effects: [],
    ...(revision === "missing" ? { packages: [missingProgram] } : {}),
    data: migrates ? { schema: 2, migrate: "migrate.ts" } : { schema: 1 },
    tools: [{ name: "inspect", description: "Read current fixture state and exact artifact", visibility: ["owner"],
      parameters: { type: "object", properties: {}, required: [] },
      output: { type: "object", properties: { hash: { type: "string" }, data: { type: "string" }, artifact: { type: "array", items: { type: "integer" } } },
        required: ["hash", "data", "artifact"], additionalProperties: false } }] };
  const plan = await readFile(new URL("../test-fixtures/delivery-plan.md", import.meta.url));
  const entry = await readFile(new URL("../test-fixtures/inspect.ts", import.meta.url));
  await Promise.all([
    writeFile(join(from, "module.json"), JSON.stringify(manifest)), writeFile(join(from, "index.ts"), entry),
    writeFile(join(from, ".gitignore"), "bin/\n"), writeFile(join(from, "PLAN.md"), plan),
    writeFile(join(from, "observation-declarations.json"), declaration), writeFile(join(from, "bin/payload"), assets),
  ]);
  await chmod(join(from, "bin/payload"), 0o751);
  if (migrates) {
    await writeFile(join(from, "migrate.ts"), `
import { join } from "node:path";
import { runMigration } from "chrona/storage";
await runMigration(1, 2, async directory => {
  const path = join(directory, "state");
  if (await Bun.file(path).text() !== ${JSON.stringify(originalData)}) throw new Error("Unexpected migration input");
  await Bun.write(path, ${JSON.stringify(revision === "interrupted" ? "partial data\n" : "migrated data\n")});
  ${revision === "interrupted" ? 'console.error("fixture migration interrupted after a write"); process.exit(73);' : ''}
});
`);
  }
  return { from, plan, source: ["module.json", "index.ts", ".gitignore", "PLAN.md", "observation-declarations.json", ...(migrates ? ["migrate.ts"] : [])],
    artifacts: [{ path: "bin/payload", executable: true }], build: { commands: [], toolchain: "bun", target: "offline-fixture" } };
}

test("Author stages exact Git workspace bytes, replays fixed receipts, and preserves app data across native lifecycle", async () => {
  const f = await fixture();
  try {
    const author = (tool: string, args: Record<string, unknown>) => f.call(`author.${tool}`, args);
    const receipt = async (selector: Record<string, string>) => candidateReceiptSchema.parse(await author("receipt", selector));
    const inspect = () => f.call(`${app}.inspect`, {});
    // A successful activation can return before the old generation finishes retiring.
    const inspectAfterRetirement = async () => {
      const deadline = performance.now() + 5000;
      while (true) {
        try { return await inspect(); }
        catch (error) {
          if (performance.now() >= deadline || !error || typeof error !== "object" || !("reason" in error) || error.reason !== "not_dispatched") throw error;
          await Bun.sleep(25);
        }
      }
    };
    const decide = (approval: string) => f.call("approvals.resolve", { approval, decision: "approve" }, `approve-${approval}`);
    const material = await releaseWorkspace(f.root, "initial");
    git(material.from, "init", "--quiet", "--template=");
    expect(git(material.from, "check-ignore", "bin/payload")).toBe("bin/payload\n");
    const { plan, ...selection } = material;
    const intent = { changes: ["Publish the exact fixture release"], preserves: ["Keep application data"] };
    const initial = await author("stage", { input: { name: app, from: "sources/initial", to: "packages/initial", requestKey: "initial-admission",
      provenance: { kind: "local", label: "Offline Git workspace" }, material: selection } }) as { dir: string; materialDigest: string;
        admissionId: string; admission: { admissionId: string }; receipt: unknown };
    const staged = join(f.content, initial.dir);
    expect(initial.receipt).toEqual({ name: app, dir: "packages/initial/source", materialDigest: initial.materialDigest, admission: initial.admission });
    expect(initial.admission.admissionId).toBe(initial.admissionId);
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
    await writeFile(join(material.from, "bin/payload"), v2Artifact);
    const item = { name: app, dir: initial.dir, intent, materialDigest: initial.materialDigest };
    const submit = { admissionId: initial.admissionId, requestKey: "initial-submit", item };
    // The first caller discards its reply and reconciles the original key.
    await author("submit-admitted", submit);
    await f.settleBuilds();
    const pending = await receipt({ requestKey: submit.requestKey });
    expect(pending).toMatchObject({ admissionId: initial.admissionId, requestKey: submit.requestKey,
      submitter: { moduleId: f.author.id, hash: f.author.activeHash }, state: "pending_approval",
      member: { name: app, hash: initial.materialDigest, materialDigest: initial.materialDigest, expectedActiveHash: null, selected: false } });
    const approvalId = pending.approvalId!;
    const { items: approvals } = await f.call("approvals.list", {}) as { items: { id: string; preview: string }[] };
    expect(approvals).toEqual([expect.objectContaining({ id: approvalId, action: "activate_module", status: "open", moduleId: pending.member.moduleId,
      preview: expect.stringContaining(initial.materialDigest) })]);
    expect(await receipt({ receiptId: pending.receiptId })).toEqual(pending);
    expect(await receipt({ admissionId: pending.admissionId, requestKey: pending.requestKey })).toEqual(pending);
    await expect(receipt({ admissionId: pending.admissionId, requestKey: "different-key" })).rejects.toMatchObject({ code: "conflict" });
    await expect(receipt({ requestKey: "different-key" })).rejects.toMatchObject({ code: "not_found" });
    expect(await decide(approvalId)).toMatchObject({ id: approvalId, status: "approved" });
    const selected = await receipt({ receiptId: pending.receiptId });
    expect(selected).toEqual({ ...pending, state: "approved", member: { ...pending.member, status: "approved", selected: true } });
    await rm(staged, { recursive: true });
    const replay = candidateReceiptSchema.parse(await author("submit-admitted", submit));
    expect(replay).toMatchObject({ receiptId: selected.receiptId, member: { versionId: selected.member.versionId } });
    await expect(author("submit-admitted", { ...submit, item: { ...item, materialDigest: "0".repeat(64) } }))
      .rejects.toMatchObject({ code: "conflict" });

    const { moduleId, hash } = selected.member;
    const live = join(f.root, "platform/data", moduleId);
    await mkdir(live, { recursive: true });
    await writeFile(join(live, "state"), originalData);
    const baseline = { hash, data: originalData, artifact: [...v1Artifact] };
    expect(await inspect()).toEqual(baseline);
    expect(await author("source", { input: { name: app, requestKey: "baseline-source", moduleId, hash, to: "sources/baseline" } }))
      .toMatchObject({ moduleId, hash, materialDigest: initial.materialDigest });
    const checkout = await author("checkout", { moduleId, hash, to: "sources/mail-review" });
    expect(checkout).toMatchObject({ moduleId, hash, materialDigest: initial.materialDigest });
    expect(checkout).not.toHaveProperty("workspace");
    expect(await readFile(join(f.content, "sources/mail-review/bin/payload"))).toEqual(v1Artifact);
    const restored = join(f.content, "sources/baseline");
    expect(await readFile(join(restored, "PLAN.md"))).toEqual(plan);
    expect(await readFile(join(restored, "bin/payload"))).toEqual(v1Artifact);
    expect((await stat(join(restored, "bin/payload"))).mode & 0o777).toBe(0o755);

    const submitUpgrade = async (revision: "missing" | "interrupted") => {
      const { plan: _plan, ...material } = await releaseWorkspace(f.root, revision);
      const result = await author("submit", { item: { name: app, dir: `sources/${revision}`, intent }, material });
      expect(result, JSON.stringify(result)).toHaveProperty("receiptId");
      const sent = candidateReceiptSchema.parse(result);
      const materialDigest = moduleMaterialDigest(await snapshotModuleMaterial(f.content, `sources/${revision}`));
      await f.settleBuilds();
      const checked = await receipt({ requestKey: sent.requestKey });
      expect(checked).toMatchObject({ receiptId: sent.receiptId, member: { moduleId, hash: materialDigest,
        materialDigest, expectedActiveHash: hash, selected: false } });
      return checked;
    };
    const missing = await submitUpgrade("missing");
    expect(missing).toMatchObject({ state: "rejected", approvalId: null, member: { status: "rejected", selected: false } });
    expect(await f.call("modules.list", { name: app, detail: true })).toMatchObject({ items: [{ versions: expect.arrayContaining([
      expect.objectContaining({ hash: missing.member.hash, errors: [expect.stringContaining(`Missing system programs: ${missingProgram}`)] }),
    ]) }] });
    expect(await inspect()).toEqual(baseline);

    const interrupted = await submitUpgrade("interrupted");
    expect(interrupted.state).toBe("pending_approval");
    expect(await inspect()).toEqual(baseline);
    expect(await decide(interrupted.approvalId!)).toMatchObject({ id: interrupted.approvalId, status: "approved" });
    expect(await receipt({ receiptId: interrupted.receiptId })).toMatchObject({ state: "rejected", member: { selected: false } });
    expect(await f.call("modules.list", { name: app, detail: true })).toMatchObject({ items: [{ versions: expect.arrayContaining([
      expect.objectContaining({ hash: interrupted.member.hash, errors: [expect.stringContaining("fixture migration interrupted after a write")] }),
    ]) }] });
    expect(await inspectAfterRetirement()).toEqual(baseline);

    const { plan: _plan, ...upgradeMaterial } = await releaseWorkspace(f.root, "upgraded");
    const upgradeItem = { name: app, dir: "sources/upgraded", intent };
    const sent = candidateReceiptSchema.parse(await author("submit", { item: upgradeItem, material: {
      ...upgradeMaterial, source: upgradeMaterial.source.filter(path => path !== "PLAN.md" && path !== "observation-declarations.json"),
    } }));
    const upgradeFiles = await snapshotModuleMaterial(f.content, upgradeItem.dir);
    expect(upgradeFiles.map(file => file.path)).not.toContain("observation-points.json");
    const upgradeDigest = moduleMaterialDigest(upgradeFiles);
    await f.settleBuilds();
    const upgrade = await receipt({ requestKey: sent.requestKey });
    expect(upgrade).toMatchObject({ receiptId: sent.receiptId, state: "pending_approval", member: {
      moduleId, hash: upgradeDigest, materialDigest: upgradeDigest, expectedActiveHash: hash, selected: false,
    } });
    // Compare against expired rejected versions so protection is exercised by a sweep that actually removes material.
    expect(await f.sweep(31)).toMatchObject({ versionsRemoved: 2, indexesRemoved: 2 });
    expect(await receipt({ receiptId: upgrade.receiptId })).toEqual(upgrade);
    expect(await receipt({ receiptId: interrupted.receiptId })).toMatchObject({ state: "rejected", member: { hash: interrupted.member.hash, selected: false } });
    expect(await inspect()).toEqual(baseline);
    expect(await decide(upgrade.approvalId!)).toMatchObject({ id: upgrade.approvalId, status: "approved" });
    expect(await receipt({ receiptId: upgrade.receiptId })).toMatchObject({ state: "approved", member: { selected: true } });
    expect(await inspectAfterRetirement()).toEqual({ hash: upgrade.member.hash, data: "migrated data\n", artifact: [...v2Artifact] });

    await failure(f.call("modules.rollback", { moduleId, hash, reason: "Restore original data" }, "restore-release"), "not_found");
    expect(await inspectAfterRetirement()).toEqual({ hash: upgrade.member.hash, data: "migrated data\n", artifact: [...v2Artifact] });
    const removal = lifecycleOperationSchema.parse(await f.call("modules.remove", { moduleId, reason: "Remove the offline fixture" }, "remove-release"));
    expect(removal).toMatchObject({ status: "done", moduleId });
    expect(await f.call("modules.operation", { operationId: removal.operationId })).toMatchObject({ status: "done", moduleId, result: { status: "removed" } });
    expect(await f.db.module.findUniqueOrThrow({ where: { id: moduleId } })).toMatchObject({ status: "paused", activeHash: null });
    expect(await receipt({ receiptId: pending.receiptId })).toMatchObject({ state: "approved", member: { hash, selected: false } });
    expect(await readFile(join(live, "state"), "utf8")).toBe("migrated data\n");
  } finally { await f.close(); }
}, 60_000);

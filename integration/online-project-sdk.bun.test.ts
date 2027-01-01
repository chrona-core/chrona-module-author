import { expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { moduleManifestSchema } from "../../Chrona/packages/contracts/src/steward";
import { createSqliteAdapter } from "../../Chrona/packages/db/src/db";
import { ensureSqliteDatabase } from "../../Chrona/packages/db/src/sqlite-migrations";
import { PrismaClient } from "../../Chrona/packages/db/src/generated/prisma/client";
import { moduleProtocol } from "../../Chrona/packages/kernel/src/__testing__/module-protocol.fixture";
import { selectTestVersion } from "../../Chrona/packages/kernel/src/__testing__/module-release-test-fixture";
import { snapshotModuleMaterial, storeVersionMaterial, moduleMaterialDigest } from "../../Chrona/packages/kernel/src/modules/module-artifacts";
import { checkoutModule } from "../../Chrona/packages/kernel/src/modules/module-files";
import { callSync, kernelOrigin } from "../../Chrona/packages/kernel/src/modules/module-calls";
import { createStewardRuntime } from "../../Chrona/apps/server/src/steward-runtime";
import { generationPreview } from "../../Chrona/packages/kernel/src/modules/generation-preview";
import { resolvePlan } from "../../Chrona/apps/cli/src/config";
import * as builder from "../../Chrona/packages/host/src/runtime/build-package";
import * as compiler from "../../Chrona/packages/host/src/runtime/build-declaration";
import { runAdmin } from "../../Chrona/apps/cli/src/admin";
import { attachProjectSdk } from "../../Chrona/apps/cli/src/online-project-sdk";
import { bundleSdkProtobuf } from "../../Chrona/scripts/build/bundle-sdk-protobuf";
import { git } from "../git-import";

const release = process.env.CHRONA_TEST_RELEASE, web = process.env.CHRONA_TEST_WEB_PACKAGE;

test.skipIf(!release || !web)("[HOST-053] [AUTHOR-024] live Author uses a single locally approved SDK operation, never an ambient target", async () => {
  const root = await mkdtemp(join(tmpdir(), "chrona-online-sdk-")), workspaceId = "ws_default";
  const databaseUrl = `file:${join(root, "chrona.db")}`, platform = join(root, "platform");
  ensureSqliteDatabase({ databaseUrl });
  const db = new PrismaClient({ adapter: createSqliteAdapter(databaseUrl) });
  const resources = process.env.CHRONA_RESOURCE_DIR, helper = process.env.CHRONA_PROCESS_HELPER;
  const core = join(import.meta.dir, "../../Chrona"), sdk = join(root, "module-sdk");
  await cp(join(core, "packages/app-sdk"), sdk, { recursive: true });
  bundleSdkProtobuf(join(sdk, "protobuf.ts"));
  process.env.CHRONA_RESOURCE_DIR = root;
  process.env.CHRONA_PROCESS_HELPER ??= join(core, `packages/process/bin/${process.platform}-${process.arch}/chrona-process-guardian`);
  const declarations = spyOn(compiler, "buildDeclaration"), builds = spyOn(builder, "buildPackage");
  const runtime = createStewardRuntime(db, { dataDir: root }), { ports } = runtime;
  ports.configDir = join(root, "config");
  attachProjectSdk(ports);
  const admin = (command: Parameters<typeof runAdmin>[0], ...args: string[]) => runAdmin(command, args,
    { dataDir: root, configDir: ports.configDir, databaseUrl, quiet: true });
  async function select(path: string) {
    const files = await snapshotModuleMaterial(dirname(path), basename(path), { verifyTree: true });
    const hash = await storeVersionMaterial(platform, files);
    await checkoutModule(platform, `store/${hash}`, files);
    const manifest = moduleManifestSchema.parse(JSON.parse(await readFile(join(path, "module.json"), "utf8")));
    const { id: moduleId } = await db.module.create({ data: { name: manifest.name, workspaceId, status: "paused", dataSchema: manifest.data.schema } });
    await db.moduleVersion.create({ data: { moduleId, hash, manifest, source: "user", status: "approved", intent: {}, report: {} } });
    await selectTestVersion(ports, moduleId, hash);
    return { moduleId, hash };
  }
  try {
    await db.workspace.create({ data: { id: workspaceId, name: "Isolated SDK" } });
    const receiver = await select(join(release!, "author")), provider = await select(web!);
    const row = await db.module.create({ data: { name: "store", workspaceId, status: "paused", dataSchema: 1 } });
    const protocol = moduleProtocol("store", `
      service Tools { rpc Build(Request) returns (Reply); }
      message Request { string repository = 1; string commit = 2; string output = 3; optional string approval = 4; }
      message Reply { string name = 1; string digest = 2; }
    `);
    const manifest = protocol.manifest({ name: "store", version: "1.0.0", entry: "index.ts", keepAlive: true,
      effects: [], uses: ["author.build"], tools: [{ name: "build", description: "Fixture Store request", method: protocol.method("Build") }] });
    const hash = await protocol.install(ports, row, manifest, "store", `
      import { applicationCall, on } from "chrona";
      on("tool", async ({ args: { approval, ...args } }) => ({
        result: await applicationCall("author.build", args, approval ? { key: approval } : {})
      }));
    `);
    const store = { moduleId: row.id, hash };
    const { publicationId } = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    const name = "reading-list", target = { publicationId };
    const owner = { ...kernelOrigin(workspaceId), caller: { kind: "owner" as const, via: null } };
    const grant = async (tool: string, args: object, extra: object = {}) => {
      const request = { receiver, caller: tool === "build" ? store : "owner", tool, args, consumer: name, providers: ["web"], target, ...extra };
      const { id } = await admin("request-sdk", JSON.stringify(request)) as { id: string };
      await admin("approve", id);
      return id;
    };
    const template = (to: string) => ({ name, description: "Notes", variant: "page", to: join(root, to) });
    const prepare = async (args: ReturnType<typeof template>, key?: string) => {
      const output = key ? await admin("prepare-sdk", key, JSON.stringify(args)) : (await callSync(ports, owner, "author.template", args)).output;
      return (output as { next: string[] }).next.join(" ");
    };
    const missing = template("missing");
    await expect(grant("template", missing, { target: {} })).rejects.toThrow();
    expect(await prepare(missing)).toContain("Project preserved");
    expect(existsSync(join(missing.to, "module.config.ts"))).toBeTrue();
    expect(existsSync(join(missing.to, ".chrona/sdk.json"))).toBeFalse();
    const args = template("project"), key = await grant("template", args);
    await expect(prepare(template("unapproved"), key)).rejects.toThrow();
    expect(existsSync(join(root, "unapproved"))).toBeFalse();
    expect(await prepare(args, key)).toContain("Prepared web declarations");
    const prepared = await Bun.file(join(args.to, ".chrona/sdk.json")).json();
    expect(prepared.binding).toEqual({ publicationId, providers: { web: { ...provider, digest: provider.hash } } });
    expect(JSON.stringify(prepared)).not.toContain(platform);
    expect(await prepare(args, key)).toContain("Prepared web declarations");
    const config = join(ports.configDir, "chrona.config.ts");
    const source = `export default {modules:{author:{hash:'${receiver.hash}'},web:{hash:'${provider.hash}'},store:{hash:'${hash}'}}};`;
    await Bun.write(config, source);
    const { plan } = await resolvePlan(ports.configDir, {}, await generationPreview(ports, workspaceId, "catalog"));
    const planned = template("planned"), planTarget = { target: { planId: plan.planId } };
    expect(await prepare(planned, await grant("template", planned, planTarget))).toContain("Prepared web declarations");
    expect((await Bun.file(join(planned.to, ".chrona/sdk.json")).json()).binding.planId).toBe(plan.planId);
    await writeFile(config, source + "\n// revised");
    const repository = args.to;
    await git(repository, ["init", "--template="]);
    await git(repository, ["add", "."]);
    await git(repository, ["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-m", "Fixture"]);
    const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: repository }).stdout.toString().trim();
    await writeFile(join(repository, "module.config.ts"), "throw Error('not committed')");
    const build = (output: string) => ({ repository, commit, output: join(root, output) });
    const invoke = (args: ReturnType<typeof build>, approval?: string, host = ports) =>
      callSync(host, owner, "store.build", approval ? { ...args, approval } : args);
    for (const failure of ["missing-key", "wrong-target", "stale-plan", "expired", "revoked", "wrong-output"]) {
      const input = build(failure);
      const extra = failure === "wrong-target" ? { target: { publicationId: "not-this-release" } }
        : failure === "stale-plan" ? planTarget
        : failure === "expired" ? { expiresAt: new Date(0).toISOString() } : {};
      const id = failure === "missing-key" ? undefined : await grant("build", failure === "wrong-output" ? build("other") : input, extra);
      if (failure === "revoked") await admin("revoke-sdk", id!);
      await expect(invoke(input, id)).rejects.toThrow();
      expect(existsSync(input.output)).toBeFalse();
    }
    expect(declarations).toHaveBeenCalledTimes(0);
    expect(builds).toHaveBeenCalledTimes(0);
    const input = build("package"), id = await grant("build", input);
    await expect(admin("prepare-sdk", id, JSON.stringify(input))).rejects.toThrow();
    await expect(callSync(ports, owner, "author.build", input, { key: id })).rejects.toThrow();
    const built = await invoke(input, id);
    const files = await snapshotModuleMaterial(root, "package", { verifyTree: true });
    expect(built.output).toEqual({ name, digest: moduleMaterialDigest(files) });
    const record = await Bun.file(join(input.output, "chrona-material.json")).json();
    expect(record.build.sdk.imports.web).toMatchObject({ ...prepared.imports.web, unverified: false });
    await rename(input.output, join(root, "verified"));
    expect((await invoke(input, id)).output).toEqual(built.output);
    await runtime.stop();
    const reopened = new PrismaClient({ adapter: createSqliteAdapter(databaseUrl) });
    const restarted = createStewardRuntime(reopened, { dataDir: root });
    attachProjectSdk(restarted.ports);
    try {
      expect((await invoke(input, id, restarted.ports)).output).toEqual(built.output);
    } finally { await restarted.stop(); await reopened.$disconnect(); }
    expect(declarations).toHaveBeenCalledTimes(1);
    expect(builds).toHaveBeenCalledTimes(1);
    expect(existsSync(input.output)).toBeFalse();
    expect(await db.moduleInvocation.count({ where: { targetModuleId: receiver.moduleId, tool: "build", status: "succeeded" } })).toBe(1);
    expect(await readFile(join(repository, "module.config.ts"), "utf8")).toContain("not committed");
  } finally {
    declarations.mockRestore(); builds.mockRestore();
    if (resources === undefined) delete process.env.CHRONA_RESOURCE_DIR; else process.env.CHRONA_RESOURCE_DIR = resources;
    if (helper === undefined) delete process.env.CHRONA_PROCESS_HELPER;
    await runtime.stop(); await db.$disconnect(); await rm(root, { recursive: true, force: true });
  }
}, 120_000);

import { expect, spyOn, test } from "bun:test";
import * as childProcess from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildGit } from "../build-git";
import { createSourceFiles } from "../files";
import { git, importGitCommit } from "../git-import";
import { MATERIAL_RECORD, parseMaterialRecord } from "../material";
import { previewTools } from "../templates/page/preview-tools";
import { moduleTemplate } from "../template";
import { checkMaterial, validateSnapshot } from "../validate";

const input = { name: "offline-tool", description: "Check the tool starter" };
async function withStarter(run: (source: string, commit: string, release: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "chrona-starter-"));
  try {
    const source = join(root, "source"), release = join(root, "release"), content = join(root, "content");
    await mkdir(content);
    await createSourceFiles(content).writeTemplate(source, moduleTemplate(input).files);
    await git(source, ["init", "--template="]);
    await git(source, ["add", "."]);
    await git(source, ["-c", "user.name=Author test", "-c", "user.email=author@example.invalid", "commit", "-m", "Starter"]);
    const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: source }).stdout.toString().trim();
    await writeFile(join(source, "module.config.ts"), "throw Error('Uncommitted config');");
    await run(source, commit, release);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test.skipIf(!process.env.CHRONA_PROTO_GENERATOR)("[SDK-080] detached starter reproduces its generated contracts with locked dependencies", () =>
  withStarter(async (source, commit, checkout) => {
    const generator = process.env.CHRONA_PROTO_GENERATOR;
    if (!generator) throw Error("Set CHRONA_PROTO_GENERATOR to the Chrona generator executable.");
    const repo = join(checkout, "..", "repo");
    await mkdir(repo);
    await mkdir(checkout);
    await importGitCommit(repo, source, commit);
    await git(repo, [`--work-tree=${checkout}`, "checkout", "--force", commit, "--", "."]);
    for (const file of moduleTemplate(input).files) {
      expect((await readFile(join(checkout, file.path))).toString(file.encoding)).toBe(file.content);
    }
    for (const cmd of [
      [generator, "--input", "proto", "--out", "generated", "--check"],
      [process.execPath, "install", "--frozen-lockfile", "--ignore-scripts"],
      [process.execPath, "--no-install", "-e", `import {EchoService} from './generated/ts/chrona/starter/v1/echo_pb';
        if (EchoService.typeName !== 'chrona.starter.v1.EchoService' || EchoService.method.execute.name !== 'Execute') throw Error('Unexpected RPC');`],
    ]) {
      const out = Bun.spawnSync(cmd, { cwd: checkout });
      expect(out.exitCode, out.stderr.toString()).toBe(0);
    }
  }), 120_000);

test("[AUTHOR-024] detached Git prepare and build have no implicit command deadline", () =>
  withStarter(async (source, commit, output) => {
    const cli = join(source, "fixture-cli.ts"), previous = process.env.CHRONA_PACKAGE_CLI;
    const config = moduleTemplate(input).files.find(file => file.path === "module.config.ts")!;
    await writeFile(cli, `
      const [, , , phase, dir] = process.argv;
      if (await Bun.file(dir + "/module.config.ts").text() !== ${JSON.stringify(config.content)}) process.exit(2);
      if (phase === "build") process.exit(1);
    `);
    const spawn = spyOn(childProcess, "spawn");
    try {
      process.env.CHRONA_PACKAGE_CLI = cli;
      await expect(buildGit(source, commit, output, async () => ({}))).rejects.toMatchObject({
        code: "failed", message: expect.stringContaining("Package build failed (exit 1)"),
      });
      const commands = spawn.mock.calls.filter(([, args]) => Array.isArray(args) && args[0] === cli);
      expect(commands).toHaveLength(2);
      for (const [, , options] of commands) expect(options).not.toHaveProperty("timeout");
    } finally {
      spawn.mockRestore();
      if (previous === undefined) delete process.env.CHRONA_PACKAGE_CLI;
      else process.env.CHRONA_PACKAGE_CLI = previous;
    }
  }));

// Run with the packaged SDK loader. No import of a kernel, CLI implementation or workspace package.
const hasOfflinePackageRuntime = Boolean(process.env.CHRONA_PACKAGE_CLI && process.env.CHRONA_SDK);
test.skipIf(!hasOfflinePackageRuntime)("[SDK-083] [SDK-084] [AUTHOR-023] detached starter builds and validates with the offline SDK", () =>
  withStarter(async (source, commit, release) => {
    const built = await buildGit(source, commit, release, async target => {
      expect(target).toBe("web.catalog");
      return {};
    });
    expect(built.name).toBe(input.name);
    const raw = await Bun.file(join(release, "module.json")).json();
    const record = parseMaterialRecord(await readFile(join(release, MATERIAL_RECORD)));
    const material = await Promise.all([MATERIAL_RECORD, ...record.source, ...record.artifacts.map(item => item.path)]
      .map(async path => ({ path, bytes: await readFile(join(release, path)), executable: Boolean((await lstat(join(release, path))).mode & 0o111) })));
    const files = new Map(material.filter(file => file.path.startsWith("contracts/protobuf/")).map(file => [file.path, file.bytes]));
    const packageFiles = {
      id: raw.protobuf.id,
      entries: () => [...files.keys()],
      read: (path: string) => {
        const bytes = files.get(path);
        if (!bytes) throw Error(`Missing Protobuf material entry: ${path}`);
        return new Uint8Array(bytes);
      },
    };
    const { parseModuleManifest } = await import("chrona/protobuf");
    const { manifest, contracts } = parseModuleManifest(raw, packageFiles);
    expect(manifest).toMatchObject({ manifestVersion: 2, name: input.name,
      protobuf: { methods: { execute: "chrona.starter.v1.EchoService/Execute" } },
      tools: [{ name: "execute", description: expect.stringContaining("Echo the exact input text."), readOnly: true, idempotent: true }] });
    expect(Object.keys(raw.protobuf).filter(key => !["id", "sha256", "methods", "formatVersion"].includes(key))).toEqual([]);
    expect(raw.tools[0]).toHaveProperty("method", "chrona.starter.v1.EchoService/Execute");
    for (const key of ["parameters", "output"]) expect(raw.tools[0]).not.toHaveProperty(key);
    const rpc = contracts!.method(manifest.protobuf!.methods.execute!);
    const preview = await previewTools(join(release, "module.json"));
    const prefix = `contracts/protobuf/${manifest.protobuf!.id}/`;
    for (const path of ["descriptor.bin", ...[rpc.input, rpc.output].map(type => `schema/${type.typeName}.jsonschema.strict.bundle.json`)]) {
      expect(files.get(prefix + path)).toEqual(await readFile(join(source, "generated", path)));
    }
    const schema = (name: string) => JSON.parse(files.get(`${prefix}schema/${name}.jsonschema.strict.bundle.json`)!.toString("utf8"));
    expect(preview.tools[0]!.inputSchema).toEqual(schema(rpc.input.typeName));
    expect(preview.tools[0]!.outputSchema).toEqual(schema(rpc.output.typeName));
    expect(() => preview.tools[0]!.rpc!.input.fromJson({ extra: true })).toThrow();
    expect(rpc.input.toJson(rpc.input.fromJson({ input: "" }))).toEqual({ input: "" });
    for (const invalid of [{}, { input: 0 }, { input: "", extra: 1 }]) expect(() => rpc.input.fromJson(invalid)).toThrow();
    expect(() => rpc.output.fromJson({})).toThrow();
    const report = await validateSnapshot(material, { path: "sources/offline-tool", runTests: true }, { expectedMaterialDigest: built.digest });
    expect(report, JSON.stringify(report).slice(0, 2000)).toMatchObject({ ok: true, tests: { ran: true, ok: true } });
    for (const invalid of [
      { ...raw, protobuf: { ...raw.protobuf, sha256: "0".repeat(64) } },
      { ...raw, protobuf: { ...raw.protobuf, methods: { execute: "chrona.starter.v1.EchoService/Missing" } } },
      { ...raw, tools: [{ ...raw.tools[0], parameters: { type: "object" } }] },
    ]) {
      const altered = material.map(file => file.path === "module.json" ? { ...file, bytes: Buffer.from(JSON.stringify(invalid)) } : file);
      expect(checkMaterial(altered).checks).toContainEqual(expect.objectContaining({ name: "module.json", ok: false }));
    }
  }), 120_000);

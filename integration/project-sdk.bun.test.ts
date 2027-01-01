import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildGit } from "../build-git";
import { createSourceFiles } from "../files";
import { git } from "../git-import";
import { materialSummary, validateMaterial } from "../material";
import { authorTool, type AuthorContext } from "../workflow";
import { workspaceProviders, workspaceSdkNext } from "../workspace-sdk";
import { preparedBunInputs } from "../../Chrona/packages/host/src/runtime/bun-dependencies";

const owner = { kind: "owner" }, core = resolve(import.meta.dir, "../../Chrona");
const web = process.env.CHRONA_TEST_WEB_PACKAGE, digest = process.env.CHRONA_TEST_WEB_DIGEST;
const cache = process.env.CHRONA_TEST_BUILD_CACHE, cli = process.env.CHRONA_PACKAGE_CLI;
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "author-sdk-")), content = join(root, "content");
  await mkdir(content);
  const calls: string[] = [];
  const context: AuthorContext = { files: createSourceFiles(content), self: { moduleId: "author", hash: "a".repeat(64) },
    async call(target) {
      calls.push(target);
      if (target !== "workspace-local.calls") throw Error(`Unexpected call: ${target}`);
      return { declaration: "export interface ChronaCalls {}" };
    } };
  return { root, context, calls, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test("[AUTHOR-024] [HOST-053] new projects and inline recovery never query Web or install executable shims", async () => {
  const f = await fixture();
  try {
    for (const variant of ["tool", "page"]) {
      const input = { name: "notes", description: "Notes", variant }, to = join(f.root, variant);
      const before = f.calls.length;
      const inline = await authorTool(f.context, "template", input, owner) as { next: string[] };
      expect(f.calls.length).toBe(before);
      const written = await authorTool(f.context, "template", { ...input, to }, owner) as { next: string[] };
      const providers = variant === "page" ? ["web"] : [];
      expect(await workspaceProviders(to)).toEqual(providers);
      for (const line of workspaceSdkNext(providers)) {
        expect(inline.next).toContain(line);
        expect(written.next).toContain(line);
      }
      if (variant === "tool") expect(written.next.join(" ")).not.toMatch(/--sdk-package|web\.catalog/);
      for (const path of ["bunfig.toml", "tsconfig.json", ".chrona/preload.ts", ".chrona/web-ui/build-page.js"]) expect(existsSync(join(to, path))).toBeFalse();
    }
    expect(f.calls.every(target => target === "workspace-local.calls")).toBeTrue();
  } finally { await f.cleanup(); }
});

// Only explicitly supplied, isolated Web material and a frozen dependency cache. No current release lookup.
test.skipIf(!web || !digest || !cache || !cli)("[AUTHOR-024] [HOST-053] new page, delivery checkout and detached Git reproduce the same SDK evidence", async () => {
  const f = await fixture(), { context, root } = f;
  try {
    const name = "reading-list", to = join(root, "new"), workspace = join(root, "restored");
    const binding = `web@${digest}=${web}`;
    const created = await authorTool(context, "template", { name, description: "Notes", variant: "page", to }, owner) as { files: { path: string }[] };
    const files = context.files, project = await files.snapshotProject(to, created.files.map(file => file.path));
    const build = async (source: string, output: string) => {
      const run = (...args: string[]) => {
        const cmd = cli!.endsWith(".ts") ? [process.execPath, "--no-install", cli!] : [cli!];
        return Bun.spawnSync([...cmd, "package", ...args], { cwd: source });
      };
      await writeFile(join(source, "tsconfig.json"), "{}");
      await writeFile(join(source, "bunfig.toml"), "# local");
      const missing = run("sdk", ".");
      expect(missing.exitCode).not.toBe(0);
      expect(missing.stderr.toString()).toContain("Missing target SDK provider: web");
      expect(existsSync(join(source, ".chrona/sdk.json"))).toBeFalse();
      const sdk = run("sdk", ".", "--sdk-package", binding);
      expect(sdk.exitCode, sdk.stderr.toString()).toBe(0);
      expect(await readFile(join(source, "tsconfig.json"), "utf8")).toBe("{}");
      expect(await readFile(join(source, "bunfig.toml"), "utf8")).toBe("# local");
      const prepared = await Bun.file(join(source, ".chrona/sdk.json")).json();
      expect(prepared.imports.web).toMatchObject({ digest, runtime: { specifier: "@chrona/web-ui", externals: { react: { path: "runtime/react.js" } } } });
      const revision = Bun.spawnSync([process.execPath, "--revision"]).stdout.toString().trim();
      await cp(preparedBunInputs(source, cache, revision)!.path, join(source, "node_modules"), { recursive: true });
      const check = Bun.spawnSync([process.execPath, join(core, "node_modules/typescript/bin/tsc"), "-p", ".chrona/tsconfig.json"], { cwd: source });
      expect(check.exitCode, check.stdout.toString() + check.stderr.toString()).toBe(0);
      await rm(join(source, "node_modules"), { recursive: true });
      const args = ["build", ".", output, "--cache", cache!];
      const mismatch = run(...args, "--sdk-package", `web@${"0".repeat(64)}=${web}`);
      expect(mismatch.exitCode).not.toBe(0);
      expect(mismatch.stderr.toString()).toContain(`got ${digest}`);
      expect(existsSync(output)).toBeFalse();
      const built = run(...args, "--sdk-package", binding);
      expect(built.exitCode, built.stderr.toString()).toBe(0);
      const runtime = await files.snapshotRelease(output);
      expect(validateMaterial(runtime).record?.build.sdk?.imports.web).toMatchObject({ ...prepared.imports.web, unverified: false });
      return runtime;
    };
    const runtime = await build(to, join(root, "local"));
    const { materialDigest } = materialSummary(runtime), { materialDigest: projectDigest } = materialSummary(project);
    await files.stage("packages/notes", runtime, JSON.stringify({ name, materialDigest, projectDigest }), context.self, project);
    const baseline = { moduleId: "notes", hash: materialDigest, materialDigest };
    const checkout: AuthorContext = { ...context, async call(target, args) {
      if (target === "modules.describe") return { id: baseline.moduleId, name, activeHash: baseline.hash };
      if (target === "modules.admit") return { admissionId: "checkout-fixture" };
      if (target === "modules.source" && args.admissionId === "checkout-fixture") return baseline;
      return context.call(target, args);
    } };
    const restored = await authorTool(checkout, "checkout", { moduleId: baseline.moduleId, hash: baseline.hash, workspace }, owner) as { next: string[] };
    expect(restored.next).toEqual(expect.arrayContaining(workspaceSdkNext(["web"])));
    expect(materialSummary(await build(workspace, join(root, "rebuild"))).materialDigest).toBe(materialDigest);
    await git(workspace, ["init", "--template="]);
    await git(workspace, ["add", "--", ...project.map(file => file.path)]);
    await git(workspace, ["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-m", "Isolated page"]);
    const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: workspace }).stdout.toString().trim();
    await writeFile(join(workspace, "module.config.ts"), "throw Error('uncommitted')");
    const output = join(root, "git");
    await expect(buildGit(workspace, commit, output, context.call, "legacy")).rejects.toThrow("retired");
    await expect(buildGit(workspace, commit, output, context.call)).rejects.toThrow("no authorized host SDK");
    await expect(buildGit(workspace, commit, output, context.call, undefined, [`web@${"0".repeat(64)}=${web}`])).rejects.toThrow("Package build failed");
    expect(existsSync(output)).toBeFalse();
    expect(await buildGit(workspace, commit, output, context.call, undefined, [binding])).toEqual({ digest: materialDigest, name });
    expect(validateMaterial(await files.snapshotRelease(output)).record?.build.sdk).toEqual(validateMaterial(runtime).record?.build.sdk);
    expect(await readFile(join(workspace, "module.config.ts"), "utf8")).toContain("uncommitted");
  } finally { await f.cleanup(); }
}, 120_000);

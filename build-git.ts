import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { AuthorError } from "./contracts";
import { git, importGitCommit } from "./git-import";
import { createSourceFiles } from "./files";
import { materialSummary, validateMaterial } from "./material";
import { verifyBindings } from "./validate";
import { workspaceProviders } from "./workspace-sdk";
import type { AuthorContext } from "./workflow";

/** Build only a detached copy of the requested commit, never the contributor's worktree. */
export async function buildGit(repository: string, commit: string, output: string, _call: AuthorContext["call"], web?: string, sdkPackages: string[] = [], projectSdk?: AuthorContext["projectSdk"]) {
  if (web !== undefined) throw new AuthorError("invalid", "The retired web argument cannot select a target SDK.");
  if (!isAbsolute(repository) || !isAbsolute(output) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) {
    throw new AuthorError("invalid", "Expected absolute build paths and a full Git commit");
  }
  const temp = await mkdtemp(join(tmpdir(), "chrona-author-"));
  try {
    const source = join(temp, "source"), repo = join(temp, "repository"), cache = join(temp, "cache");
    await mkdir(source); await mkdir(repo);
    await importGitCommit(repo, repository, commit);
    await git(repo, [`--work-tree=${source}`, "checkout", "--force", commit, "--", "."]);
    // The standalone child inherits no target authority. Explicit offline packages are local inputs only.
    const providers = await workspaceProviders(source);
    if (providers.length && projectSdk) {
      if (sdkPackages.length) throw new AuthorError("invalid", "Cannot mix host and offline SDK inputs.");
      const built = await projectSdk(providers);
      const files = await createSourceFiles(temp).snapshotRelease(output);
      const { record } = validateMaterial(files);
      const { name } = verifyBindings(files), digest = materialSummary(files).materialDigest;
      const imports = record?.build.sdk?.imports;
      if (!built || typeof built !== "object" || !("digest" in built) || built.digest !== digest || !imports ||
          Object.keys(imports).length !== providers.length || providers.some(provider => !imports[provider]?.digest)) {
        throw new AuthorError("conflict", "Git build: host digest or build.sdk.imports mismatch; review the approved target.");
      }
      return { name, digest };
    }
    const command = process.env.CHRONA_PACKAGE_CLI;
    if (!command) throw new AuthorError("unavailable", "Chrona package builder unavailable");
    const selected = new Map<string, string>();
    for (const binding of sdkPackages) {
      const match = /^([a-z][a-z0-9-]*)@([a-f0-9]{64})=(.+)$/.exec(binding);
      if (!match || !isAbsolute(match[3]!) || !providers.includes(match[1]!) || selected.has(match[1]!)) {
        throw new AuthorError("invalid", "Expected one --sdk-package provider@sha256=absolute-directory per imported SDK.");
      }
      selected.set(match[1]!, match[2]!);
    }
    for (const provider of providers) if (!selected.has(provider)) {
      throw new AuthorError("unavailable", `Git build ${commit}: module.config.ts requires ${provider}; no authorized host SDK selection. Supply its approved package to an offline build with --sdk-package.`);
    }
    const cli = command.endsWith(".ts") ? [process.execPath, command] : [command];
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, CHRONA_PROCESS_HELPER: process.env.CHRONA_PROCESS_HELPER };
    const invoke = (args: string[]) => new Promise<void>((resolve, reject) => {
      const child = spawn(cli[0]!, [...cli.slice(1), "package", ...args, "--cache", cache], { cwd: temp, env, stdio: "ignore" });
      child.once("error", () => reject(new AuthorError("failed", `Could not start package ${args[0]}.`)));
      child.once("exit", (code: number | null) => {
        if (code === 0) return resolve();
        const target = [...selected].map(([name, digest]) => `${name}@${digest}`).join(", ");
        reject(new AuthorError("failed", `Package ${args[0]} failed (exit ${code}) for ${commit}. Check frozen inputs${target ? ` and the complete approved SDK package ${target}` : ""}.`));
      });
    });
    await invoke(["prepare", source]);
    await invoke(["build", source, output, ...sdkPackages.flatMap(binding => ["--sdk-package", binding])]);
    const files = await createSourceFiles(temp).snapshotRelease(output);
    const { record } = validateMaterial(files);
    const imports = record?.build.sdk?.imports;
    if (!imports || Object.keys(imports).length !== selected.size) throw new AuthorError("conflict", "Git build: unexpected build.sdk.imports; rebuild with the selected SDK packages.");
    for (const [provider, digest] of selected) {
      const actual = imports[provider]?.digest;
      if (actual !== digest) throw new AuthorError("conflict", `Git build: build.sdk.imports.${provider}.digest expected ${digest}, got ${actual}; reselect the approved package.`);
    }
    const { name } = verifyBindings(files);
    return { digest: materialSummary(files).materialDigest, name };
  } finally { await rm(temp, { recursive: true, force: true }); }
}

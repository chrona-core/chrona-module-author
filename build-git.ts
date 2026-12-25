import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { AuthorError } from "./contracts";
import { git, importGitCommit } from "./git-import";
import { MATERIAL_RECORD, materialSummary, parseMaterialRecord } from "./material";
import { resolveWebSdk } from "./workspace-sdk";
import type { AuthorContext } from "./workflow";

const run = promisify(execFile);

/** Build only a detached copy of the requested commit, never the contributor's worktree. */
export async function buildGit(repository: string, commit: string, output: string, call: AuthorContext["call"], web?: string) {
  if (!isAbsolute(repository) || !isAbsolute(output) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) {
    throw new AuthorError("invalid", "Expected absolute build paths and a full Git commit");
  }
  const command = process.env.CHRONA_PACKAGE_CLI;
  if (!command) throw new AuthorError("unavailable", "Chrona package builder unavailable");
  const temp = await mkdtemp(join(tmpdir(), "chrona-author-"));
  try {
    const source = join(temp, "source"), repo = join(temp, "repository"), cache = join(temp, "cache");
    await mkdir(source); await mkdir(repo);
    await importGitCommit(repo, repository, commit);
    await git(repo, [`--work-tree=${source}`, "checkout", "--force", commit, "--", "."]);
    const cli = command.endsWith(".ts") ? [process.execPath, command] : [command];
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, CHRONA_PROCESS_HELPER: process.env.CHRONA_PROCESS_HELPER };
    const invoke = (args: string[]) => run(cli[0]!, [...cli.slice(1), "package", ...args, "--cache", cache], { cwd: temp, env, timeout: 120_000 });
    await invoke(["prepare", source]);
    const args = ["build", source, output];
    const sdk = web ? (await call("modules.compatibility", { webSdk: web }) as { webSdk: string }).webSdk
      : (await resolveWebSdk(call))?.buildPageJs;
    if (sdk) {
      const path = join(temp, "build-page.js");
      await writeFile(path, sdk);
      args.push("--web-sdk", path);
    }
    await invoke(args);
    const record = parseMaterialRecord(await readFile(join(output, MATERIAL_RECORD)));
    const paths = [MATERIAL_RECORD, ...record.source, ...record.artifacts.map(file => file.path)];
    const files = await Promise.all(paths.map(async path => {
      const file = join(output, path);
      return { path, bytes: await readFile(file), executable: Boolean((await stat(file)).mode & 0o111) };
    }));
    return { digest: materialSummary(files).materialDigest, manifest: JSON.parse(await readFile(join(output, "module.json"), "utf8")) };
  } finally { await rm(temp, { recursive: true, force: true }); }
}

import { spawn } from "node:child_process";
import { AuthorError } from "./contracts";

const disabled = process.platform === "win32" ? "NUL" : "/dev/null";
const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TMPDIR|TMP|TEMP|LANG)$/i.test(key))),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: disabled,
  GIT_TERMINAL_PROMPT: "0",
  GIT_NO_LAZY_FETCH: "1",
};

export function git(directory: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["--no-replace-objects", "-c", `core.hooksPath=${disabled}`, "-c", "core.fsmonitor=false",
      "-c", "maintenance.auto=false", "-c", "protocol.allow=never", "-c", "protocol.file.allow=always",
      "-C", directory, ...args], { env: gitEnvironment, timeout: 30_000, stdio: "ignore" });
    child.once("error", (error: NodeJS.ErrnoException) => reject(error.code === "ENOENT"
      ? new AuthorError("not_found", "Git is required to import an external repository.")
      : new AuthorError("failed", "Could not start Git.")));
    child.once("exit", (code: number | null) => {
      if (code === 0) return resolve();
      console.error(JSON.stringify({ component: "author", event: "git.import_failed", operation: args[0], code, timedOut: child.killed }));
      if (child.killed) return reject(new AuthorError("unavailable", "Git import exceeded its 30s command deadline."));
      reject(args[0] === "fetch"
        ? new AuthorError("invalid", "Could not fetch the exact commit from the local Git repository. Check the commit and its complete history.")
        : new AuthorError("failed", "Could not prepare the Git import."));
    });
  });
}

/** Transfer only the selected commit and its reachable objects, independently of the source checkout. */
export async function importGitCommit(repository: string, from: string, commit: string) {
  await git(repository, ["init", "--bare", "--template=", `--object-format=${commit.length === 64 ? "sha256" : "sha1"}`]);
  await git(repository, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--",
    from, `${commit}:refs/heads/chrona-import`]);
}

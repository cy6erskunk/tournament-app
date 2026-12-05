// Throwaway git repos for the pre-pr tests.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function dirOnPath(bin: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, bin))) return dir;
  }
  return null;
}

// A short, predictable PATH for git and the fake gh: the git and node in use,
// plus the system directories.
export const shortPath = [
  ...new Set([dirOnPath("git"), path.dirname(process.execPath), "/usr/bin", "/bin"].filter(Boolean)),
].join(path.delimiter);

// Keep the user's git config (signing, hooks, default branch) out of tests.
export const gitEnv = {
  PATH: shortPath,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  PRE_PR_BASE: "main",
};

export function makeRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pre-pr-test-")));
  const run = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      env: { ...process.env, ...gitEnv },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  };
  const commit = (file: string, content: string, message = `edit ${file}`) => {
    write(file, content);
    run("add", file);
    run("commit", "-q", "-m", message);
    return run("rev-parse", "HEAD");
  };
  run("init", "-q", "-b", "main");
  commit("a.txt", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n", "initial");
  return {
    dir,
    run,
    write,
    commit,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

export type TestRepo = ReturnType<typeof makeRepo>;

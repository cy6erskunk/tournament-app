// Shared setup for the hook and CLI tests: a throwaway repo on branch feat
// per test, the test git environment, and in-process runners.
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { runCli as cliMain } from "../cli.mjs";
import { handleHook } from "../guard.mjs";
import { gitEnv, makeRepo, type TestRepo } from "./testRepo";

export const current = { repo: undefined as unknown as TestRepo };

// Registers the per-test repo; call at the top of a test file.
export function setupFeatureRepo() {
  beforeAll(() => {
    for (const [k, v] of Object.entries(gitEnv)) process.env[k] = v;
  });
  afterAll(() => {
    for (const k of Object.keys(gitEnv)) delete process.env[k];
  });
  beforeEach(() => {
    current.repo = makeRepo();
    current.repo.run("switch", "-q", "-c", "feat");
  });
  afterEach(() => {
    current.repo.cleanup();
    fs.rmSync(summaryPath(), { force: true });
  });
}

function summaryPath() {
  return path.join(current.repo.dir, "..", `${path.basename(current.repo.dir)}-summary.md`);
}

export function withEnv<T>(env: Record<string, string>, fn: () => T): T {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

export type RunOpts = { cwd?: string; env?: Record<string, string> };

export function runHook(event: "PreToolUse" | "PostToolUse", command: string, opts: RunOpts & { toolName?: string } = {}) {
  const input = { hook_event_name: event, tool_name: opts.toolName ?? "Bash", tool_input: { command }, cwd: opts.cwd ?? current.repo.dir };
  return withEnv(opts.env ?? {}, () => handleHook(input));
}

export function runCli(args: string[], opts: RunOpts = {}) {
  let stdout = "";
  let stderr = "";
  const code = withEnv(opts.env ?? {}, () =>
    cliMain(args, { cwd: opts.cwd ?? current.repo.dir, log: (t) => (stdout += t + "\n"), error: (t) => (stderr += t + "\n") }),
  );
  return { code, stdout, stderr };
}

export function context(stdout: string): string {
  const parsed = JSON.parse(stdout) as { hookSpecificOutput: { additionalContext: string } };
  return parsed.hookSpecificOutput.additionalContext;
}

export function writeSummary(text = "### Findings\n- nit: x\n") {
  const file = summaryPath();
  fs.writeFileSync(file, text);
  return file;
}

export function commentFile() {
  const reviews = path.join(current.repo.dir, ".claude/reviews");
  const key = runCli(["key"]).stdout.trim();
  return fs.readFileSync(path.join(reviews, `${key}.comment.md`), "utf8");
}

export const SHA = "[0-9a-f]{7}";


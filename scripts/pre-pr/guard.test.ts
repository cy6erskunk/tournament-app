// @vitest-environment node
// Runs the real hook and CLI against throwaway repos.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gitEnv, makeRepo, type TestRepo } from "./testRepo";

const root = path.resolve(__dirname, "../..");
const hook = path.join(root, ".claude/hooks/pre-pr-guard.mjs");
const cli = path.join(root, "scripts/pre-pr/cli.mjs");

let repo: TestRepo;

// Each git call can take a few hundred ms when PATH is long (npm run).
vi.setConfig({ testTimeout: 30_000 });

function runHook(event: "PreToolUse" | "PostToolUse", command: string, toolName = "Bash") {
  const r = spawnSync("node", [hook], {
    cwd: repo.dir,
    env: { ...process.env, ...gitEnv },
    input: JSON.stringify({
      hook_event_name: event,
      tool_name: toolName,
      tool_input: { command },
      cwd: repo.dir,
    }),
    encoding: "utf8",
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function runCli(...args: string[]) {
  const r = spawnSync("node", [cli, ...args], {
    cwd: repo.dir,
    env: { ...process.env, ...gitEnv },
    encoding: "utf8",
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function context(stdout: string): string {
  return JSON.parse(stdout).hookSpecificOutput.additionalContext;
}

beforeEach(() => {
  repo = makeRepo();
  repo.run("switch", "-q", "-c", "feat");
});
afterEach(() => repo.cleanup());

describe("PreToolUse", () => {
  it("blocks git push and gh pr create for an unreviewed change", () => {
    repo.commit("b.txt", "feature\n");
    for (const cmd of ["git push -u origin feat", "npm test && git push", "gh --repo o/r pr create --fill"]) {
      const r = runHook("PreToolUse", cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain("/pre-pr");
      expect(r.stderr).toContain("has not been reviewed");
    }
  });

  it("allows other commands", () => {
    repo.commit("b.txt", "feature\n");
    expect(runHook("PreToolUse", "git status").code).toBe(0);
    expect(runHook("PreToolUse", 'git commit -m "git push next"').code).toBe(0);
    expect(runHook("PreToolUse", "git push origin --delete old-branch").code).toBe(0);
    expect(runHook("PreToolUse", "git push", "Read").code).toBe(0);
  });

  it("allows a push when the branch has no changes of its own", () => {
    expect(runHook("PreToolUse", "git push").code).toBe(0);
  });

  it("allows the push once the change is reviewed, and blocks again after a new commit", () => {
    repo.commit("b.txt", "feature\n");
    const summary = path.join(repo.dir, "summary.md");
    fs.writeFileSync(summary, "### Findings\n- nit: x\n");
    const rec = runCli("record", "--verdict", "merge", "--summary", summary, "--headline", "1 nit");
    expect(rec.code, rec.stderr).toBe(0);

    const allowed = runHook("PreToolUse", "git push");
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe("");

    repo.commit("b.txt", "feature 2\n");
    const post = runHook("PostToolUse", "git commit -m more");
    expect(context(post.stdout)).toMatch(/is not reviewed yet\. Run \/pre-pr/);

    const blocked = runHook("PreToolUse", "git push");
    expect(blocked.code).toBe(2);
    expect(blocked.stderr).toMatch(/last review of feat covered [0-9a-f]{7}\.\.[0-9a-f]{7} \(merge\)/);
  });

  it("allows a push after a clean rebase, with a reminder that the base moved", () => {
    repo.commit("b.txt", "feature\n");
    expect(runCli("skip", "--reason", "docs typo").code).toBe(0);

    repo.run("switch", "-q", "main");
    repo.commit("c.txt", "upstream\n");
    repo.run("switch", "-q", "feat");
    repo.run("rebase", "-q", "main");

    const r = runHook("PreToolUse", "git push --force-with-lease");
    expect(r.code).toBe(0);
    expect(context(r.stdout)).toMatch(/re-run tests, typecheck and build against the new base/);
  });

  it("blocks with an explanation when the base ref is missing", () => {
    repo.commit("b.txt", "feature\n");
    const r = spawnSync("node", [hook], {
      cwd: repo.dir,
      env: { ...process.env, ...gitEnv, PRE_PR_BASE: "origin/main" },
      input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git push" }, cwd: repo.dir }),
      encoding: "utf8",
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("could not compute the review key");
  });
});

describe("PostToolUse", () => {
  it("says nothing after a commit that is already reviewed", () => {
    repo.commit("b.txt", "feature\n");
    runCli("skip", "--reason", "typo");
    expect(runHook("PostToolUse", "git commit --amend --no-edit").stdout).toBe("");
  });

  it("asks for the review comment after gh pr create", () => {
    repo.commit("b.txt", "feature\n");
    expect(context(runHook("PostToolUse", "gh pr create --fill").stdout)).toContain("cli.mjs comment");
  });
});

describe("cli", () => {
  it("records a skip with its reason, logs it and writes the PR comment", () => {
    repo.commit("b.txt", "feature\n");
    expect(runCli("skip").code).toBe(1);
    const r = runCli("skip", "--reason", "Renovate bump");
    expect(r.code).toBe(0);

    const reviews = path.join(repo.dir, ".claude/reviews");
    const comment = fs.readdirSync(reviews).find((f) => f.endsWith(".comment.md"))!;
    expect(fs.readFileSync(path.join(reviews, comment), "utf8")).toMatch(
      /^## ⏭️ Adversarial review skipped \([0-9a-f]{7}\.\.[0-9a-f]{7}\)\n\nReason: Renovate bump\n$/,
    );
    expect(fs.readFileSync(path.join(reviews, "log.tsv"), "utf8")).toMatch(/\tfeat\t[0-9a-f]{40}\tskipped\tRenovate bump\n$/);
  });

  it("rejects an unknown verdict and refuses to record when there is nothing to review", () => {
    repo.commit("b.txt", "feature\n");
    expect(runCli("record", "--verdict", "lgtm", "--summary", "x", "--headline", "x").code).toBe(1);
    repo.run("switch", "-q", "main");
    const r = runCli("skip", "--reason", "x");
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("nothing to review");
  });

  it("reports status and the delta since the last review", () => {
    repo.commit("b.txt", "feature\n");
    runCli("skip", "--reason", "x");
    expect(runCli("status").stdout).toMatch(/reviewed: yes, skipped/);
    expect(runCli("key").stdout.trim()).toMatch(/^[0-9a-f]{40}$/);

    repo.commit("b.txt", "feature 2\n");
    const out = runCli("status").stdout;
    expect(out).toMatch(/reviewed: no/);
    expect(out).toMatch(/delta:    git diff [0-9a-f]{7}\.\.[0-9a-f]{7}/);

    const json = JSON.parse(runCli("status", "--json").stdout);
    expect(json).toMatchObject({ branch: "feat", reviewed: false, changedFiles: ["b.txt"], lastReview: { verdict: "skipped" } });
  });
});

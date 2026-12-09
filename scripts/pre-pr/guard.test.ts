// @vitest-environment node
// Runs the hook logic in-process against throwaway repos (a Node process per
// check costs ~0.35s here), plus one spawn of each entry point.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleHookInput } from "./guard.mjs";
import { context, current, runCli, runHook, SHA, setupFeatureRepo, writeSummary } from "./__tests__/harness";
import { gitEnv, makeRepo, type TestRepo } from "./__tests__/testRepo";

let repo: TestRepo;

// Each test spawns a few dozen git processes: about 5s at most on a loaded
// machine, so the limit leaves headroom.
vi.setConfig({ testTimeout: 30_000 });
setupFeatureRepo();
beforeEach(() => {
  repo = current.repo;
});

const root = path.resolve(__dirname, "../..");
const hook = path.join(root, ".claude/hooks/pre-pr-guard.mjs");
const cli = path.join(root, "scripts/pre-pr/cli.mjs");

describe("entry points", () => {
  const spawnEnv = () => ({ ...process.env, ...gitEnv });

  it("the hook script reads stdin, prints the result and exits with its code", () => {
    repo.commit("b.txt", "feature\n");
    const input = (command: string) =>
      JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: repo.dir });
    const blocked = spawnSync(process.execPath, [hook], { input: input("git push"), env: spawnEnv(), encoding: "utf8" });
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain("has not been reviewed");
    const allowed = spawnSync(process.execPath, [hook], { input: input("git status"), env: spawnEnv(), encoding: "utf8" });
    expect([allowed.status, allowed.stdout, allowed.stderr]).toEqual([0, "", ""]);
  });

  it("the CLI script runs a command and exits with its code", () => {
    repo.commit("b.txt", "feature\n");
    const ok = spawnSync(process.execPath, [cli, "key"], { cwd: repo.dir, env: spawnEnv(), encoding: "utf8" });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/^[0-9a-f]{40}\n$/);
    const bad = spawnSync(process.execPath, [cli, "nope"], { cwd: repo.dir, env: spawnEnv(), encoding: "utf8" });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("usage:");
  });
});

describe("failing closed", () => {
  const input = (command: string, event = "PreToolUse") =>
    JSON.stringify({ hook_event_name: event, tool_name: "Bash", tool_input: { command }, cwd: repo.dir });
  const boom = () => {
    throw new Error("boom");
  };

  it.each(["git push origin x", "git -C sub push", "gh pr create --fill", "gh pr new", "gh -R o/r pr create"])(
    "blocks %s when the guard throws",
    (command) => {
      const result = handleHookInput(input(command), boom);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain("the guard itself failed");
      expect(result.stderr).toContain("Error: boom");
    },
  );

  it("lets other commands through when the guard throws", () => {
    expect(handleHookInput(input("git status"), boom)).toEqual({ code: 0, stdout: "", stderr: "" });
    expect(handleHookInput(input("gh pr view"), boom).code).toBe(0);
  });

  it("never blocks a PostToolUse call, which can't be stopped anyway", () => {
    expect(handleHookInput(input("git push", "PostToolUse"), boom).code).toBe(0);
  });

  it("blocks malformed input that mentions a push, and lets other malformed input through", () => {
    const pushed = handleHookInput('{"tool_input": {"command": "git push"');
    expect(pushed.code).toBe(2);
    expect(pushed.stderr).toContain("JSON");
    expect(handleHookInput("not json").code).toBe(0);
  });

  it("passes well-formed input to the guard", () => {
    expect(handleHookInput("", () => ({ code: 7, stdout: "o", stderr: "e" }))).toEqual({ code: 7, stdout: "o", stderr: "e" });
    expect(handleHookInput(input("git status")).code).toBe(0);
  });

  it("the hook script blocks a push when the guard can't be loaded", () => {
    // A copy of the hook whose relative import of guard.mjs finds nothing
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pre-pr-hook-"));
    try {
      const copy = path.join(dir, "a/b/hook.mjs");
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      fs.copyFileSync(hook, copy);
      const run = (stdin: string) => spawnSync(process.execPath, [copy], { input: stdin, encoding: "utf8" });

      const push = run(input("git push"));
      expect(push.status).toBe(2);
      expect(push.stderr).toContain("the guard failed to load");
      expect(run(input("gh pr create")).status).toBe(2);
      // Flags between the words, as Claude often types them
      expect(run(input("git -C sub push")).status).toBe(2);
      expect(run(input("gh -R o/r pr create")).status).toBe(2);
      expect(run(input("git status")).status).toBe(0);
      expect(run(input("git push", "PostToolUse")).status).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("PreToolUse", () => {
  it("blocks git push and gh pr create for an unreviewed change", () => {
    repo.commit("b.txt", "feature\n");
    for (const cmd of [
      "git push -u origin feat",
      "npm test && git push",
      "gh --repo o/r pr create --fill",
      `git commit -m "Don't crash" && git push && echo 'done'`,
    ]) {
      const r = runHook("PreToolUse", cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain("/pre-pr");
      expect(r.stderr).toMatch(new RegExp(`current change on feat \\(${SHA}\\.\\.${SHA}, key ${SHA}\\) has not been reviewed`));
    }
  });

  it("allows other commands and branch deletions", () => {
    repo.commit("b.txt", "feature\n");
    for (const cmd of [
      "git status",
      'git commit -m "git push next"',
      "git push origin --delete old-branch",
      "git push origin :old-branch",
    ]) {
      expect(runHook("PreToolUse", cmd).code, cmd).toBe(0);
    }
    expect(runHook("PreToolUse", "git push", { toolName: "Read" }).code).toBe(0);
  });

  it("blocks pushes whose commits can't be told from the command line", () => {
    for (const cmd of ["git push origin :", "git push --all origin", "git push --mirror"]) {
      const r = runHook("PreToolUse", cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain("can't tell which commits it sends");
    }
  });

  it("allows a push when the branch has no changes of its own", () => {
    expect(runHook("PreToolUse", "git push").code).toBe(0);
  });

  it("allows the push once the change is reviewed, and blocks again after a new commit", () => {
    repo.commit("b.txt", "feature\n");
    const rec = runCli(["record", "--verdict", "merge", "--summary", writeSummary(), "--headline", "1 nit"]);
    expect(rec.code, rec.stderr).toBe(0);

    const allowed = runHook("PreToolUse", "git push");
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe("");

    const head = repo.commit("b.txt", "feature 2\n");
    const post = runHook("PostToolUse", "git commit -m more");
    expect(context(post.stdout)).toBe(
      `pre-pr: commit ${head.slice(0, 7)} on feat is not reviewed yet. Run /pre-pr before the next git push.`,
    );

    const blocked = runHook("PreToolUse", "git push");
    expect(blocked.code).toBe(2);
    expect(blocked.stderr).toMatch(new RegExp(`last review of feat covered ${SHA}\\.\\.${SHA} \\(merge\\)`));
  });

  it("checks the branch named in the push, not the checked-out one", () => {
    repo.commit("b.txt", "feature\n");
    repo.run("switch", "-q", "main");
    for (const cmd of ["git push origin feat", "git push origin +feat:feat", "gh pr create --head me:feat"]) {
      const r = runHook("PreToolUse", cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain("current change on feat");
    }
    const unknown = runHook("PreToolUse", "git push origin no-such-branch");
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain("could not compute the review key for no-such-branch");
    expect(unknown.stderr).not.toContain("git fetch origin");

    repo.run("switch", "-q", "feat");
    expect(runCli(["skip", "--reason", "typo"]).code).toBe(0);
    repo.run("switch", "-q", "main");
    expect(runHook("PreToolUse", "git push origin feat").code).toBe(0);
    expect(runHook("PreToolUse", "gh pr create --head feat").code).toBe(0);
  });

  it("ignores output redirections when checking a push", () => {
    repo.commit("b.txt", "feature\n");
    const cmds = ["git push -u origin feat 2>&1 | tail -5", "git push > /tmp/out 2>&1", "gh pr create --fill 2>&1"];
    for (const cmd of cmds) expect(runHook("PreToolUse", cmd).code, cmd).toBe(2);
    runCli(["skip", "--reason", "typo"]);
    for (const cmd of cmds) {
      const r = runHook("PreToolUse", cmd);
      expect([r.code, r.stderr], cmd).toEqual([0, ""]);
    }
  });

  it("allows gh pr create once the change is reviewed", () => {
    repo.commit("b.txt", "feature\n");
    expect(runHook("PreToolUse", "gh pr create --fill").code).toBe(2);
    runCli(["skip", "--reason", "typo"]);
    const r = runHook("PreToolUse", "gh pr create --fill");
    expect([r.code, r.stderr]).toEqual([0, ""]);
  });

  it("resolves the current branch and top level in common substitutions", () => {
    repo.commit("b.txt", "feature\n");
    const cmds = [
      'git push -u origin "$(git branch --show-current)"',
      'cd "$(git rev-parse --show-toplevel)" && git push',
      'gh pr create --head "$(git branch --show-current)"',
    ];
    for (const cmd of cmds) expect(runHook("PreToolUse", cmd).code, cmd).toBe(2);
    runCli(["skip", "--reason", "typo"]);
    for (const cmd of cmds) expect(runHook("PreToolUse", cmd).code, cmd).toBe(0);
  });

  it("blocks other shell expansions with an explanation, even when reviewed", () => {
    repo.commit("b.txt", "feature\n");
    runCli(["skip", "--reason", "typo"]);
    for (const [cmd, word] of [
      ['git push origin "$BRANCH"', "$BRANCH"],
      ['cd "$REPO" && git push', "$REPO"],
      ['gh pr create --head "$B"', "$B"],
    ]) {
      const r = runHook("PreToolUse", cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain(`\`${word}\` uses a shell expansion the guard can't evaluate`);
    }
    expect(runHook("PostToolUse", 'cd "$REPO" && git commit -m x').stdout).toBe("");
  });

  describe("with another repo", () => {
    let other: TestRepo;
    beforeEach(() => {
      other = makeRepo(); // on main, no changes of its own
    });
    afterEach(() => other.cleanup());

    it("checks the repo a git -C or cd points at", () => {
      repo.commit("b.txt", "feature\n");
      for (const cmd of [`git -C ${repo.dir} push`, `cd ${repo.dir} && git push`]) {
        const r = runHook("PreToolUse", cmd, { cwd: other.dir });
        expect(r.code, cmd).toBe(2);
        expect(r.stderr).toContain("current change on feat");
      }
      const relative = runHook("PreToolUse", `git -C ${path.basename(repo.dir)} push`, { cwd: path.dirname(repo.dir) });
      expect(relative.code).toBe(2);

      expect(runHook("PreToolUse", `git -C ${other.dir} push`).code).toBe(0);
      expect(runHook("PreToolUse", `cd ${other.dir} && git push`).code).toBe(0);
    });

    it("reports commits in the repo they were made in", () => {
      const head = repo.commit("b.txt", "feature\n");
      expect(context(runHook("PostToolUse", `git -C ${repo.dir} commit -m x`, { cwd: other.dir }).stdout)).toContain(
        `commit ${head.slice(0, 7)} on feat`,
      );
      expect(runHook("PostToolUse", `git -C ${other.dir} commit -m x`).stdout).toBe("");
    });
  });

  it("allows a push after a clean rebase, with a reminder that the base moved", () => {
    repo.commit("b.txt", "feature\n");
    expect(runCli(["skip", "--reason", "docs typo"]).code).toBe(0);

    repo.run("switch", "-q", "main");
    repo.commit("c.txt", "upstream\n");
    repo.run("switch", "-q", "feat");
    repo.run("rebase", "-q", "main");

    const r = runHook("PreToolUse", "git push --force-with-lease");
    expect(r.code).toBe(0);
    expect(context(r.stdout)).toMatch(
      new RegExp(`review of feat \\(skipped\\) was done on base ${SHA}, but it now sits on ${SHA}.*re-run tests, typecheck and build`),
    );
  });

  it("blocks with an explanation when the base ref is missing", () => {
    repo.commit("b.txt", "feature\n");
    const r = runHook("PreToolUse", "git push", { env: { PRE_PR_BASE: "origin/main" } });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("could not compute the review key for HEAD");
    expect(r.stderr).toContain("git fetch origin");
  });
});

describe("PostToolUse", () => {
  it("says nothing after a commit that is already reviewed", () => {
    repo.commit("b.txt", "feature\n");
    runCli(["skip", "--reason", "typo"]);
    expect(runHook("PostToolUse", "git commit --amend --no-edit").stdout).toBe("");
  });

  it("says nothing after a commit on a branch with no changes of its own", () => {
    repo.run("switch", "-q", "main");
    expect(runHook("PostToolUse", "git commit --allow-empty -m x").stdout).toBe("");
  });

  it("asks for the review comment after gh pr create", () => {
    repo.commit("b.txt", "feature\n");
    expect(context(runHook("PostToolUse", "gh pr create --fill").stdout)).toContain("cli.mjs comment");
  });
});


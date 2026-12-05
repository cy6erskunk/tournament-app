// @vitest-environment node
// Runs the CLI in-process against throwaway repos.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commentFile, current, runCli, SHA, setupFeatureRepo, writeSummary } from "./__tests__/harness";
import { shortPath, type TestRepo } from "./__tests__/testRepo";

let repo: TestRepo;

// Each test spawns a few dozen git processes: about 5s at most on a loaded
// machine, so the limit leaves headroom.
vi.setConfig({ testTimeout: 30_000 });
setupFeatureRepo();
beforeEach(() => {
  repo = current.repo;
});

describe("cli", () => {
  it("records a skip with its reason, logs it and writes the PR comment", () => {
    repo.commit("b.txt", "feature\n");
    expect(runCli(["skip"]).code).toBe(1);
    const r = runCli(["skip", "--reason", "Renovate bump"]);
    expect(r.code).toBe(0);

    expect(commentFile()).toMatch(
      new RegExp(`^## ⏭️ Adversarial review skipped \\(${SHA}\\.\\.${SHA}\\)\\n\\nReason: Renovate bump\\n$`),
    );
    expect(fs.readFileSync(path.join(repo.dir, ".claude/reviews/log.tsv"), "utf8")).toMatch(
      /\tfeat\t[0-9a-f]{40}\tskipped\tRenovate bump\n$/,
    );
  });

  it("writes the verdict comment, with the reviewed range starting at --from", () => {
    const first = repo.commit("b.txt", "feature\n");
    const head = repo.commit("b.txt", "feature 2\n");
    const summary = writeSummary("findings here");
    const r = runCli(["record", "--verdict", "changes-required", "--summary", summary, "--headline", "1 should-fix", "--from", first]);
    expect(r.code, r.stderr).toBe(0);
    expect(commentFile()).toBe(
      `## ⚠️ Adversarial review: changes required (${first.slice(0, 7)}..${head.slice(0, 7)})\n\n` +
        "<details>\n<summary>1 should-fix</summary>\n\nfindings here\n</details>\n",
    );

    const base = repo.run("merge-base", "main", "HEAD");
    runCli(["record", "--verdict", "merge", "--summary", summary, "--headline", "clean"]);
    expect(commentFile()).toMatch(
      new RegExp(`^## ✅ Adversarial review: recommended to merge \\(${base.slice(0, 7)}\\.\\.${head.slice(0, 7)}\\)\\n`),
    );
  });

  it("validates record's arguments", () => {
    repo.commit("b.txt", "feature\n");
    const summary = writeSummary();
    const verdict = runCli(["record", "--verdict", "lgtm", "--summary", summary, "--headline", "x"]);
    expect(verdict.code).toBe(1);
    expect(verdict.stderr).toContain("--verdict must be merge or changes-required");
    const headline = runCli(["record", "--verdict", "merge", "--summary", summary]);
    expect(headline.code).toBe(1);
    expect(headline.stderr).toContain("--headline");
    expect(fs.existsSync(path.join(repo.dir, ".claude/reviews"))).toBe(false);
  });

  it("refuses to record when there is nothing to review", () => {
    repo.run("switch", "-q", "main");
    const r = runCli(["skip", "--reason", "x"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("nothing to review");
  });

  it("refuses to record on a detached HEAD", () => {
    repo.commit("b.txt", "feature\n");
    repo.run("switch", "-q", "--detach");
    for (const args of [
      ["skip", "--reason", "x"],
      ["record", "--verdict", "merge", "--summary", writeSummary(), "--headline", "x"],
    ]) {
      const r = runCli(args);
      expect(r.code, args[0]).toBe(1);
      expect(r.stderr).toContain("HEAD is detached");
    }
  });

  it("reports status and the delta since the last review", () => {
    repo.commit("b.txt", "feature\n");
    runCli(["skip", "--reason", "x"]);
    expect(runCli(["status"]).stdout).toMatch(/reviewed: yes, skipped/);
    expect(runCli(["key"]).stdout.trim()).toMatch(/^[0-9a-f]{40}$/);

    repo.commit("b.txt", "feature 2\n");
    const out = runCli(["status"]).stdout;
    expect(out).toMatch(/reviewed: no/);
    expect(out).toMatch(new RegExp(`delta:    git diff ${SHA}\\.\\.${SHA}`));

    const json = JSON.parse(runCli(["status", "--json"]).stdout);
    expect(json).toMatchObject({ branch: "feat", reviewed: false, changedFiles: ["b.txt"], lastReview: { verdict: "skipped" } });
  });

  it("notes a moved base after a clean rebase, and shows a range-diff after a conflicted one", () => {
    repo.commit("a.txt", "one\nFEATURE\nthree\n");
    runCli(["skip", "--reason", "x"]);
    repo.run("switch", "-q", "main");
    repo.commit("c.txt", "upstream\n");
    repo.run("switch", "-q", "feat");
    repo.run("rebase", "-q", "main");
    const moved = runCli(["status"]).stdout;
    expect(moved).toMatch(new RegExp(`note:     reviewed on base ${SHA}; re-run tests/build`));
    expect(JSON.parse(runCli(["status", "--json"]).stdout).baseMoved).toBe(true);

    repo.run("switch", "-q", "main");
    repo.commit("a.txt", "one\nUPSTREAM\nthree\n");
    repo.run("switch", "-q", "feat");
    expect(() => repo.run("rebase", "-q", "main")).toThrow();
    repo.write("a.txt", "one\nFEATURE+UPSTREAM\nthree\n");
    repo.run("add", "a.txt");
    repo.run("-c", "core.editor=true", "rebase", "--continue");
    expect(runCli(["status"]).stdout).toMatch(new RegExp(`delta:    git range-diff ${SHA}\\.\\.${SHA} ${SHA}\\.\\.${SHA}`));
  });

  describe("comment", () => {
    let bin: string;
    let log: string;
    beforeAll(() => {
      bin = fs.mkdtempSync(path.join(os.tmpdir(), "pre-pr-fake-gh-"));
      log = path.join(bin, "log");
      fs.writeFileSync(
        path.join(bin, "gh"),
        '#!/bin/sh\necho "$@" >> "$FAKE_GH_LOG"\n' +
          'if [ -n "$FAKE_GH_FAIL" ]; then echo "$FAKE_GH_FAIL" >&2; exit 1; fi\n' +
          'if [ "$1 $2" = "pr list" ]; then printf "%s" "$FAKE_GH_PR"; fi\n',
        { mode: 0o755 },
      );
    });
    afterAll(() => fs.rmSync(bin, { recursive: true, force: true }));

    const gh = (pr = "", extra: Record<string, string> = {}) => ({
      env: { PATH: `${bin}${path.delimiter}${shortPath}`, FAKE_GH_LOG: log, FAKE_GH_PR: pr, ...extra },
    });

    beforeEach(() => {
      fs.rmSync(log, { force: true });
      repo.run("remote", "add", "origin", "https://github.com/o/r.git");
      repo.commit("b.txt", "feature\n");
    });

    it("posts the recorded review to the open PR for the branch", () => {
      expect(runCli(["comment"], gh("7")).code).toBe(1); // nothing recorded yet
      runCli(["skip", "--reason", "typo"]);
      const r = runCli(["comment"], gh("7"));
      expect(r.code, r.stderr).toBe(0);
      const key = runCli(["key"]).stdout.trim();
      expect(fs.readFileSync(log, "utf8").split("\n")).toEqual([
        "pr list --repo o/r --head feat --state open --json number --jq .[0].number // empty",
        `pr comment 7 --repo o/r --body-file ${path.join(repo.dir, ".claude/reviews", `${key}.comment.md`)}`,
        "",
      ]);
    });

    it("says so when the branch has no open PR, and fails when gh does", () => {
      runCli(["skip", "--reason", "typo"]);
      const none = runCli(["comment"], gh(""));
      expect(none.code).toBe(0);
      expect(none.stdout).toContain("No open PR for feat in o/r yet");
      expect(fs.readFileSync(log, "utf8")).not.toContain("pr comment");

      const failing = runCli(["comment"], gh("", { FAKE_GH_FAIL: "not logged in" }));
      expect(failing.code).toBe(1);
      expect(failing.stderr).toContain("gh pr list failed: not logged in");
    });

    it("takes --pr and --dry-run", () => {
      runCli(["skip", "--reason", "typo"]);
      const r = runCli(["comment", "--pr", "9", "--dry-run"], gh());
      expect(r.stdout).toMatch(/^gh pr comment 9 --repo o\/r --body-file \S+\.comment\.md\n$/);
      expect(fs.existsSync(log)).toBe(false);
    });

    it("rejects a non-GitHub origin", () => {
      runCli(["skip", "--reason", "typo"]);
      repo.run("remote", "set-url", "origin", "/srv/git/r.git");
      const r = runCli(["comment", "--dry-run"], gh("7"));
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("is not a GitHub remote");
    });
  });
});

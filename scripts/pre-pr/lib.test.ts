// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  classifyCommand,
  commentBody,
  formatMarker,
  markersForBranch,
  parseMarker,
  readMarker,
  reviewState,
  reviewsDir,
  stripQuoted,
  writeMarker,
} from "./lib.mjs";
import { isMutable, summarizeReport } from "./mutation.mjs";
import { gitEnv, makeRepo, type TestRepo } from "./testRepo";

describe("classifyCommand", () => {
  it.each([
    "git push",
    "git push -u origin feat/x",
    "git push --force-with-lease",
    "npm test && git push",
    "git status; git push origin HEAD",
    "git -C /tmp/repo push",
    "git -c core.pager=cat push",
    "GIT_TRACE=1 git push",
    "env FOO=1 git push",
    "/usr/bin/git push",
    "(cd sub && git push)",
    "echo $(git push)",
  ])("detects a push in %j", (cmd) => {
    const c = classifyCommand(cmd);
    expect(c.push).toBe(true);
    expect(c.pushOnlyDeletes).toBe(false);
  });

  it.each([
    "git status",
    "git pushx",
    "git log --grep push",
    'git commit -m "then git push"',
    "git commit -m 'git push later'",
    "echo git-push",
    "cat <<'EOF'\ngit push\nEOF",
    'gh pr comment 1 --body "run git push"',
  ])("finds no push in %j", (cmd) => {
    expect(classifyCommand(cmd).push).toBe(false);
  });

  it.each(["git push origin --delete old", "git push -d origin old", "git push origin :old :older"])(
    "treats %j as a branch deletion",
    (cmd) => {
      expect(classifyCommand(cmd)).toMatchObject({ push: true, pushOnlyDeletes: true });
    },
  );

  it("doesn't treat a push with a deletion as deletion-only", () => {
    expect(classifyCommand("git push origin :old && git push").pushOnlyDeletes).toBe(false);
    expect(classifyCommand("git push origin main :old").pushOnlyDeletes).toBe(false);
  });

  it.each([
    "gh pr create --fill",
    "gh --repo cy6erskunk/tournament-app pr create",
    "gh -R owner/repo pr create",
    "gh --repo=owner/repo pr create --title x",
  ])("detects gh pr create in %j", (cmd) => {
    expect(classifyCommand(cmd).prCreate).toBe(true);
  });

  it.each(["gh pr view", "gh pr list --search create", "gh issue create"])(
    "doesn't detect gh pr create in %j",
    (cmd) => {
      expect(classifyCommand(cmd).prCreate).toBe(false);
    },
  );

  it("detects commits, but not a commit inside a message", () => {
    expect(classifyCommand("git add -A && git commit -m x").commit).toBe(true);
    expect(classifyCommand("git -C . commit --amend --no-edit").commit).toBe(true);
    expect(classifyCommand('echo "git commit"').commit).toBe(false);
  });

  it("detects a commit whose message comes from a heredoc", () => {
    const cmd = 'git commit -F - <<\'EOF\'\nMessage that says git push\nEOF\n';
    expect(classifyCommand(cmd)).toMatchObject({ commit: true, push: false });
  });
});

describe("stripQuoted", () => {
  it("removes quoted text and heredoc bodies", () => {
    expect(stripQuoted(`a "b \\" c" 'd' e`)).toBe(`a "" '' e`);
    expect(stripQuoted("cat <<EOF\nsecret\nEOF\nnext")).toBe("cat  \nnext");
  });
});

describe("markers", () => {
  it("round-trips fields and body", () => {
    const text = formatMarker({ verdict: "merge", headline: "line\nbreak", skipped: undefined }, "\nbody\n");
    expect(text).toBe("---\nverdict: merge\nheadline: line break\n---\n\nbody\n");
    expect(parseMarker(text)).toEqual({ fields: { verdict: "merge", headline: "line break" }, body: "body" });
  });

  it("keeps colons in values", () => {
    expect(parseMarker("---\nreason: docs: typo\n---\n")?.fields.reason).toBe("docs: typo");
  });

  it("rejects text without frontmatter", () => {
    expect(parseMarker("no frontmatter")).toBeNull();
  });
});

describe("commentBody", () => {
  const base = { from: "a".repeat(40), head: "b".repeat(40), headline: "1 nit · tests 3/3", body: "findings" };

  it("puts the verdict and range in the title and collapses findings", () => {
    expect(commentBody({ ...base, verdict: "merge" })).toBe(
      "## ✅ Adversarial review: recommended to merge (aaaaaaa..bbbbbbb)\n\n" +
        "<details>\n<summary>1 nit · tests 3/3</summary>\n\nfindings\n</details>\n",
    );
    expect(commentBody({ ...base, verdict: "changes-required" })).toMatch(
      /^## ⚠️ Adversarial review: changes required \(aaaaaaa\.\.bbbbbbb\)\n/,
    );
  });

  it("states the reason for a skip", () => {
    expect(commentBody({ ...base, verdict: "skipped", reason: "typo" })).toBe(
      "## ⏭️ Adversarial review skipped (aaaaaaa..bbbbbbb)\n\nReason: typo\n",
    );
  });
});

// Each git call can take a few hundred ms when PATH is long (npm run).
describe("reviewState", { timeout: 30_000 }, () => {
  let repo: TestRepo;
  beforeAll(() => {
    Object.assign(process.env, gitEnv);
  });
  beforeEach(() => {
    repo = makeRepo();
    repo.run("switch", "-q", "-c", "feat");
  });
  afterEach(() => repo.cleanup());

  it("has no key when the branch has no changes", () => {
    expect(reviewState(repo.dir)).toMatchObject({ key: null, branch: "feat", baseRef: "main" });
  });

  it("keeps the key across a clean rebase but reports the new base", () => {
    repo.commit("b.txt", "feature\n");
    const before = reviewState(repo.dir);
    expect(before.key).toMatch(/^[0-9a-f]{40}$/);

    repo.run("switch", "-q", "main");
    const newMain = repo.commit("c.txt", "upstream\n");
    repo.run("switch", "-q", "feat");
    repo.run("rebase", "-q", "main");

    const after = reviewState(repo.dir);
    expect(after.key).toBe(before.key);
    expect(after.head).not.toBe(before.head);
    expect(after.base).toBe(newMain);
    expect(before.base).not.toBe(newMain);
  });

  it("changes the key on a new commit", () => {
    repo.commit("b.txt", "feature\n");
    const before = reviewState(repo.dir).key;
    repo.commit("b.txt", "feature 2\n");
    expect(reviewState(repo.dir).key).not.toBe(before);
  });

  it("changes the key when a conflict resolution changes the diff", () => {
    repo.commit("a.txt", "one\nFEATURE\nthree\n");
    const before = reviewState(repo.dir).key;
    repo.run("switch", "-q", "main");
    repo.commit("a.txt", "one\nUPSTREAM\nthree\n");
    repo.run("switch", "-q", "feat");
    expect(() => repo.run("rebase", "-q", "main")).toThrow();
    repo.write("a.txt", "one\nFEATURE+UPSTREAM\nthree\n");
    repo.run("add", "a.txt");
    repo.run("-c", "core.editor=true", "rebase", "--continue");
    expect(reviewState(repo.dir).key).not.toBe(before);
  });

  it("ignores uncommitted changes", () => {
    repo.commit("b.txt", "feature\n");
    const before = reviewState(repo.dir).key;
    repo.write("b.txt", "uncommitted\n");
    expect(reviewState(repo.dir).key).toBe(before);
  });

  it("stores markers in the main checkout, shared by worktrees", () => {
    repo.commit("b.txt", "feature\n");
    const wt = path.join(repo.dir, "..", path.basename(repo.dir) + "-wt");
    repo.run("worktree", "add", "-q", "--detach", wt);
    try {
      expect(reviewsDir(wt)).toBe(path.join(repo.dir, ".claude", "reviews"));
    } finally {
      repo.run("worktree", "remove", "--force", wt);
    }
  });

  it("writes, reads and lists markers per branch, newest first", () => {
    repo.commit("b.txt", "feature\n");
    const { key } = reviewState(repo.dir);
    writeMarker(repo.dir, "old", { verdict: "changes-required", branch: "feat", date: "2026-01-01T00:00:00Z" }, "");
    writeMarker(repo.dir, key, { verdict: "merge", branch: "feat", date: "2026-01-02T00:00:00Z" }, "ok");
    writeMarker(repo.dir, "other", { verdict: "merge", branch: "other", date: "2026-01-03T00:00:00Z" }, "");

    expect(readMarker(repo.dir, key)).toEqual({
      fields: { key, verdict: "merge", branch: "feat", date: "2026-01-02T00:00:00Z" },
      body: "ok",
    });
    expect(readMarker(repo.dir, "missing")).toBeNull();
    expect(readMarker(repo.dir, null)).toBeNull();
    expect(markersForBranch(repo.dir, "feat").map((m) => m.fields.key)).toEqual([key, "old"]);
    expect(fs.readFileSync(path.join(reviewsDir(repo.dir), "log.tsv"), "utf8").split("\n")).toHaveLength(4);
  });
});

describe("isMutable", () => {
  it.each([
    ["src/helpers/tournamentId.ts", true],
    ["src/components/Foo.tsx", true],
    ["src/helpers/tournamentId.test.ts", false],
    ["src/components/Foo.test.tsx", false],
    ["src/types/Kysely.ts", false],
    ["src/languages/fi.json", false],
    ["src/global.d.ts", false],
    ["scripts/pre-pr/lib.mjs", false],
    ["migrations/004_add_pools.ts", false],
  ])("%s -> %s", (file, expected) => {
    expect(isMutable(file)).toBe(expected);
  });
});

describe("summarizeReport", () => {
  const mutant = (status: string, line = 1) => ({
    status,
    mutatorName: "BooleanLiteral",
    replacement: "true",
    location: { start: { line, column: 2 } },
  });

  it("scores like Stryker and lists undetected mutants", () => {
    const summary = summarizeReport({
      files: {
        "src/a.ts": {
          mutants: [mutant("Killed"), mutant("Timeout"), mutant("Survived", 7), mutant("CompileError")],
        },
        "src/b.ts": { mutants: [mutant("NoCoverage", 3)] },
        "src/c.ts": { mutants: [mutant("Ignored")] },
      },
    });
    expect(summary).toMatchObject({ score: 50, detected: 2, undetected: 2 });
    expect(summary.files).toEqual([
      { file: "src/a.ts", detected: 2, undetected: 1, score: 66.7 },
      { file: "src/b.ts", detected: 0, undetected: 1, score: 0 },
      { file: "src/c.ts", detected: 0, undetected: 0, score: null },
    ]);
    expect(summary.survivors).toEqual([
      { file: "src/a.ts", line: 7, column: 2, status: "Survived", mutator: "BooleanLiteral", replacement: "true" },
      { file: "src/b.ts", line: 3, column: 2, status: "NoCoverage", mutator: "BooleanLiteral", replacement: "true" },
    ]);
  });
});

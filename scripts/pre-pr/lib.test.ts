// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyCommand,
  commentBody,
  expandWord,
  formatMarker,
  markersForBranch,
  parseMarker,
  pushTargets,
  readMarker,
  reviewState,
  reviewsDir,
  splitCommands,
  writeMarker,
} from "./lib.mjs";
import { isMutable, selectFiles, summarizeReport, toMutatePattern } from "./mutation.mjs";
import { gitEnv, makeRepo, type TestRepo } from "./__tests__/testRepo";

const pushes = (cmd: string) => classifyCommand(cmd).pushes;

describe("classifyCommand", () => {
  it.each([
    "git push",
    "git push origin",
    "git push -u origin feat/x",
    "git push --force-with-lease",
    "npm test && git push",
    "git status; git push origin HEAD",
    "git -c core.pager=cat push",
    "git --git-dir .git push",
    "git --work-tree . push",
    "git --namespace ns push",
    "git --exec-path /x push",
    "git --config-env a=B push",
    "GIT_TRACE=1 git push",
    "env FOO=1 git push",
    "command git push",
    "exec git push",
    "sudo git push",
    "time git push",
    "nohup git push",
    "/usr/bin/git push",
    "echo $(git push)",
    'git "push"',
    // an apostrophe inside double quotes doesn't start a quoted string
    `git commit -m "Don't crash" && git push && echo 'done'`,
    `echo it\\'s && git push && echo 'x'`,
    `echo $'it\\'s' && git push`,
    // a backslash doesn't escape inside single quotes
    "echo 'C:\\' && git push",
  ])("detects a push in %j", (cmd) => {
    expect(pushes(cmd)).toHaveLength(1);
  });

  it.each([
    "git status",
    "git pushx",
    "git log --grep push",
    "echo push",
    "foo push",
    'git commit -m "then git push"',
    "git commit -m 'wip; git push later'",
    'git commit -m "a && git push"',
    "echo git-push",
    "cat <<'EOF'\ngit push\nEOF",
    'gh pr comment 1 --body "run git push"',
  ])("finds no push in %j", (cmd) => {
    expect(pushes(cmd)).toEqual([]);
  });

  it("records the directory from git -C and a preceding cd", () => {
    expect(pushes("git -C /tmp/repo push")[0].dir).toBe("/tmp/repo");
    expect(pushes("git -C a -C b push")[0].dir).toBe("a/b");
    expect(pushes("cd sub && git push")[0].dir).toBe("sub");
    expect(pushes("cd /abs && git -C rel push")[0].dir).toBe("/abs/rel");
    expect(pushes("cd /abs && cd ../other && git push")[0].dir).toBe("/other");
    expect(pushes("git push")[0].dir).toBeNull();
    expect(classifyCommand("cd x && git commit -m y").commits).toEqual([{ dir: "x" }]);
  });

  it("resolves the repo's top level and marks other expansions as unresolved", () => {
    expect(pushes('cd "$(git rev-parse --show-toplevel)" && git push')[0]).toEqual({ dir: ".", args: [] });
    expect(pushes('git -C "$(git rev-parse --show-toplevel)" push')[0].dir).toBe(".");
    expect(pushes('cd "$X" && git push')[0]).toEqual({ dir: null, unresolved: "$X", args: [] });
    expect(pushes('cd "$X" && cd sub && git push')[0].unresolved).toBe("$X");
    expect(pushes("git -C $DIR push")[0].unresolved).toBe("$DIR");
    expect(classifyCommand('cd "$X" && git commit -m y').commits).toEqual([{ dir: null, unresolved: "$X" }]);
    expect(classifyCommand('gh pr create --head "$(git branch --show-current)"').prCreates).toEqual([
      { dir: null, rev: "HEAD" },
    ]);
    expect(classifyCommand('gh pr create --head "$B"').prCreates).toEqual([{ dir: null, unresolved: "$B", rev: "HEAD" }]);
  });

  it.each([
    "gh pr create --fill",
    "gh --repo cy6erskunk/tournament-app pr create",
    "gh -R owner/repo pr create",
    "gh --repo=owner/repo pr create --title x",
  ])("detects gh pr create in %j", (cmd) => {
    expect(classifyCommand(cmd).prCreates).toEqual([{ dir: null, rev: "HEAD" }]);
  });

  it("takes the PR's branch from --head", () => {
    expect(classifyCommand("gh pr create --head feat").prCreates[0].rev).toBe("feat");
    expect(classifyCommand("gh pr create -H me:feat").prCreates[0].rev).toBe("feat");
    expect(classifyCommand("gh pr create --head=feat").prCreates[0].rev).toBe("feat");
    expect(classifyCommand("cd x && gh pr create").prCreates[0].dir).toBe("x");
  });

  it.each(["gh pr view", "gh pr list --search create", "gh issue create", "foo pr create"])(
    "doesn't detect gh pr create in %j",
    (cmd) => {
      expect(classifyCommand(cmd).prCreates).toEqual([]);
    },
  );

  it("detects commits, but not a commit inside a message", () => {
    expect(classifyCommand("git add -A && git commit -m x").commits).toHaveLength(1);
    expect(classifyCommand("git -C . commit --amend --no-edit").commits).toEqual([{ dir: "." }]);
    expect(classifyCommand('echo "git commit"').commits).toEqual([]);
  });

  it("detects a commit whose message comes from a heredoc", () => {
    const cmd = "git commit -F - <<'EOF'\nMessage that says git push\nEOF\n";
    expect(classifyCommand(cmd)).toMatchObject({ commits: [{ dir: null }], pushes: [] });
  });
});

describe("expandWord", () => {
  it.each([
    ["feat", "feat"],
    ["$(git branch --show-current)", "HEAD"],
    ["$(git rev-parse --abbrev-ref HEAD)", "HEAD"],
    ["$(git symbolic-ref --short HEAD)", "HEAD"],
    ["$(git branch --show-current):main", "HEAD:main"],
    ["$(git rev-parse --show-toplevel)", "."],
    ["$(git rev-parse --show-toplevel)/sub", "./sub"],
  ])("%j -> %j", (word, expected) => {
    expect(expandWord(word)).toBe(expected);
  });

  it.each(["$BRANCH", "${B}", "$(pwd)", "`git branch --show-current`", "$(git branch --show-current)$X"])(
    "can't evaluate %j",
    (word) => {
      expect(expandWord(word)).toBeNull();
    },
  );
});

describe("pushTargets", () => {
  it.each([
    [[], ["HEAD"]],
    [["origin"], ["HEAD"]],
    [["-u", "origin"], ["HEAD"]],
    [["origin", "feat"], ["feat"]],
    [["origin", "feat:feat", "+other"], ["feat", "other"]],
    [["origin", "HEAD:main"], ["HEAD"]],
    [["origin", "main", ":old"], ["main"]],
    [["-o", "ci.skip", "origin", "feat"], ["feat"]],
    [["--repo", "origin", "feat"], ["HEAD"]],
    [["-u", "origin", "$(git branch --show-current)"], ["HEAD"]],
    [["origin", "+$(git branch --show-current):main"], ["HEAD"]],
  ])("%j pushes %j", (args, revs) => {
    expect(pushTargets(args)).toEqual({ kind: "revs", revs });
  });

  it.each([[["origin", "--delete", "old"]], [["-d", "origin", "old"]], [["origin", ":old", ":older"]]])(
    "%j only deletes",
    (args) => {
      expect(pushTargets(args)).toEqual({ kind: "delete" });
    },
  );

  it.each([
    [["origin", ":"]],
    [["--all", "origin"]],
    [["--mirror"]],
    [["origin", "--tags"]],
    [["--branches"]],
    [["origin", "$BRANCH"]],
  ])(
    "%j can't be resolved to branches",
    (args) => {
      expect(pushTargets(args).kind).toBe("unknown");
    },
  );
});

describe("splitCommands", () => {
  it.each([
    ["git push origin feat 2>&1 | tail -5", [["git", "push", "origin", "feat"], ["tail", "-5"]]],
    ["git push origin feat > /tmp/out 2>&1", [["git", "push", "origin", "feat"]]],
    ["git push 2>&1|tail", [["git", "push"], ["tail"]]],
    ["git push &> log", [["git", "push"]]],
    ["git push origin feat >>log", [["git", "push", "origin", "feat"]]],
    ["git push 2>/dev/null; echo ok", [["git", "push"], ["echo", "ok"]]],
    ["echo a >&2; git push", [["echo", "a"], ["git", "push"]]],
    ["cat < in && git push origin x", [["cat"], ["git", "push", "origin", "x"]]],
    ['echo "a > b" 2', [["echo", "a > b", "2"]]],
  ])("drops redirections and their targets in %j", (cmd, expected) => {
    expect(splitCommands(cmd)).toEqual(expected);
  });

  it("keeps quoted separators in their word and drops heredoc bodies", () => {
    expect(splitCommands(`a "b; \\" c" 'd && e' f`)).toEqual([["a", 'b; " c', "d && e", "f"]]);
    expect(splitCommands("cat <<EOF\nsecret\nEOF\nnext")).toEqual([["cat"], ["next"]]);
    expect(splitCommands("a&&b||c|d;e\nf(g)`h`$(i)")).toEqual(
      ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((w) => [w]),
    );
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

describe("reviewState", { timeout: 30_000 }, () => {
  let repo: TestRepo;
  beforeAll(() => {
    for (const [k, v] of Object.entries(gitEnv)) vi.stubEnv(k, v);
  });
  afterAll(() => vi.unstubAllEnvs());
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

  it("changes the key after a clean rebase over a nearby upstream change (an extra review, never a missed one)", () => {
    // the branch edits line 5 and upstream line 3: within the diff's 3 lines of context
    repo.commit("a.txt", "one\ntwo\nthree\nfour\nFIVE\nsix\nseven\neight\nnine\nten\n");
    const before = reviewState(repo.dir).key;
    repo.run("switch", "-q", "main");
    repo.commit("a.txt", "one\ntwo\nTHREE\nfour\nfive\nsix\nseven\neight\nnine\nten\n");
    repo.run("switch", "-q", "feat");
    repo.run("rebase", "-q", "main");
    expect(reviewState(repo.dir).key).not.toBe(before);
  });

  it("reviews a named branch instead of HEAD", () => {
    repo.commit("b.txt", "feature\n");
    const feat = reviewState(repo.dir);
    repo.run("switch", "-q", "main");
    expect(reviewState(repo.dir).key).toBeNull();
    expect(reviewState(repo.dir, "feat")).toMatchObject({ key: feat.key, head: feat.head, branch: "feat" });
    expect(reviewState(repo.dir, "refs/heads/feat").branch).toBe("feat");
    expect(() => reviewState(repo.dir, "no-such-branch")).toThrow();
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
    // "000-old" sorts first by name, last by date
    writeMarker(repo.dir, "000-old", { verdict: "changes-required", branch: "feat", date: "2026-01-01T00:00:00Z" }, "");
    writeMarker(repo.dir, key, { verdict: "merge", branch: "feat", date: "2026-01-02T00:00:00Z" }, "ok");
    writeMarker(repo.dir, "other", { verdict: "merge", branch: "other", date: "2026-01-03T00:00:00Z" }, "");

    expect(readMarker(repo.dir, key)).toEqual({
      fields: { key, verdict: "merge", branch: "feat", date: "2026-01-02T00:00:00Z" },
      body: "ok",
    });
    expect(readMarker(repo.dir, "missing")).toBeNull();
    expect(readMarker(repo.dir, null)).toBeNull();
    expect(markersForBranch(repo.dir, "feat").map((m) => m.fields.key)).toEqual([key, "000-old"]);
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
    ["scripts/pre-pr/lib.mjs", true],
    ["scripts/create-migration.ts", true],
    [".claude/hooks/pre-pr-guard.mjs", true],
    ["scripts/pre-pr/lib.test.ts", false],
    ["scripts/pre-pr/__tests__/testRepo.ts", false],
    ["scripts/pre-pr/README.md", false],
    [".claude/settings.json", false],
    ["migrations/004_add_pools.ts", false],
  ])("%s -> %s", (file, expected) => {
    expect(isMutable(file)).toBe(expected);
  });
});

describe("selectFiles", () => {
  const exists = (f: string) => !f.includes("missing");

  it("rejects explicit paths that are missing or not mutable", () => {
    expect(
      selectFiles({ explicit: ["src/a.ts", "src/missing.ts", "README.md"], changed: [], exists }),
    ).toEqual({
      files: ["src/a.ts"],
      rejected: [
        { file: "src/missing.ts", reason: "no such file" },
        { file: "README.md", reason: "not a mutable source file" },
      ],
      skipped: [],
    });
  });

  it("mutates changed source files and lists the rest", () => {
    expect(
      selectFiles({ explicit: [], changed: ["src/a.ts", "package.json", "src/missing.ts", "scripts/x.mjs"], exists }),
    ).toEqual({ files: ["src/a.ts", "scripts/x.mjs"], rejected: [], skipped: ["package.json", "src/missing.ts"] });
  });
});

describe("toMutatePattern", () => {
  const route = "src/app/api/t/[tournamentId]/s/[poolsRoundId]/route.ts";

  it("wraps glob characters in one-character classes", () => {
    expect(toMutatePattern(route)).toBe("src/app/api/t/[[]tournamentId[]]/s/[[]poolsRoundId[]]/route.ts");
    expect(toMutatePattern("a*b?c{d}(e)")).toBe("a[*]b[?]c[{]d[}][(]e[)]");
  });

  it("leaves plain paths unchanged", () => {
    expect(toMutatePattern("src/helpers/leaderboardSort.ts")).toBe("src/helpers/leaderboardSort.ts");
  });

  it("matches exactly the original file with Stryker's own file matcher", async () => {
    const { FileMatcher } = await import(
      "../../node_modules/@stryker-mutator/core/dist/src/config/file-matcher.js"
    );
    const matcher = new FileMatcher(toMutatePattern(route), false);
    expect(matcher.matches(route)).toBe(true);
    expect(matcher.matches("src/app/api/t/t/s/p/route.ts")).toBe(false);
    // Unescaped, the brackets are character classes and the file is skipped
    expect(new FileMatcher(route, false).matches(route)).toBe(false);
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

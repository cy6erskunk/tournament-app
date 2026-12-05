// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  actionCount,
  buildEnv,
  DUMMY_POSTGRES_URL,
  formatFacts,
  lintCounts,
  mutationFacts,
  vitestFacts,
} from "./facts.mjs";

const vitestJson = {
  success: false,
  numPassedTests: 2,
  numFailedTests: 1,
  numTotalTests: 3,
  numTotalTestSuites: 5,
  testResults: [
    { assertionResults: [{ status: "passed", fullName: "a ok" }] },
    {
      assertionResults: [
        { status: "passed", fullName: "b ok" },
        { status: "failed", fullName: "b breaks" },
      ],
    },
  ],
};

describe("vitestFacts", () => {
  it("counts test files, not suites, and names failing tests", () => {
    expect(vitestFacts(vitestJson, false)).toEqual({
      ok: false,
      passed: 2,
      failed: 1,
      total: 3,
      files: 2,
      failures: ["b breaks"],
    });
  });

  it("needs both a zero exit and success", () => {
    const passing = { ...vitestJson, success: true };
    expect(vitestFacts(passing, true).ok).toBe(true);
    expect(vitestFacts(passing, false).ok).toBe(false);
  });

  it("keeps the end of the output when there is no report", () => {
    expect(vitestFacts(null, false, "1\n2\n3\n4\n5\n6\n")).toEqual({ ok: false, error: "2\n3\n4\n5\n6" });
  });
});

describe("buildEnv", () => {
  it("adds a dummy POSTGRES_URL only when nothing provides one", () => {
    expect(buildEnv({ A: "1" }, [])).toEqual({ A: "1", POSTGRES_URL: DUMMY_POSTGRES_URL });
    expect(buildEnv({ A: "1" }, ["OTHER=x\n"]).POSTGRES_URL).toBe(DUMMY_POSTGRES_URL);
    expect(buildEnv({ A: "1" }, ["POSTGRES_URL=\n"]).POSTGRES_URL).toBe(DUMMY_POSTGRES_URL);
    expect(buildEnv({ POSTGRES_URL: "real" }, [])).toEqual({ POSTGRES_URL: "real" });
    expect(buildEnv({ A: "1" }, ["X=1\nPOSTGRES_URL=postgres://real\n"])).toEqual({ A: "1" });
    expect(buildEnv({ A: "1" }, ["export POSTGRES_URL='postgres://real'"])).toEqual({ A: "1" });
  });
});

describe("lintCounts and actionCount", () => {
  it("sums eslint results", () => {
    expect(lintCounts([{ errorCount: 1, warningCount: 2 }, { errorCount: 0, warningCount: 3 }])).toEqual({
      errors: 1,
      warnings: 5,
    });
    expect(lintCounts(null)).toBeNull();
  });

  it("counts node and edge actions", () => {
    expect(actionCount({ node: { a: {}, b: {} }, edge: { c: {} }, encryptionKey: "k" })).toBe(3);
    expect(actionCount({ node: { a: {} } })).toBe(1);
    expect(actionCount(null)).toBeNull();
  });
});

describe("mutationFacts", () => {
  const report = {
    files: { "src/a.ts": { mutants: [{ status: "Killed" }, { status: "Survived", location: { start: { line: 1, column: 1 } } }] } },
  };
  const meta = { key: "k", head: "h".repeat(40), dirty: false, files: ["src/a.ts"] };

  it("scores the report and flags it stale for another key or a dirty tree", () => {
    expect(mutationFacts(meta, report, "k")).toEqual({ files: 1, score: 50, undetected: 1, stale: false, head: meta.head });
    expect(mutationFacts(meta, report, "other")?.stale).toBe(true);
    expect(mutationFacts({ ...meta, dirty: true }, report, "k")?.stale).toBe(true);
  });

  it("handles no run and no files", () => {
    expect(mutationFacts(null, null, "k")).toBeNull();
    expect(mutationFacts({ ...meta, files: [] }, null, "k")).toEqual({
      files: 0,
      score: null,
      undetected: 0,
      stale: false,
      head: meta.head,
    });
  });
});

describe("formatFacts", () => {
  const facts = {
    head: "a".repeat(40),
    base: "b".repeat(40),
    baseRef: "origin/main",
    dirty: false,
    tests: vitestFacts(vitestJson, false),
    typecheck: { ok: true },
    lint: { current: { errors: 0, warnings: 3 }, base: null },
    build: { ok: true, actions: 13 },
    mutation: { files: 2, score: 87.5, undetected: 1, stale: true, head: "c".repeat(40) },
  };

  it("prints the table and the failing tests", () => {
    expect(formatFacts(facts)).toBe(
      [
        "PR facts for aaaaaaa (base bbbbbbb, origin/main)",
        "",
        "| Check | Result |",
        "|---|---|",
        "| Tests | ❌ 2/3 passed (2 files) |",
        "| Typecheck | ✅ |",
        "| Lint | 0 errors, 3 warnings (origin/main: failed to run) |",
        "| Build | ✅ |",
        "| Server Actions | 13 |",
        "| Mutation score (changed files) | 87.5%, 1 undetected, 2 files ⚠️ stale (from ccccccc) |",
        "",
        "Failing tests:",
        "- b breaks",
      ].join("\n"),
    );
  });

  it("covers skipped, missing and empty results", () => {
    const out = formatFacts({
      ...facts,
      dirty: true,
      tests: { ok: false, error: "boom" },
      build: null,
      mutation: null,
    });
    expect(out).toContain("⚠️ uncommitted changes");
    expect(out).toContain("| Tests | ❌ boom |");
    expect(out).toContain("| Build | skipped |");
    expect(out).toContain("| Server Actions | n/a |");
    expect(out).toContain("| Mutation score (changed files) | not run (npm run mutate) |");
    expect(formatFacts({ ...facts, mutation: { ...facts.mutation, files: 0, stale: false } })).toContain(
      "| Mutation score (changed files) | no changed source files |",
    );
  });
});

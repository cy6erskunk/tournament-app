#!/usr/bin/env node
// Prints the numbers PR descriptions and review comments quote, so they are
// pasted from command output instead of typed by hand.
//
//   npm run pr-facts                 # everything, including next build
//   npm run pr-facts -- --no-build   # skip the build and the action count
//   npm run pr-facts -- --json
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { git, reviewState, shortSha } from "./lib.mjs";
import { formatScore, META_FILE, readJson, REPORT_FILE, summarizeReport } from "./mutation.mjs";

const cwd = process.cwd();
const { values: opts } = parseArgs({
  options: { "no-build": { type: "boolean" }, json: { type: "boolean" } },
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pr-facts-"));

function run(cmd, args, dir = cwd) {
  const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function progress(msg) {
  if (!opts.json) process.stderr.write(`pr-facts: ${msg}\n`);
}

function tests() {
  progress("vitest");
  const file = path.join(tmp, "vitest.json");
  const r = run("npx", ["vitest", "run", "--reporter=json", `--outputFile=${file}`]);
  const j = readJson(file);
  if (!j) return { ok: false, error: r.out.split("\n").slice(-5).join("\n") };
  return {
    ok: r.ok && j.success,
    passed: j.numPassedTests,
    failed: j.numFailedTests,
    total: j.numTotalTests,
    files: j.testResults.length,
  };
}

function lintIn(dir) {
  const file = path.join(tmp, `eslint-${path.basename(dir)}.json`);
  run(path.join(cwd, "node_modules/.bin/eslint"), [".", "-f", "json", "-o", file], dir);
  const j = readJson(file);
  if (!j) return null;
  return {
    errors: j.reduce((n, f) => n + f.errorCount, 0),
    warnings: j.reduce((n, f) => n + f.warningCount, 0),
  };
}

function lint(baseRef) {
  progress("eslint");
  const current = lintIn(cwd);
  progress(`eslint on ${baseRef}`);
  const baseDir = path.join(tmp, "base");
  let base = null;
  try {
    git(["worktree", "add", "--detach", "--quiet", baseDir, baseRef], cwd);
    fs.symlinkSync(path.join(cwd, "node_modules"), path.join(baseDir, "node_modules"));
    base = lintIn(baseDir);
  } finally {
    try {
      git(["worktree", "remove", "--force", baseDir], cwd);
    } catch {
      // already gone
    }
  }
  return { current, base };
}

function typecheck() {
  progress("typecheck");
  return { ok: run("npm", ["run", "typecheck"]).ok };
}

function build() {
  progress("next build");
  const r = run("npx", ["next", "build"]);
  const manifest = readJson(path.join(cwd, ".next/server/server-reference-manifest.json"));
  const actions = r.ok && manifest
    ? Object.keys(manifest.node ?? {}).length + Object.keys(manifest.edge ?? {}).length
    : null;
  return { ok: r.ok, actions };
}

function mutation(key) {
  const meta = readJson(META_FILE);
  if (!meta) return null;
  const report = meta.files.length ? readJson(REPORT_FILE) : null;
  const summary = report ? summarizeReport(report) : null;
  return {
    files: meta.files.length,
    score: summary?.score ?? null,
    undetected: summary?.undetected ?? 0,
    stale: meta.key !== key || meta.dirty,
    head: meta.head,
  };
}

const state = reviewState(cwd);
const dirty = git(["status", "--porcelain"], cwd) !== "";
const facts = {
  head: state.head,
  base: state.base,
  baseRef: state.baseRef,
  dirty,
  tests: tests(),
  typecheck: typecheck(),
  lint: lint(state.baseRef),
  build: opts["no-build"] ? null : build(),
  mutation: mutation(state.key),
};
fs.rmSync(tmp, { recursive: true, force: true });

if (opts.json) {
  console.log(JSON.stringify(facts, null, 2));
  process.exit(0);
}

const yes = (ok) => (ok ? "✅" : "❌");
const lintText = (l) => (l ? `${l.errors} errors, ${l.warnings} warnings` : "failed to run");
const t = facts.tests;
const rows = [
  ["Tests", t.total === undefined ? `❌ ${t.error}` : `${yes(t.ok)} ${t.passed}/${t.total} passed (${t.files} files)`],
  ["Typecheck", yes(facts.typecheck.ok)],
  ["Lint", `${lintText(facts.lint.current)} (${state.baseRef}: ${lintText(facts.lint.base)})`],
  ["Build", facts.build ? yes(facts.build.ok) : "skipped"],
  ["Server Actions", facts.build?.actions ?? "n/a"],
  [
    "Mutation score (changed files)",
    !facts.mutation
      ? "not run (npm run mutate)"
      : facts.mutation.files === 0
        ? "no changed source files" + (facts.mutation.stale ? ` ⚠️ stale (from ${shortSha(facts.mutation.head)})` : "")
        : `${formatScore(facts.mutation.score)}, ${facts.mutation.undetected} undetected, ${facts.mutation.files} files` +
        (facts.mutation.stale ? ` ⚠️ stale (from ${shortSha(facts.mutation.head)})` : ""),
  ],
];
console.log(`PR facts for ${shortSha(state.head)} (base ${shortSha(state.base)}, ${state.baseRef})`);
if (dirty) console.log("⚠️ uncommitted changes: these numbers are for the working tree, not HEAD");
console.log("\n| Check | Result |\n|---|---|");
for (const [k, v] of rows) console.log(`| ${k} | ${v} |`);

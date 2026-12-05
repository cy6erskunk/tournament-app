#!/usr/bin/env node
// Runs Stryker on the source and tooling files changed since the base ref
// (committed and uncommitted), or on the files given as arguments, then lists the
// mutants no test caught.
//
//   npm run mutate                    # changed source files vs origin/main
//   npm run mutate -- src/foo.ts ...  # explicit files
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { git, reviewState } from "./lib.mjs";
import { formatScore, META_FILE, readJson, REPORT_DIR, REPORT_FILE, selectFiles, STRYKER_BIN, summarizeReport, toMutatePattern } from "./mutation.mjs";

const cwd = process.cwd();

const state = reviewState(cwd);
const explicit = process.argv.slice(2);
const changed = explicit.length
  ? []
  : git(["diff", "--name-only", "--diff-filter=AMR", state.base], cwd).split("\n").filter(Boolean);
const { files, rejected, skipped } = selectFiles({ explicit, changed, exists: (f) => fs.existsSync(f) });

if (rejected.length) {
  for (const r of rejected) console.error(`Can't mutate ${r.file}: ${r.reason}`);
  process.exit(1);
}
if (skipped.length) console.log(`Not mutated (not source, or deleted):\n  ${skipped.join("\n  ")}`);

fs.mkdirSync(REPORT_DIR, { recursive: true });
const meta = {
  key: state.key,
  head: state.head,
  dirty: git(["status", "--porcelain"], cwd) !== "",
  files,
  date: new Date().toISOString(),
};

if (!files.length) {
  fs.rmSync(REPORT_FILE, { force: true });
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2));
  console.log("No changed source files to mutate.");
  process.exit(0);
}

console.log(`Mutating ${files.length} file(s):\n  ${files.join("\n  ")}`);
const run = spawnSync(process.execPath, [STRYKER_BIN, "run", "--mutate", files.map(toMutatePattern).join(",")], {
  cwd,
  stdio: "inherit",
});
if (run.status !== 0) {
  console.error(`stryker exited with ${run.status}`);
  process.exit(run.status ?? 1);
}
fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2));

const summary = summarizeReport(readJson(REPORT_FILE));
console.log(`\nMutation score for changed files: ${formatScore(summary.score)}`);
if (summary.survivors.length) {
  console.log(`Undetected mutants (${summary.survivors.length}):`);
  for (const s of summary.survivors) {
    console.log(`  ${s.file}:${s.line}:${s.column} ${s.status} ${s.mutator} -> ${s.replacement}`);
  }
}

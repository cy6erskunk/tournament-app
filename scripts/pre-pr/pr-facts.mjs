#!/usr/bin/env node
// Prints the numbers PR descriptions and review comments quote, so they are
// pasted from command output instead of typed by hand.
//
//   npm run -s pr-facts              # everything, including next build
//                                    # (with a dummy POSTGRES_URL if unset)
//   npm run pr-facts -- --no-build   # skip the build and the action count
//   npm run pr-facts -- --json
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { actionCount, buildEnv, formatFacts, lintCounts, mutationFacts, vitestFacts } from "./facts.mjs";
import { git, reviewState } from "./lib.mjs";
import { META_FILE, readJson, REPORT_FILE } from "./mutation.mjs";

const cwd = process.cwd();
const { values: opts } = parseArgs({
  options: { "no-build": { type: "boolean" }, json: { type: "boolean" } },
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pr-facts-"));

function run(cmd, args, dir = cwd, env = process.env) {
  const r = spawnSync(cmd, args, { cwd: dir, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function progress(msg) {
  if (!opts.json) process.stderr.write(`pr-facts: ${msg}\n`);
}

function tests() {
  progress("vitest");
  const file = path.join(tmp, "vitest.json");
  const r = run("npx", ["vitest", "run", "--reporter=json", `--outputFile=${file}`]);
  return vitestFacts(readJson(file), r.ok, r.out);
}

function lintIn(dir, name) {
  const file = path.join(tmp, `eslint-${name}.json`);
  run(path.join(cwd, "node_modules/.bin/eslint"), [".", "-f", "json", "-o", file], dir);
  return lintCounts(readJson(file));
}

function lint(baseRef) {
  progress("eslint");
  const current = lintIn(cwd, "current");
  progress(`eslint on ${baseRef}`);
  const baseDir = path.join(tmp, "base");
  let base = null;
  try {
    git(["worktree", "add", "--detach", "--quiet", baseDir, baseRef], cwd);
    fs.symlinkSync(path.join(cwd, "node_modules"), path.join(baseDir, "node_modules"));
    base = lintIn(baseDir, "base");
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
  const dotenv = [".env", ".env.local", ".env.production", ".env.production.local"]
    .map((f) => path.join(cwd, f))
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, "utf8"));
  const r = run("npx", ["next", "build"], cwd, buildEnv(process.env, dotenv));
  const actions = r.ok ? actionCount(readJson(path.join(cwd, ".next/server/server-reference-manifest.json"))) : null;
  return { ok: r.ok, actions };
}

const state = reviewState(cwd);
const meta = readJson(META_FILE);
const facts = {
  head: state.head,
  base: state.base,
  baseRef: state.baseRef,
  dirty: git(["status", "--porcelain"], cwd) !== "",
  tests: tests(),
  typecheck: typecheck(),
  lint: lint(state.baseRef),
  build: opts["no-build"] ? null : build(),
  mutation: mutationFacts(meta, meta?.files.length ? readJson(REPORT_FILE) : null, state.key),
};
fs.rmSync(tmp, { recursive: true, force: true });

console.log(opts.json ? JSON.stringify(facts, null, 2) : formatFacts(facts));

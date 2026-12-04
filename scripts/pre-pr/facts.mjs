// Pure parts of `npm run pr-facts`: turning tool output into facts, and facts
// into the table pasted into PR descriptions and review comments.
import { shortSha } from "./lib.mjs";
import { formatScore, summarizeReport } from "./mutation.mjs";

// next build collects page data, which opens the DB module, so it fails
// without POSTGRES_URL (e.g. in a fresh worktree, where the gitignored .env
// is missing). Any URL will do, since nothing connects during the build.
export const DUMMY_POSTGRES_URL = "postgres://pr-facts:dummy@127.0.0.1:1/pr-facts";

/**
 * The environment for next build: a dummy POSTGRES_URL unless the
 * environment or a .env file (which Next loads, without overriding variables
 * already set) provides one.
 * @param {Record<string, string | undefined>} env
 * @param {string[]} dotenvTexts contents of the .env files in the checkout
 */
export function buildEnv(env, dotenvTexts) {
  if (env.POSTGRES_URL || dotenvTexts.some((t) => /^\s*(export\s+)?POSTGRES_URL\s*=\s*\S/m.test(t))) return env;
  return { ...env, POSTGRES_URL: DUMMY_POSTGRES_URL };
}

/**
 * @param {any} json vitest --reporter=json output, or null if it didn't run
 * @param {boolean} exitOk whether vitest exited 0
 * @param {string} output vitest's console output, for when there is no JSON
 */
export function vitestFacts(json, exitOk, output = "") {
  if (!json) return { ok: false, error: output.trim().split("\n").slice(-5).join("\n") };
  return {
    ok: exitOk && json.success,
    passed: json.numPassedTests,
    failed: json.numFailedTests,
    total: json.numTotalTests,
    files: json.testResults.length,
    failures: json.testResults.flatMap((f) =>
      f.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName),
    ),
  };
}

/** @param {any} json eslint -f json output */
export function lintCounts(json) {
  if (!json) return null;
  return {
    errors: json.reduce((n, f) => n + f.errorCount, 0),
    warnings: json.reduce((n, f) => n + f.warningCount, 0),
  };
}

/** @param {any} manifest .next/server/server-reference-manifest.json */
export function actionCount(manifest) {
  if (!manifest) return null;
  return Object.keys(manifest.node ?? {}).length + Object.keys(manifest.edge ?? {}).length;
}

/**
 * @param {any} meta reports/mutation/meta.json, written by npm run mutate
 * @param {any} report Stryker's mutation.json
 * @param {string | null} key the current review key
 */
export function mutationFacts(meta, report, key) {
  if (!meta) return null;
  const summary = meta.files.length && report ? summarizeReport(report) : null;
  return {
    files: meta.files.length,
    score: summary?.score ?? null,
    undetected: summary?.undetected ?? 0,
    stale: meta.key !== key || meta.dirty,
    head: meta.head,
  };
}

const yes = (ok) => (ok ? "✅" : "❌");
const lintText = (l) => (l ? `${l.errors} errors, ${l.warnings} warnings` : "failed to run");

function mutationText(m) {
  if (!m) return "not run (npm run mutate)";
  const text =
    m.files === 0
      ? "no changed source files"
      : `${formatScore(m.score)}, ${m.undetected} undetected, ${m.files} files`;
  return text + (m.stale ? ` ⚠️ stale (from ${shortSha(m.head)})` : "");
}

export function formatFacts(facts) {
  const t = facts.tests;
  const rows = [
    ["Tests", t.total === undefined ? `❌ ${t.error}` : `${yes(t.ok)} ${t.passed}/${t.total} passed (${t.files} files)`],
    ["Typecheck", yes(facts.typecheck.ok)],
    ["Lint", `${lintText(facts.lint.current)} (${facts.baseRef}: ${lintText(facts.lint.base)})`],
    ["Build", facts.build ? yes(facts.build.ok) : "skipped"],
    ["Server Actions", facts.build?.actions ?? "n/a"],
    ["Mutation score (changed files)", mutationText(facts.mutation)],
  ];
  const lines = [`PR facts for ${shortSha(facts.head)} (base ${shortSha(facts.base)}, ${facts.baseRef})`];
  if (facts.dirty) lines.push("⚠️ uncommitted changes: these numbers are for the working tree, not HEAD");
  lines.push("", "| Check | Result |", "|---|---|");
  for (const [k, v] of rows) lines.push(`| ${k} | ${v} |`);
  if (t.failures?.length) {
    lines.push("", "Failing tests:", ...t.failures.map((name) => `- ${name}`));
  }
  return lines.join("\n");
}

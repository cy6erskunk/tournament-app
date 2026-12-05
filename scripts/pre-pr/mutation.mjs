// Reading Stryker's JSON report (reports/mutation/mutation.json).
import fs from "node:fs";
import path from "node:path";

export const REPORT_DIR = "reports/mutation";
export const REPORT_FILE = path.join(REPORT_DIR, "mutation.json");
export const META_FILE = path.join(REPORT_DIR, "meta.json");

// Files Stryker should mutate: app source, and the tooling in scripts/ and
// .claude/hooks/. Not tests, test helpers (__tests__/), types or translations.
export function isMutable(file) {
  if (/\.test\.[cm]?[jt]sx?$/.test(file) || /\.d\.ts$/.test(file) || file.includes("/__tests__/")) {
    return false;
  }
  if (/^src\/.*\.tsx?$/.test(file)) {
    return !file.startsWith("src/types/") && !file.startsWith("src/languages/");
  }
  return /^scripts\/.*\.(mjs|ts)$/.test(file) || /^\.claude\/hooks\/.*\.mjs$/.test(file);
}

/**
 * The files to mutate. Explicit paths that don't exist or can't be mutated
 * are errors (`rejected`), so a typo doesn't pass for "nothing to mutate";
 * changed files that aren't mutable are listed in `skipped`.
 * @param {{ explicit: string[], changed: string[], exists: (file: string) => boolean }} input
 */
export function selectFiles({ explicit, changed, exists }) {
  if (explicit.length) {
    const rejected = explicit
      .map((file) => ({ file, reason: !exists(file) ? "no such file" : !isMutable(file) ? "not a mutable source file" : null }))
      .filter((r) => r.reason !== null);
    return { files: explicit.filter((f) => exists(f) && isMutable(f)), rejected, skipped: [] };
  }
  const files = changed.filter((f) => exists(f) && isMutable(f));
  return { files, rejected: [], skipped: changed.filter((f) => !files.includes(f)) };
}

/**
 * A file path as a literal Stryker `--mutate` pattern. Stryker reads each entry
 * as a glob, so Next.js route segments like `[tournamentId]` would otherwise be
 * character classes that match nothing, and the file would be silently skipped.
 * Glob characters are wrapped in one-character classes (`[[]`): Stryker turns
 * backslashes into slashes, so `\[` can't be used to escape them.
 * @param {string} file
 */
export function toMutatePattern(file) {
  return file.replace(/[*?[\]{}()]/g, "[$&]");
}

/** Stryker's CLI, run with node directly: `npx` would expand `[[]` back into `[`. */
export const STRYKER_BIN = "node_modules/@stryker-mutator/core/bin/stryker.js";

const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

// Score as Stryker computes it: detected / (detected + undetected).
// Compile and runtime errors and ignored mutants don't count.
export function summarizeReport(report) {
  const files = [];
  const survivors = [];
  let detected = 0;
  let undetected = 0;
  for (const [file, { mutants }] of Object.entries(report.files ?? {})) {
    let d = 0;
    let u = 0;
    for (const m of mutants) {
      if (DETECTED.has(m.status)) d++;
      if (UNDETECTED.has(m.status)) {
        u++;
        survivors.push({
          file,
          line: m.location.start.line,
          column: m.location.start.column,
          status: m.status,
          mutator: m.mutatorName,
          replacement: m.replacement,
        });
      }
    }
    detected += d;
    undetected += u;
    files.push({ file, detected: d, undetected: u, score: score(d, u) });
  }
  return { score: score(detected, undetected), detected, undetected, files, survivors };
}

function score(d, u) {
  return d + u === 0 ? null : Math.round((1000 * d) / (d + u)) / 10;
}

export function formatScore(s) {
  return s === null ? "n/a (no mutants)" : `${s}%`;
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

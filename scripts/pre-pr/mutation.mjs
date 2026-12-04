// Reading Stryker's JSON report (reports/mutation/mutation.json).
import fs from "node:fs";
import path from "node:path";

export const REPORT_DIR = "reports/mutation";
export const REPORT_FILE = path.join(REPORT_DIR, "mutation.json");
export const META_FILE = path.join(REPORT_DIR, "meta.json");

// Files Stryker should mutate: source, not tests, types or translations.
export function isMutable(file) {
  return (
    /^src\/.*\.tsx?$/.test(file) &&
    !/\.test\.tsx?$/.test(file) &&
    !/\.d\.ts$/.test(file) &&
    !file.startsWith("src/types/") &&
    !file.startsWith("src/languages/")
  );
}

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

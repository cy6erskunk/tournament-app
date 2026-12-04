// Shared helpers for the /pre-pr review workflow: the review key, review
// markers, and Bash command classification for the Claude Code hooks.
// Plain ESM with no dependencies, because the hook runs on every Bash call.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const VERDICTS = ["merge", "changes-required", "skipped"];

export function baseRef() {
  return process.env.PRE_PR_BASE || "origin/main";
}

export function git(args, cwd, input) {
  return execFileSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  }).trimEnd();
}

// The key identifies the branch's own changes, not its commits: a clean
// rebase keeps it, while a new commit or a conflict resolution that changes
// the diff produces a new one. Returns key null when the branch has no diff.
export function reviewState(cwd) {
  const ref = baseRef();
  const base = git(["merge-base", ref, "HEAD"], cwd);
  const head = git(["rev-parse", "HEAD"], cwd);
  const baseTip = git(["rev-parse", ref], cwd);
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  const diff = git(["diff", "--no-color", "--no-ext-diff", base, head], cwd);
  let key = null;
  if (diff) {
    const out = git(["patch-id", "--stable"], cwd, diff + "\n");
    key = out.split(" ")[0] || null;
  }
  return { key, base, head, baseTip, branch, baseRef: ref };
}

// Markers live next to the main checkout's .git, so every worktree of the
// repo shares them.
export function reviewsDir(cwd) {
  const common = git(["rev-parse", "--git-common-dir"], cwd);
  return path.join(path.resolve(cwd, common), "..", ".claude", "reviews");
}

export function markerPath(cwd, key) {
  return path.join(reviewsDir(cwd), `${key}.md`);
}

/** @typedef {{ fields: Record<string, string>, body: string }} Marker */

/**
 * @param {Record<string, unknown>} fields
 * @param {string} [body]
 */
export function formatMarker(fields, body = "") {
  const lines = Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${String(v).replace(/\r?\n/g, " ")}`);
  return `---\n${lines.join("\n")}\n---\n\n${body.trim()}\n`;
}

/**
 * @param {string} text
 * @returns {Marker | null}
 */
export function parseMarker(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  /** @type {Record<string, string>} */
  const fields = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { fields, body: m[2].trim() };
}

export function readMarker(cwd, key) {
  if (!key) return null;
  try {
    return parseMarker(fs.readFileSync(markerPath(cwd, key), "utf8"));
  } catch {
    return null;
  }
}

export function writeMarker(cwd, key, fields, body) {
  const dir = reviewsDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  const file = markerPath(cwd, key);
  fs.writeFileSync(file, formatMarker({ key, ...fields }, body));
  fs.appendFileSync(
    path.join(dir, "log.tsv"),
    [fields.date, fields.branch, key, fields.verdict, fields.reason ?? ""]
      .join("\t")
      .concat("\n"),
  );
  return file;
}

/**
 * Markers for a branch, newest first.
 * @param {string} cwd
 * @param {string} branch
 * @returns {Marker[]}
 */
export function markersForBranch(cwd, branch) {
  const dir = reviewsDir(cwd);
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".md"));
  } catch {
    return [];
  }
  return names
    .map((n) => parseMarker(fs.readFileSync(path.join(dir, n), "utf8")))
    .filter(/** @returns {m is Marker} */ (m) => m !== null && m.fields.branch === branch)
    .sort((a, b) => (b.fields.date ?? "").localeCompare(a.fields.date ?? ""));
}

// Remove quoted strings and heredoc bodies so that text such as a commit
// message mentioning "git push" isn't mistaken for a command.
export function stripQuoted(command) {
  let out = command.replace(
    /<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g,
    " ",
  );
  out = out.replace(/'[^']*'/g, "''");
  out = out.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  return out;
}

// Splits on shell separators and returns the words of each simple command,
// with leading env assignments and wrappers (env, command, sudo...) removed.
function simpleCommands(command) {
  return stripQuoted(command)
    .split(/&&|\|\||[;|&\n()`]|\$\(/)
    .map((part) => {
      const words = part.trim().split(/\s+/).filter(Boolean);
      while (
        words.length &&
        (/^\w+=/.test(words[0]) ||
          ["env", "command", "exec", "sudo", "time", "nohup"].includes(words[0]))
      ) {
        words.shift();
      }
      return words;
    })
    .filter((w) => w.length);
}

// git global options that take a separate value (git -C dir push).
const GIT_OPTS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
  "--config-env",
]);

function gitSubcommand(words) {
  if (path.basename(words[0]) !== "git") return null;
  let i = 1;
  while (i < words.length && words[i].startsWith("-")) {
    i += GIT_OPTS_WITH_VALUE.has(words[i]) ? 2 : 1;
  }
  return i < words.length ? { sub: words[i], rest: words.slice(i + 1) } : null;
}

export function classifyCommand(command) {
  const result = { push: false, pushOnlyDeletes: true, prCreate: false, commit: false };
  for (const words of simpleCommands(command)) {
    const g = gitSubcommand(words);
    if (g?.sub === "push") {
      result.push = true;
      const deletes =
        g.rest.some((a) => a === "-d" || a === "--delete") ||
        (g.rest.filter((a) => !a.startsWith("-")).length > 1 &&
          g.rest.filter((a) => !a.startsWith("-")).slice(1).every((r) => r.startsWith(":")));
      if (!deletes) result.pushOnlyDeletes = false;
    }
    if (g?.sub === "commit") result.commit = true;
    if (path.basename(words[0]) === "gh") {
      const args = words.slice(1).filter((a, i, arr) => {
        // drop "--repo x" / "-R x" so they can precede the subcommand
        if (a === "--repo" || a === "-R") return false;
        if (i > 0 && (arr[i - 1] === "--repo" || arr[i - 1] === "-R")) return false;
        return !a.startsWith("--repo=");
      });
      if (args[0] === "pr" && args[1] === "create") result.prCreate = true;
    }
  }
  if (!result.push) result.pushOnlyDeletes = false;
  return result;
}

/**
 * PR comment: verdict in the title, findings collapsed.
 * @param {{ verdict: string, from: string, head: string, headline?: string, body?: string, reason?: string }} review
 */
export function commentBody({ verdict, from, head, headline, body, reason }) {
  const range = `${shortSha(from)}..${shortSha(head)}`;
  if (verdict === "skipped") {
    return `## ⏭️ Adversarial review skipped (${range})\n\nReason: ${reason}\n`;
  }
  const title =
    verdict === "merge"
      ? "✅ Adversarial review: recommended to merge"
      : "⚠️ Adversarial review: changes required";
  return `## ${title} (${range})\n\n<details>\n<summary>${headline}</summary>\n\n${(body ?? "").trim()}\n</details>\n`;
}

export function shortSha(sha) {
  return sha ? sha.slice(0, 7) : "";
}

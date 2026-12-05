// Shared helpers for the /pre-pr review workflow: the review key, review
// markers, and Bash command classification for the Claude Code hooks.
// Plain ESM with no dependencies, because the hook runs on every Bash call.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

// The key identifies the branch's own changes, not its commits, so a clean
// rebase usually keeps it. A new commit or a conflict resolution that changes
// the diff produces a new one, and so does upstream changing lines within the
// diff's context (3 lines) of the branch's hunks: that only costs an extra
// review. Returns key null when the branch has no diff.
// `rev` is the revision under review: HEAD, or a branch being pushed.
export function reviewState(cwd, rev = "HEAD") {
  const ref = baseRef();
  if (rev.startsWith("-")) throw new Error(`not a revision: ${rev}`);
  // one rev-parse for all three: git spawns add up in the hook and in tests
  const [head, baseTip, current] = git(
    ["rev-parse", `${rev}^{commit}`, `${ref}^{commit}`, "--abbrev-ref", "HEAD", "--"],
    cwd,
  ).split("\n");
  const base = git(["merge-base", baseTip, head], cwd);
  const branch = rev === "HEAD" ? current : rev.replace(/^refs\/heads\//, "");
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

// Heredoc bodies are data (commit messages, PR bodies), not commands.
function stripHeredocs(command) {
  return command.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g, " ");
}

// Reads a quoted string starting after its opening quote; returns the text
// and the index of the closing quote. Backslash escapes apply when `escapes`.
function readQuoted(src, from, quote, escapes) {
  let text = "";
  let i = from;
  while (i < src.length && src[i] !== quote) {
    if (escapes && src[i] === "\\" && i + 1 < src.length) {
      text += src[i + 1];
      i += 2;
    } else {
      text += src[i++];
    }
  }
  return { text, end: i };
}

// Splits a command line into simple commands, each a list of words with
// quotes removed. Scans left to right so that quotes nest the way the shell
// reads them: a separator or apostrophe inside a quoted string stays part of
// its word.
export function splitCommands(command) {
  const src = stripHeredocs(command);
  const commands = [];
  let words = [];
  let word = null;
  let target = false; // the next word is a redirection target, not an argument
  const endWord = () => {
    if (word !== null) {
      if (!target) words.push(word);
      target = false;
    }
    word = null;
  };
  const endCommand = () => {
    endWord();
    target = false;
    if (words.length) commands.push(words);
    words = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      word = (word ?? "") + (src[i + 1] === "\n" ? "" : (src[i + 1] ?? ""));
      i++;
    } else if (c === "'" || c === '"' || (c === "$" && src[i + 1] === "'")) {
      const ansi = c === "$";
      const q = readQuoted(src, i + (ansi ? 2 : 1), ansi ? "'" : c, c !== "'");
      word = (word ?? "") + q.text;
      i = q.end;
    } else if (c === "$" && src[i + 1] === "(") {
      endCommand();
      i++;
    } else if (c === ">" || c === "<" || (c === "&" && src[i + 1] === ">")) {
      // A redirection (2>&1, > out, &>> log, < in): drop the fd number
      // written right before it, the operator and its target word.
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      let j = i + 1;
      while (j < src.length && "<>&|".includes(src[j])) j++;
      i = j - 1;
      target = true;
    } else if (";&|()`\n".includes(c)) {
      endCommand();
    } else if (c === " " || c === "\t") {
      endWord();
    } else {
      word = (word ?? "") + c;
    }
  }
  endCommand();
  return commands;
}

const WRAPPERS = new Set(["env", "command", "exec", "sudo", "time", "nohup"]);

// Simple commands with leading env assignments and wrappers removed.
function simpleCommands(command) {
  return splitCommands(command)
    .map((words) => {
      let i = 0;
      while (i < words.length && (/^\w+=/.test(words[i]) || WRAPPERS.has(words[i]))) i++;
      return words.slice(i);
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

function joinDir(dir, next) {
  if (!next) return dir;
  if (next === "~" || next.startsWith("~/")) next = path.join(os.homedir(), next.slice(1));
  return dir && !path.isAbsolute(next) ? path.join(dir, next) : next;
}

// Command substitutions whose value the guard knows: the current branch
// (pushed as HEAD) and the repo's top level (checked from the same repo).
const KNOWN_EXPANSIONS = [
  [/\$\(git (?:branch --show-current|rev-parse --abbrev-ref HEAD|symbolic-ref --short HEAD)\)/g, "HEAD"],
  [/\$\(git rev-parse --show-toplevel\)/g, "."],
];

/**
 * A word with the known command substitutions replaced, or null when it still
 * holds a shell expansion (`$VAR`, `$(...)`, backticks) the guard can't
 * evaluate. Quotes are already removed, so a `$` in single quotes counts too.
 * @param {string} word
 */
export function expandWord(word) {
  let out = word;
  for (const [re, value] of KNOWN_EXPANSIONS) out = out.replace(re, value);
  return /[$`]/.test(out) ? null : out;
}

/**
 * @typedef {{ dir: string | null, unresolved?: string }} Where
 * The directory a command runs in (null: the hook's cwd), or the word that
 * names it through a shell expansion the guard can't evaluate.
 */

/** @returns {Where} */
function changeDir(where, word) {
  if (where.unresolved) return where;
  const dir = expandWord(word);
  return dir === null ? { dir: null, unresolved: word } : { dir: joinDir(where.dir, dir) };
}

// The git subcommand of a simple command, its arguments, and where it runs:
// `git -C` relative to `where`, the directory from an earlier `cd`.
function gitSubcommand(words, where) {
  if (path.basename(words[0]) !== "git") return null;
  let i = 1;
  while (i < words.length && words[i].startsWith("-")) {
    if (words[i] === "-C") where = changeDir(where, words[i + 1] ?? "");
    i += GIT_OPTS_WITH_VALUE.has(words[i]) ? 2 : 1;
  }
  return i < words.length ? { sub: words[i], rest: words.slice(i + 1), where } : null;
}

// git push options that take a separate value.
const PUSH_OPTS_WITH_VALUE = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);

/**
 * What a `git push` sends, from its arguments:
 * - { kind: "revs", revs }: the local revisions pushed (HEAD without refspecs)
 * - { kind: "delete" }: it only deletes remote branches
 * - { kind: "unknown", reason }: the pushed commits can't be told from the
 *   command line (--all, --mirror, --tags, a matching push `:`, a refspec
 *   with a shell expansion other than the current branch)
 * @param {string[]} args
 */
export function pushTargets(args) {
  const positional = [];
  let deleteFlag = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (["--all", "--branches", "--mirror", "--tags"].includes(a)) {
      return { kind: "unknown", reason: `${a} pushes more than the current branch` };
    }
    if (a === "-d" || a === "--delete") deleteFlag = true;
    else if (PUSH_OPTS_WITH_VALUE.has(a)) i++;
    else if (!a.startsWith("-")) positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (deleteFlag) return { kind: "delete" };
  if (!refspecs.length) return { kind: "revs", revs: ["HEAD"] };
  const revs = [];
  for (const raw of refspecs) {
    const spec = expandWord(raw.replace(/^\+/, ""));
    if (spec === null) {
      return { kind: "unknown", reason: `\`${raw}\` uses a shell expansion the guard can't evaluate` };
    }
    if (spec === ":") return { kind: "unknown", reason: "`:` pushes every matching branch" };
    if (spec.startsWith(":")) continue; // deletes a remote branch
    revs.push(spec.split(":")[0]);
  }
  return revs.length ? { kind: "revs", revs } : { kind: "delete" };
}

/**
 * Finds the pushes, PR creations and commits in a Bash command, each with
 * where it runs (from a preceding `cd` or `git -C`; dir null means the hook's
 * cwd). The directory from `cd` carries over to later commands of the line,
 * which is right for `cd x && git push`, the common shape.
 * @param {string} command
 */
export function classifyCommand(command) {
  /** @type {{ pushes: (Where & { args: string[] })[], prCreates: (Where & { rev: string })[], commits: Where[] }} */
  const result = { pushes: [], prCreates: [], commits: [] };
  /** @type {Where} */
  let where = { dir: null };
  for (const words of simpleCommands(command)) {
    if (words[0] === "cd") {
      where = changeDir(where, words[1] ?? "~");
      continue;
    }
    const g = gitSubcommand(words, where);
    if (g?.sub === "push") result.pushes.push({ ...g.where, args: g.rest });
    if (g?.sub === "commit") result.commits.push({ ...g.where });
    if (path.basename(words[0]) === "gh") {
      const args = words.slice(1).filter((a, i, arr) => {
        // drop "--repo x" / "-R x" so they can precede the subcommand
        if (a === "--repo" || a === "-R") return false;
        if (i > 0 && (arr[i - 1] === "--repo" || arr[i - 1] === "-R")) return false;
        return !a.startsWith("--repo=");
      });
      if (args[0] === "pr" && args[1] === "create") {
        const h = args.findIndex((a) => a === "--head" || a === "-H");
        const eq = args.find((a) => a.startsWith("--head="));
        const raw = h >= 0 ? args[h + 1] : eq?.slice("--head=".length);
        const head = raw === undefined ? "HEAD" : expandWord(raw);
        // --head may be owner:branch for a fork
        result.prCreates.push(
          head === null
            ? { dir: where.dir, unresolved: raw, rev: "HEAD" }
            : { ...where, rev: head.split(":").pop() || "HEAD" },
        );
      }
    }
  }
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

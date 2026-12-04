#!/usr/bin/env node
// Review markers for the /pre-pr workflow.
//
//   node scripts/pre-pr/cli.mjs status [--json]
//   node scripts/pre-pr/cli.mjs key
//   node scripts/pre-pr/cli.mjs record --verdict merge|changes-required \
//       --summary <file> --headline "<one line>" [--from <sha>]
//   node scripts/pre-pr/cli.mjs skip --reason "<why no review is needed>"
//   node scripts/pre-pr/cli.mjs comment [--pr <number>] [--dry-run]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  commentBody,
  git,
  markersForBranch,
  readMarker,
  reviewState,
  reviewsDir,
  shortSha,
  writeMarker,
} from "./lib.mjs";

// Where the current command runs and where its output goes; set by runCli.
let ctx = { cwd: process.cwd(), log: console.log, error: console.error };

class CliError extends Error {}

function fail(msg) {
  throw new CliError(msg);
}

// For commands that record or post a review: the marker is matched to its
// branch by name, so a detached HEAD (e.g. the review worktree) won't do.
function requireKey(state) {
  if (state.branch === "HEAD") {
    fail(
      "HEAD is detached. Run this from the checkout of the branch under review " +
        "(not from the review worktree), so the review is recorded for that branch.",
    );
  }
  if (!state.key) fail(`No changes between ${state.baseRef} and HEAD; nothing to review.`);
}

function commentPath(key) {
  return path.join(reviewsDir(ctx.cwd), `${key}.comment.md`);
}

function githubRepo() {
  const url = git(["remote", "get-url", "origin"], ctx.cwd);
  const m = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(url);
  if (!m) fail(`origin (${url}) is not a GitHub remote`);
  return m[1];
}

function status(json) {
  const state = reviewState(ctx.cwd);
  const marker = readMarker(ctx.cwd, state.key);
  const last = markersForBranch(ctx.cwd, state.branch)[0] ?? null;
  const changedFiles = state.key
    ? git(["diff", "--name-only", state.base, state.head], ctx.cwd).split("\n")
    : [];
  const info = {
    ...state,
    reviewed: Boolean(marker),
    verdict: marker?.fields.verdict ?? null,
    baseMoved: Boolean(marker && marker.fields.base !== state.base),
    lastReview: last
      ? { verdict: last.fields.verdict, base: last.fields.base, head: last.fields.head, key: last.fields.key }
      : null,
    changedFiles,
  };
  if (json) {
    ctx.log(JSON.stringify(info, null, 2));
    return;
  }
  ctx.log(`branch:   ${state.branch}`);
  ctx.log(`range:    ${shortSha(state.base)}..${shortSha(state.head)} (base ${state.baseRef})`);
  ctx.log(`key:      ${state.key ?? "(no changes)"}`);
  ctx.log(`reviewed: ${marker ? `yes, ${marker.fields.verdict}` : "no"}`);
  if (info.baseMoved) ctx.log(`note:     reviewed on base ${shortSha(marker.fields.base)}; re-run tests/build`);
  if (!marker && last) {
    ctx.log(`last:     ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} (${last.fields.verdict})`);
    const isAncestor = (() => {
      try {
        git(["merge-base", "--is-ancestor", last.fields.head, state.head], ctx.cwd);
        return true;
      } catch {
        return false;
      }
    })();
    ctx.log(
      isAncestor
        ? `delta:    git diff ${shortSha(last.fields.head)}..${shortSha(state.head)}`
        : `delta:    git range-diff ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} ${shortSha(state.base)}..${shortSha(state.head)}`,
    );
  }
  ctx.log(`files:    ${changedFiles.length}`);
}

function record(opts) {
  if (!["merge", "changes-required"].includes(opts.verdict)) {
    fail("--verdict must be merge or changes-required");
  }
  if (!opts.summary) fail("--summary <file> is required");
  if (!opts.headline) fail('--headline "<one line>" is required');
  const state = reviewState(ctx.cwd);
  requireKey(state);
  const body = fs.readFileSync(path.resolve(ctx.cwd, opts.summary), "utf8");
  const from = opts.from ? git(["rev-parse", opts.from], ctx.cwd) : state.base;
  const fields = {
    verdict: opts.verdict,
    branch: state.branch,
    base: state.base,
    head: state.head,
    from,
    date: new Date().toISOString(),
    headline: opts.headline,
  };
  const file = writeMarker(ctx.cwd, state.key, fields, body);
  fs.writeFileSync(commentPath(state.key), commentBody({ ...fields, body }));
  ctx.log(`Recorded ${opts.verdict} review: ${file}`);
  ctx.log(`PR comment: ${commentPath(state.key)}`);
}

function skip(opts) {
  if (!opts.reason?.trim()) fail('--reason "<why>" is required');
  const state = reviewState(ctx.cwd);
  requireKey(state);
  const fields = {
    verdict: "skipped",
    branch: state.branch,
    base: state.base,
    head: state.head,
    from: state.base,
    date: new Date().toISOString(),
    reason: opts.reason.trim(),
  };
  const file = writeMarker(ctx.cwd, state.key, fields, `Review skipped: ${fields.reason}`);
  fs.writeFileSync(commentPath(state.key), commentBody(fields));
  ctx.log(`Recorded skip: ${file}`);
  ctx.log(`PR comment: ${commentPath(state.key)}`);
}

function comment(opts) {
  const state = reviewState(ctx.cwd);
  requireKey(state);
  const file = commentPath(state.key);
  if (!fs.existsSync(file)) fail(`No review recorded for the current change. Run /pre-pr first.`);
  const repo = githubRepo();
  let pr = opts.pr;
  if (!pr) {
    // Only an open PR: a reused branch name can also match merged or closed ones.
    let out;
    try {
      out = execFileSync(
        "gh",
        ["pr", "list", "--repo", repo, "--head", state.branch, "--state", "open", "--json", "number", "--jq", ".[0].number // empty"],
        { cwd: ctx.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
    } catch (err) {
      fail(`gh pr list failed: ${String(err.stderr || err.message).trim()}`);
    }
    if (!out) {
      ctx.log(`No open PR for ${state.branch} in ${repo} yet; post the comment after gh pr create.`);
      return;
    }
    pr = out;
  }
  const args = ["pr", "comment", String(pr), "--repo", repo, "--body-file", file];
  if (opts["dry-run"]) {
    ctx.log(`gh ${args.join(" ")}`);
    return;
  }
  execFileSync("gh", args, { cwd: ctx.cwd, stdio: "inherit" });
}

/**
 * Runs one CLI command and returns its exit code. Exported for tests, which
 * call it in-process (starting a Node process per check is slow).
 * @param {string[]} argv
 * @param {{ cwd?: string, log?: (s: string) => void, error?: (s: string) => void }} [opts]
 */
export function runCli(argv, opts = {}) {
  ctx = { cwd: opts.cwd ?? process.cwd(), log: opts.log ?? console.log, error: opts.error ?? console.error };
  const [sub, ...rest] = argv;
  try {
    const { values } = parseArgs({
      args: rest,
      options: {
        json: { type: "boolean" },
        verdict: { type: "string" },
        summary: { type: "string" },
        headline: { type: "string" },
        from: { type: "string" },
        reason: { type: "string" },
        pr: { type: "string" },
        "dry-run": { type: "boolean" },
      },
    });
    switch (sub) {
      case "status":
        status(values.json);
        break;
      case "key": {
        const state = reviewState(ctx.cwd);
        requireKey(state);
        ctx.log(state.key);
        break;
      }
      case "record":
        record(values);
        break;
      case "skip":
        skip(values);
        break;
      case "comment":
        comment(values);
        break;
      default:
        fail("usage: cli.mjs status|key|record|skip|comment (see the header of this file)");
    }
    return 0;
  } catch (err) {
    if (!(err instanceof CliError) && !(err instanceof TypeError && "code" in err)) throw err;
    ctx.error(err.message);
    return 1;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}

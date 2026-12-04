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

const cwd = process.cwd();

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function requireKey(state) {
  if (!state.key) fail(`No changes between ${state.baseRef} and HEAD; nothing to review.`);
}

function commentPath(key) {
  return path.join(reviewsDir(cwd), `${key}.comment.md`);
}

function githubRepo() {
  const url = git(["remote", "get-url", "origin"], cwd);
  const m = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(url);
  if (!m) fail(`origin (${url}) is not a GitHub remote`);
  return m[1];
}

function status(json) {
  const state = reviewState(cwd);
  const marker = readMarker(cwd, state.key);
  const last = markersForBranch(cwd, state.branch)[0] ?? null;
  const changedFiles = state.key
    ? git(["diff", "--name-only", state.base, state.head], cwd).split("\n")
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
    console.log(JSON.stringify(info, null, 2));
    return;
  }
  console.log(`branch:   ${state.branch}`);
  console.log(`range:    ${shortSha(state.base)}..${shortSha(state.head)} (base ${state.baseRef})`);
  console.log(`key:      ${state.key ?? "(no changes)"}`);
  console.log(`reviewed: ${marker ? `yes, ${marker.fields.verdict}` : "no"}`);
  if (info.baseMoved) console.log(`note:     reviewed on base ${shortSha(marker.fields.base)}; re-run tests/build`);
  if (!marker && last) {
    console.log(`last:     ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} (${last.fields.verdict})`);
    const isAncestor = (() => {
      try {
        git(["merge-base", "--is-ancestor", last.fields.head, state.head], cwd);
        return true;
      } catch {
        return false;
      }
    })();
    console.log(
      isAncestor
        ? `delta:    git diff ${shortSha(last.fields.head)}..${shortSha(state.head)}`
        : `delta:    git range-diff ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} ${shortSha(state.base)}..${shortSha(state.head)}`,
    );
  }
  console.log(`files:    ${changedFiles.length}`);
}

function record(opts) {
  if (!["merge", "changes-required"].includes(opts.verdict)) {
    fail("--verdict must be merge or changes-required");
  }
  if (!opts.summary) fail("--summary <file> is required");
  if (!opts.headline) fail('--headline "<one line>" is required');
  const state = reviewState(cwd);
  requireKey(state);
  const body = fs.readFileSync(opts.summary, "utf8");
  const from = opts.from ? git(["rev-parse", opts.from], cwd) : state.base;
  const fields = {
    verdict: opts.verdict,
    branch: state.branch,
    base: state.base,
    head: state.head,
    from,
    date: new Date().toISOString(),
    headline: opts.headline,
  };
  const file = writeMarker(cwd, state.key, fields, body);
  fs.writeFileSync(commentPath(state.key), commentBody({ ...fields, body }));
  console.log(`Recorded ${opts.verdict} review: ${file}`);
  console.log(`PR comment: ${commentPath(state.key)}`);
}

function skip(opts) {
  if (!opts.reason?.trim()) fail('--reason "<why>" is required');
  const state = reviewState(cwd);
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
  const file = writeMarker(cwd, state.key, fields, `Review skipped: ${fields.reason}`);
  fs.writeFileSync(commentPath(state.key), commentBody(fields));
  console.log(`Recorded skip: ${file}`);
  console.log(`PR comment: ${commentPath(state.key)}`);
}

function comment(opts) {
  const state = reviewState(cwd);
  requireKey(state);
  const file = commentPath(state.key);
  if (!fs.existsSync(file)) fail(`No review recorded for the current change. Run /pre-pr first.`);
  const repo = githubRepo();
  let pr = opts.pr;
  if (!pr) {
    try {
      pr = execFileSync(
        "gh",
        ["pr", "view", state.branch, "--repo", repo, "--json", "number", "--jq", ".number"],
        { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
    } catch {
      console.log(`No PR for ${state.branch} in ${repo} yet; post the comment after gh pr create.`);
      return;
    }
  }
  const args = ["pr", "comment", String(pr), "--repo", repo, "--body-file", file];
  if (opts["dry-run"]) {
    console.log(`gh ${args.join(" ")}`);
    return;
  }
  execFileSync("gh", args, { cwd, stdio: "inherit" });
}

const [sub, ...rest] = process.argv.slice(2);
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
    const state = reviewState(cwd);
    requireKey(state);
    console.log(state.key);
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

#!/usr/bin/env node
// Claude Code hook enforcing /pre-pr reviews (see .claude/skills/pre-pr).
// PreToolUse(Bash): blocks `git push` and `gh pr create` unless the branch's
//   current diff has a review marker.
// PostToolUse(Bash): after `git commit`, says the change is unreviewed; after
//   `gh pr create`, asks for the review comment to be posted.
// Not a security boundary: it only constrains Claude Code sessions.
import {
  classifyCommand,
  markersForBranch,
  readMarker,
  reviewState,
  shortSha,
} from "../../scripts/pre-pr/lib.mjs";

const CLI = "node scripts/pre-pr/cli.mjs";

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
  });
}

function context(event, text) {
  process.stdout.write(
    JSON.stringify({
      systemMessage: text,
      hookSpecificOutput: { hookEventName: event, additionalContext: text },
    }),
  );
}

function block(text) {
  process.stderr.write(text + "\n");
  process.exit(2);
}

function preToolUse(cwd, cmd) {
  let state;
  try {
    state = reviewState(cwd);
  } catch (err) {
    block(
      `pre-pr guard: could not compute the review key (${String(err.message).split("\n")[0]}). ` +
        `Make sure the base ref exists (git fetch origin), then run /pre-pr.`,
    );
  }
  if (!state.key) return; // the branch has no changes of its own

  const marker = readMarker(cwd, state.key);
  if (marker) {
    if (marker.fields.base && marker.fields.base !== state.base) {
      context(
        "PreToolUse",
        `pre-pr: the review of this change (${marker.fields.verdict}) was done on base ` +
          `${shortSha(marker.fields.base)}, but the branch now sits on ${shortSha(state.base)}. ` +
          `The diff is unchanged, so no new review is needed, but re-run tests, typecheck ` +
          `and build against the new base (npm run pr-facts).`,
      );
    }
    return;
  }

  const what = cmd.prCreate ? "`gh pr create`" : "`git push`";
  const last = markersForBranch(cwd, state.branch)[0];
  const delta = last
    ? ` The last review of ${state.branch} covered ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} ` +
      `(${last.fields.verdict}); only the changes since then need reviewing.`
    : "";
  block(
    `pre-pr guard: ${what} blocked. The current change on ${state.branch} ` +
      `(${shortSha(state.base)}..${shortSha(state.head)}, key ${shortSha(state.key)}) has not been reviewed.${delta}\n` +
      `Run /pre-pr to review it, or for a trivial change (docs typo, dependency bump) ` +
      `/pre-pr --skip "<reason>", which is logged and posted to the PR. ` +
      `Check the state with \`${CLI} status\`.`,
  );
}

function postToolUse(cwd, cmd) {
  const notes = [];
  if (cmd.commit) {
    try {
      const state = reviewState(cwd);
      if (state.key && !readMarker(cwd, state.key)) {
        notes.push(
          `pre-pr: commit ${shortSha(state.head)} is not reviewed yet. Run /pre-pr before the next git push.`,
        );
      }
    } catch {
      // nothing useful to say without a key; PreToolUse will report it
    }
  }
  if (cmd.prCreate) {
    notes.push(
      `pre-pr: post the review of this change to the new PR with \`${CLI} comment\`, ` +
        `using the comment file written by /pre-pr.`,
    );
  }
  if (notes.length) context("PostToolUse", notes.join("\n"));
}

const input = JSON.parse((await readStdin()) || "{}");
const command = input.tool_input?.command;
if (input.tool_name !== "Bash" || typeof command !== "string") process.exit(0);

const cmd = classifyCommand(command);
const cwd = input.cwd || process.cwd();

if (input.hook_event_name === "PreToolUse") {
  if (cmd.prCreate || (cmd.push && !cmd.pushOnlyDeletes)) preToolUse(cwd, cmd);
} else if (input.hook_event_name === "PostToolUse") {
  postToolUse(cwd, cmd);
}
process.exit(0);

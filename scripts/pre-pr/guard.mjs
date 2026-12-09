// The logic of the /pre-pr hook (.claude/hooks/pre-pr-guard.mjs), as a
// function of the hook's input, so tests can run it in-process.
// PreToolUse(Bash): blocks `git push` and `gh pr create` unless every branch
//   they send has a review marker for its current diff.
// PostToolUse(Bash): after `git commit`, says the change is unreviewed; after
//   `gh pr create`, asks for the review comment to be posted.
import path from "node:path";
import { baseRef, classifyCommand, markersForBranch, pushTargets, readMarker, reviewState, shortSha } from "./lib.mjs";

const CLI = "node scripts/pre-pr/cli.mjs";
const HOW =
  `Run /pre-pr to review it, or for a trivial change (docs typo, dependency bump) ` +
  `/pre-pr --skip "<reason>", which is logged and posted to the PR. ` +
  `Check the state with \`${CLI} status\`.`;

function context(event, text) {
  return JSON.stringify({
    systemMessage: text,
    hookSpecificOutput: { hookEventName: event, additionalContext: text },
  });
}

function firstLine(err) {
  return String(err?.stderr || err?.message || err).trim().split("\n")[0];
}

// Checks one revision; returns a reason to block, or null.
function check(repo, rev, what, reminders) {
  let state;
  try {
    state = reviewState(repo, rev);
  } catch (err) {
    const reason = firstLine(err);
    const hint = reason.includes(baseRef()) ? ` If the base ref is missing, run git fetch origin.` : "";
    return `pre-pr guard: ${what} blocked: could not compute the review key for ${rev} in ${repo} (${reason}).${hint}`;
  }
  if (!state.key) return null; // the branch has no changes of its own

  const marker = readMarker(repo, state.key);
  if (marker) {
    if (marker.fields.base && marker.fields.base !== state.base) {
      reminders.push(
        `pre-pr: the review of ${state.branch} (${marker.fields.verdict}) was done on base ` +
          `${shortSha(marker.fields.base)}, but it now sits on ${shortSha(state.base)}. ` +
          `The diff is unchanged, so no new review is needed, but re-run tests, typecheck ` +
          `and build against the new base (npm run pr-facts).`,
      );
    }
    return null;
  }

  const last = markersForBranch(repo, state.branch)[0];
  const delta = last
    ? ` The last review of ${state.branch} covered ${shortSha(last.fields.base)}..${shortSha(last.fields.head)} ` +
      `(${last.fields.verdict}); only the changes since then need reviewing.`
    : "";
  return (
    `pre-pr guard: ${what} blocked. The current change on ${state.branch} ` +
    `(${shortSha(state.base)}..${shortSha(state.head)}, key ${shortSha(state.key)}) has not been reviewed.${delta}\n${HOW}`
  );
}

function unresolvedDir(what, word) {
  return (
    `pre-pr guard: ${what} blocked: \`${word}\` uses a shell expansion the guard can't evaluate, ` +
    `so it can't tell which repo the command runs in. Use a literal path.`
  );
}

function preToolUse(cwd, cmd) {
  const problems = [];
  const reminders = [];
  for (const push of cmd.pushes) {
    if (push.unresolved) {
      problems.push(unresolvedDir("`git push`", push.unresolved));
      continue;
    }
    const repo = path.resolve(cwd, push.dir ?? ".");
    const target = pushTargets(push.args);
    if (target.kind === "delete") continue;
    if (target.kind === "unknown") {
      problems.push(
        `pre-pr guard: \`git push\` blocked: ${target.reason}, so the guard can't tell which ` +
          `commits it sends. Push branches by name (git push origin <branch>) so each can be checked.`,
      );
      continue;
    }
    for (const rev of target.revs) {
      const problem = check(repo, rev, "`git push`", reminders);
      if (problem) problems.push(problem);
    }
  }
  for (const pr of cmd.prCreates) {
    if (pr.unresolved) {
      problems.push(
        `pre-pr guard: \`gh pr create\` blocked: \`${pr.unresolved}\` uses a shell expansion the guard ` +
          `can't evaluate. Use a literal path or branch name.`,
      );
      continue;
    }
    const problem = check(path.resolve(cwd, pr.dir ?? "."), pr.rev, "`gh pr create`", reminders);
    if (problem) problems.push(problem);
  }
  if (problems.length) return { code: 2, stdout: "", stderr: [...new Set(problems)].join("\n\n") + "\n" };
  return { code: 0, stdout: reminders.length ? context("PreToolUse", [...new Set(reminders)].join("\n")) : "", stderr: "" };
}

function postToolUse(cwd, cmd) {
  const notes = [];
  for (const commit of cmd.commits) {
    if (commit.unresolved) continue; // PreToolUse will report it at push time
    try {
      const state = reviewState(path.resolve(cwd, commit.dir ?? "."));
      if (state.key && !readMarker(path.resolve(cwd, commit.dir ?? "."), state.key)) {
        notes.push(
          `pre-pr: commit ${shortSha(state.head)} on ${state.branch} is not reviewed yet. Run /pre-pr before the next git push.`,
        );
      }
    } catch {
      // nothing useful to say without a key; PreToolUse will report it
    }
  }
  if (cmd.prCreates.length) {
    notes.push(
      `pre-pr: post the review of this change to the new PR with \`${CLI} comment\`, ` +
        `using the comment file written by /pre-pr.`,
    );
  }
  return { code: 0, stdout: notes.length ? context("PostToolUse", notes.join("\n")) : "", stderr: "" };
}

/**
 * Handles one hook call. Exit code 2 blocks the tool call and shows stderr to
 * Claude; stdout carries JSON with context for Claude and the user.
 * @param {{ hook_event_name?: string, tool_name?: string, tool_input?: { command?: unknown }, cwd?: string }} input
 * @returns {{ code: number, stdout: string, stderr: string }}
 */
export function handleHook(input) {
  const command = input.tool_input?.command;
  if (input.tool_name !== "Bash" || typeof command !== "string") return { code: 0, stdout: "", stderr: "" };
  const cmd = classifyCommand(command);
  const cwd = input.cwd || process.cwd();
  if (input.hook_event_name === "PreToolUse") return preToolUse(cwd, cmd);
  if (input.hook_event_name === "PostToolUse") return postToolUse(cwd, cmd);
  return { code: 0, stdout: "", stderr: "" };
}

// Could the command push or open a PR? A rough test on the raw text, for when
// the input couldn't be handled properly: it errs towards yes.
const MAYBE_SENDS = /\bgit\b[\s\S]*\bpush\b|\bgh\b[\s\S]*\bpr\b[\s\S]*\b(?:create|new)\b/;

/**
 * Handles the hook's raw stdin. If the input can't be parsed or handling it
 * throws, the call is blocked (exit 2) when it might push or open a PR, so
 * the guard fails closed; anything else, and every PostToolUse call, is let
 * through, since blocking those would protect nothing.
 * @param {string} raw
 * @param {typeof handleHook} [handle]
 * @returns {{ code: number, stdout: string, stderr: string }}
 */
export function handleHookInput(raw, handle = handleHook) {
  let input;
  try {
    input = JSON.parse(raw || "{}");
  } catch (err) {
    return failed(raw, undefined, err);
  }
  try {
    return handle(input);
  } catch (err) {
    return failed(input?.tool_input?.command ?? raw, input?.hook_event_name, err);
  }
}

function failed(text, event, err) {
  if (event === "PostToolUse" || !MAYBE_SENDS.test(String(text))) {
    return { code: 0, stdout: "", stderr: "" };
  }
  return {
    code: 2,
    stdout: "",
    stderr:
      `pre-pr guard: blocked because the guard itself failed, so it couldn't check what ` +
      `this command sends. Error: ${firstLine(err)}\n`,
  };
}

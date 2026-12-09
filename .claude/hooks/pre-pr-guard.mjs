#!/usr/bin/env node
// Claude Code hook enforcing /pre-pr reviews (see .claude/skills/pre-pr and
// scripts/pre-pr/guard.mjs, which holds the logic). Wired up in
// .claude/settings.json for PreToolUse and PostToolUse on Bash.
// Not a security boundary: it only constrains Claude Code sessions.

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
  });
}

const raw = await readStdin();
let result;
try {
  // Fails closed: a push is blocked if the input is malformed or the guard throws
  const { handleHookInput } = await import("../../scripts/pre-pr/guard.mjs");
  result = handleHookInput(raw);
} catch (err) {
  // The guard couldn't even load: block anything that might push or open a PR
  // (the same rough test as guard.mjs uses when it fails)
  let input = {};
  try {
    input = JSON.parse(raw);
  } catch {}
  const text = String(input?.tool_input?.command ?? raw);
  const maybeSends =
    input?.hook_event_name !== "PostToolUse" &&
    /\bgit\b[\s\S]*\bpush\b|\bgh\b[\s\S]*\bpr\b[\s\S]*\b(?:create|new)\b/.test(text);
  result = maybeSends
    ? { code: 2, stdout: "", stderr: `pre-pr guard: blocked because the guard failed to load: ${String(err?.message ?? err).split("\n")[0]}\n` }
    : { code: 0, stdout: "", stderr: "" };
}
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.code);

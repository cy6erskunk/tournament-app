#!/usr/bin/env node
// Claude Code hook enforcing /pre-pr reviews (see .claude/skills/pre-pr and
// scripts/pre-pr/guard.mjs, which holds the logic). Wired up in
// .claude/settings.json for PreToolUse and PostToolUse on Bash.
// Not a security boundary: it only constrains Claude Code sessions.
import { handleHook } from "../../scripts/pre-pr/guard.mjs";

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
  });
}

const result = handleHook(JSON.parse((await readStdin()) || "{}"));
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.code);

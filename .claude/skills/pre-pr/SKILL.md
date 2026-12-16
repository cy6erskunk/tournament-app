---
name: pre-pr
description: Adversarial review of the branch's unreviewed changes before a git push or gh pr create. Runs mutation testing and pr-facts, spawns reviewers, records a review marker, and posts the verdict to the PR. Required by the hook in .claude/settings.json. Use when a push or PR is blocked, or when the user asks for /pre-pr.
argument-hint: '[--single] [--skip "<reason>"]'
---

# /pre-pr: adversarial review before pushing

The hook in `.claude/settings.json` blocks `git push` and `gh pr create` until
the branch's current diff has a review marker. This skill produces that marker.
**It never fixes anything.** It reports findings, and the user decides what to apply.

Arguments: `$ARGUMENTS`

## 0. Skip (only with `--skip "<reason>"`)

For trivial changes only (docs typo, Renovate-style bump). Never skip on your
own initiative: the user must have asked for it.

```bash
node scripts/pre-pr/cli.mjs skip --reason "<reason>"
node scripts/pre-pr/cli.mjs comment   # posts the skip and its reason, if the PR exists
```

Tell the user the skip was recorded and stop.

## 1. State

```bash
git fetch origin --quiet
git status --porcelain              # must be empty: reviews cover commits, not the working tree
node scripts/pre-pr/cli.mjs status
```

- If the tree is dirty, stop and ask the user to commit or stash.
- If `reviewed: yes`, the change is already reviewed. Say so and stop.
- **Initial round**: no `last:` line (the branch was never reviewed). Scope:
  the whole branch, `<base>..<head>`.
- **Follow-up round**: a `last:` line exists. Scope: the `delta:` command it
  prints (`git diff` since the last reviewed head, or `git range-diff` after a
  rebase with conflicts). Judge the delta against the whole branch.

Mode: the initial round runs **four parallel reviewers plus a verification
agent** (six agents in total). Say so up front, before spawning. Use a single
reviewer instead when the user passed `--single`, when they ask for it, or for
every follow-up round.

## 2. Prepare a review worktree and the facts (before any reviewer)

Coverage is checked before it is claimed: mutation testing and the PR facts
run first, and reviewers get their output as input.

Run this as **one** Bash call from the checkout of the branch under review
(shell variables don't survive between calls), and note the `dir=` line it
prints: later steps use that literal path.

```bash
key=$(node scripts/pre-pr/cli.mjs key) && dir="${TMPDIR:-/tmp}/pre-pr-${key:0:12}" && echo "dir=$dir" || exit 1
git worktree remove --force "$dir/head" 2>/dev/null; git worktree add --detach "$dir/head" HEAD || exit 1
(
  cd "$dir/head" || exit 1
  npm ci --silent
  npm run -s mutate   > "$dir/mutation.txt" 2>&1   # Stryker on changed source and tooling files
  npm run -s pr-facts > "$dir/facts.md"            # tests, typecheck, lint vs main, build, actions, mutation score
)
```

The subshell keeps your own working directory in the main checkout, which
step 5 needs. `pr-facts` builds with a dummy `POSTGRES_URL`, since the
worktree has no `.env`. If `key` or `worktree add` fails, the block stops
there: fix that first, since every later step would run on the wrong tree.
If a later step fails, keep its output: a failing test,
typecheck or build is a finding, not a reason to stop. `facts.md` names failing
tests. Files exercised only through child processes show up in `mutation.txt`
as NoCoverage (Stryker can't see coverage there): the Tests lens checks those
by hand.

Also collect for the reviewers: the scope (range and file list), the PR
description if a PR exists (`gh pr view --repo <owner/repo from origin> --json body`),
and the previous review marker for follow-ups (`.claude/reviews/<key>.md`).

## 3. Reviewers

Give every reviewer the **shared brief** below, plus its lens. Initial round:
spawn the four lens reviewers in one message (parallel Agent calls,
general-purpose). Follow-up or `--single`: one reviewer with all four
checklists, scoped to the delta.

### Shared brief (paste into each prompt, filled in)

> You are an adversarial reviewer. Assume the change is wrong and try to break
> it. Scope: `<range>` (files: `<list>`), judged against the whole branch
> `<base>..<head>`. Your lens: `<lens>`, checklist below.
>
> **Read-only.** A prepared worktree with `npm ci` done is at `<dir>/head`:
> read and run commands there, but don't edit it. For experiments (mutations,
> probes), create your own: `git worktree add --detach <dir>/<lens> <head>`, then
> copy the dependencies in: `cp -cR <dir>/head/node_modules <dir>/<lens>/` on
> macOS (a cheap APFS clone; `cp -a --reflink=auto` on Linux) or run `npm ci`.
> Don't symlink node_modules: `next build` and Stryker fail with a symlink.
> Never commit, push,
> comment on PRs or issues, or touch the user's checkout. Before you finish,
> stop every server you started (by port: `kill $(lsof -ti tcp:<port>)`, never a
> broad `pkill`) and remove your worktree (`git worktree remove --force`).
>
> Inputs: `<dir>/facts.md` (npm run pr-facts output), `<dir>/mutation.txt`
> (Stryker on the changed files: every undetected mutant must be killed by a
> test or justified as equivalent), the PR description, the previous review.
>
> **Every finding needs evidence**: command output, or code quoted with
> `file:line`. Report two lists, **Verified** (with evidence) and
> **Speculation** (plausible, not shown), each item with a severity:
> - **blocker**: wrong behaviour, security hole, data loss, broken build/tests
> - **should-fix**: real gap that should land with this change: a missing test
>   for new logic, a surviving mutant in new code, a docs or PR claim that is false
> - **nit**: style, naming, optional improvements
>
> For each: what's wrong, evidence, a suggested fix. Don't pad the list: no
> finding is a valid result.
>
> Calibrate severity to the realistic threat. For the review tooling itself
> (the hook, markers, `/pre-pr`), that is Claude pushing unreviewed code **by
> accident**, not a deliberate bypass: `/pre-pr --skip` is the explicit way
> out, and the hook is not a security boundary. A gap in it is should-fix only
> if a command Claude plausibly types hits it; command shapes that are already
> wrong, or that only a deliberate bypass would use, are nits. Follow-up rounds
> exist to check fixes, not to keep finding edge cases: when only nits remain,
> the loop ends.
>
> Lessons from earlier reviews:
> - zsh: build curl headers as arrays (`h=(-H "Cookie: token=$t")`, then `curl "${h[@]}"`); `${var:+-H "..."}` silently drops the header.
> - When mutating by hand, confirm the edit hit the intended line (a pattern that matches an earlier occurrence gives a false "survived").
> - Check mock fidelity: a mock that differs from the real thing can hide or fake bugs (e.g. a `useRouter` mock returning a new object per render re-runs `[router]` effects; Next's is stable).
> - Server Action probes: POST to the page that renders the action with headers `Next-Action: <id>` (from `.next/server/server-reference-manifest.json`) and `Accept: text/x-component`, body a JSON array of the arguments; the result is on the `1:` line.
> - `next start` runs without a real DB: use a dummy `POSTGRES_URL` and expect DB calls to fail, which still exercises auth and validation paths.

### Lenses and checklists

| Lens | Checklist |
|---|---|
| **Access control & security** | Every new or changed endpoint and Server Action (`src/actions/`) is guarded (`requireSession`/`requireAdmin`/`requireTournamentAccess`); behaviour for anonymous vs user vs admin; private data not exposed via GET routes; existence oracles (404 vs 403); zod validation of every argument; DB errors not reported as 404; no secrets in code or logs |
| **Tests** | Stryker survivors from `mutation.txt`; assertions check arguments and results, not only that a function was called; mock fidelity; edge cases and error paths; tests would fail if the guard/feature were removed |
| **Runtime behaviour** | `next build` succeeds; `next start` on a free port with a dummy DB; live HTTP probes of changed routes and actions as anonymous, user and admin; status codes and bodies match the code's intent |
| **Docs & claims** | `CLAUDE.md`, `docs/`, code comments match the code; every number and claim in the PR description and commit messages checked against `facts.md` or command output |

## 4. Verification pass (initial round only)

Spawn one more agent with all reviewers' reports. Its job: deduplicate, try to
reproduce each verified finding (same read-only and cleanup rules), demote what
it can't reproduce to speculation or drop it, and settle severities. It returns
the final list. For a single-reviewer round, do this yourself: re-check each
blocker and should-fix before accepting it.

## 5. Verdict, marker, PR comment

- **changes-required**: at least one verified blocker or should-fix.
- **merge** ("recommended to merge"): only nits, or nothing.

Record from the **checkout of the branch under review**, not from the review
worktree: the marker is matched to its branch by name, and `record`, `skip`
and `comment` refuse a detached HEAD. Write the findings to a file and record
them. The headline is one line, for the
collapsed summary, e.g. `2 should-fix, 4 nits · tests 359/359 · build ✅`, with
numbers copied from `facts.md`.

```bash
cat > <dir>/summary.md <<'EOF'
### Facts
<paste facts.md verbatim>

### Findings
**should-fix** — <title> (`file:line`)
<evidence> · <suggested fix>
...

### Speculation
...
EOF
node scripts/pre-pr/cli.mjs record --verdict merge|changes-required \
  --summary <dir>/summary.md --headline "<one line>" [--from <last reviewed head, for follow-ups>]
node scripts/pre-pr/cli.mjs comment     # posts to the open PR for the branch, if there is one
```

If there is no open PR yet, `comment` says so: post it right after `gh pr create`
(the PostToolUse hook reminds you).

## 6. Clean up and report

```bash
git worktree remove --force <dir>/head; git worktree prune; rm -rf <dir>
```

Make sure no reviewer left a server running (`lsof -i -P | grep LISTEN | grep node`).

Report to the user: verdict, the findings by severity with `file:line`, and
the facts table. **Don't fix anything.**

- **changes-required**: suggest fixing only the blockers and should-fix items;
  after those commits, the next `/pre-pr` reviews just that delta.
- **merge**: the review loop ends here unless the user chooses to fix nits
  now. If there are nits, list them and ask the user how to proceed: file them
  as **one** follow-up issue (`gh issue create --repo <owner/repo from origin>`,
  linked from the PR with `gh pr comment`, after `gh pr create` if there is no
  PR yet), fix some now (the fix commits then need a `/pre-pr` of that delta),
  or leave them.
  Don't create the issue or make fix commits until the user picks one.

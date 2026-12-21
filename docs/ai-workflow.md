# Working with coding agents on Purl

For a teammate joining tomorrow. `CLAUDE.md` tells an agent Purl's rules. This page covers what makes sure it can't break them, so you can leave a session running and review less.

## Where each rule lives, and why

| Kind of rule | Where | Why there |
|---|---|---|
| Advice the agent should weigh | `CLAUDE.md`, `docs/agents/*.md` | Read every session. Nothing enforces it, so it only suits rules a mistake can be reviewed out of. |
| Procedures | `.claude/skills/` (`verify`, `add-public-route`, `release`) | Loaded only when the task needs them. |
| What must hold every time | Hooks and deny rules in `.claude/settings.json`, CI, branch rules | They run as code. The agent can't talk its way past them, and it can't edit them (see the deny rules). |

The test for moving a rule down the table: *if the agent gets this wrong once, can you take it back?* A bad variable name, yes. A read secret or a `git reset --hard`, no.

## "Done" is one command

```bash
bash scripts/check.sh
```

Prisma client (when missing or stale), the hook tests, the version-bump check, lint, typecheck and the unit tests. It exits non-zero if any step fails and ends with a summary. On an M-series Mac it takes **about 15 seconds** (about 30 when the Prisma client has to be regenerated), measured 2026-12-21 with 2,355 tests. Build and e2e stay out because they're too slow for every session: CI runs the build, and you run the e2e spec for your area (`verify` skill).

CI runs the same script as the `check` job in `.github/workflows/pr-checks.yml`, next to `build`. Neither job has an `if:`, because GitHub counts a skipped job as passed.

## The hooks

All three live in `.claude/hooks/` and are registered in `.claude/settings.json`.

- **`on-stop.sh` (Stop).** Before a session ends, it runs `scripts/check.sh`. If the checks fail, the agent gets the failure back and keeps working. After three failed tries it lets the session end with a warning, so it can't loop on a broken environment. It skips a session that changed nothing, and a state that already passed, so a question costs no test run. It never skips new edits or commits.
- **`lint-changed-file.sh` (after Edit and Write).** Lints the one file that changed, in about a second. It reports to the agent and never blocks the edit.
- **`production-gate.sh` (before Bash).** Blocks starting the Release workflow, `prisma migrate deploy` against any database that isn't on localhost, and `vercel --prod`. The agent is told what was blocked, why, and to ask the owner. `production-gate.test.sh` tests it, and `check.sh` runs those tests.

Debugging: `/hooks` shows whether Claude Code picked a hook up, and `claude --debug` logs every run. Each script can be run by hand; the command is in its header. A Stop hook must exit 0 (may stop) or 2 (go back). Any other code means "the hook broke" and the session ends, which is why the scripts turn every failure into a 2.

## Deny rules

`permissions.deny` in `.claude/settings.json` refuses, with no prompt:

- **Reading secrets:** every `.env*` file except `.env.example`.
- **Commands that throw work away or skip review:** `git reset --hard`, `git checkout -- `, `git clean`, `git restore`, `git stash drop`, force pushes, `gh pr merge`, `gh api` calls that merge.
- **Editing the guardrails:** `.claude/hooks/**`, `.claude/settings*.json`, `.githooks/**`, `scripts/check.sh`, and the generated `src/generated/**`.

To add or change one: edit `.claude/settings.json` yourself (the agent can't), start a new session, confirm it under `/permissions`, and open a PR. `.claude/` has a code owner.

Known gaps, so nobody relies on these for more than they do:

- A Bash rule matches the command's text. `sh -c '…'` or a script file gets past it, and `grep -r` from the repo root can still print a secret's line.
- Rules and hooks only load when Claude Code starts in this repo. They don't cover the built-in GitHub tools of a cloud session.
- So the deny rules stop accidents. CI and the branch rules are what hold if something gets past them.

## Leaving an agent running

```bash
git push -u origin my-branch        # the cloud clones from GitHub
claude --cloud "the task, and what done looks like"
```

- Pick the environment once with `/remote-env`. Setup script: `pnpm install --frozen-lockfile && pnpm exec prisma generate && pnpm run fix:prisma-types` (the install also turns on the pre-push hook). Keep it under about five minutes so its result is cached.
- Network access: **Limited**, with "Allow package managers" checked. No secrets go in the environment: `check.sh` needs none.
- A **single-repo cloud session reads this repo's `.claude/settings.json`**, so the Stop hook and the deny rules apply. **Project threads don't read it.** For those, only CI, the PR review and the branch rules stand between the agent and `develop`.
- The session ends when `check.sh` passes. It pushes a branch; a person opens the PR.

## Review and merge

Every non-draft PR gets a Claude review from the `review` job (`.github/workflows/claude.yml`), in a fresh session that follows `REVIEW.md` from the base branch, and a Greptile review. Neither approves anything. A person merges, and the agent can't (`gh pr merge` is denied).

## Branch rules

Two repository rulesets. The owner runs these once; an agent doesn't.

```bash
gh api --method POST repos/nublson/purl/rulesets --input - <<'JSON'
{
  "name": "develop: PR and green checks",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/develop"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "require_code_owner_review": false,
        "dismiss_stale_reviews_on_push": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "check", "integration_id": 15368 },
          { "context": "build", "integration_id": 15368 } ] } }
  ]
}
JSON
```

```bash
gh api --method POST repos/nublson/purl/rulesets --input - <<'JSON'
{
  "name": "main: no force pushes, no deletion",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "rules": [ { "type": "deletion" }, { "type": "non_fast_forward" } ]
}
JSON
```

- **`develop`:** a PR, green `check` and `build` (pinned to GitHub Actions, app id 15368, because anyone with write access can post a status by name), an up-to-date branch, resolved conversations, no force pushes, no deletion. The bypass list is empty, admins included: the agent pushes as you.
- **No required approvals or code-owner review yet.** GitHub doesn't let an author approve their own PR, so on a one-person repo that would block every merge. With a second person, set `required_approving_review_count` to 1 and `require_code_owner_review` and `dismiss_stale_reviews_on_push` to `true`. That is when `.github/CODEOWNERS` starts blocking merges.
- **`main` has no PR rule on purpose.** The Release workflow merges `develop` into `main` and pushes it as `github-actions[bot]`. Requiring a PR there would break every release.
- **Nothing pushes to `develop` any more.** The version bump for the MCP server and the extension used to be a bot commit pushed after each merge, which these rules would reject. It now travels in the PR. A git pre-push hook (`.githooks/pre-push`, turned on by `pnpm install`) runs `scripts/bump-versions.sh`, commits the bump as `chore: bump versions` and stops that push; push again and it goes out with your commits. `check.sh` fails when a bump is missing, so a clone without the hook can't merge an unbumped change.

## Releases

Production changes only through the Release workflow, started by a person. The agent prepares and reports (`release` skill), and the production gate stops it from starting the workflow, migrating a hosted database or deploying.

## A team option we left off

A hook that blocks edits to test files during a fix task, so an agent can't weaken the test it's meant to satisfy. It's too blunt here, where the same session writes a feature and its tests. On a team, add it for bug-fix work, or reject test changes in review.

## Moving to Claude Ship

Claude Ship (managed Code Review, PR Steward, Claude Approvals) needs a Team or Enterprise plan and is billed per token. Purl is on a personal plan, so it's ready but not switched on. On a plan that has it:

1. Set a monthly spend limit first.
2. Turn on Code Review for this repo and pick a review level. Keep `REVIEW.md`, then retire the `review` job so PRs aren't reviewed twice.
3. Add PR Steward (beta). It fixes failing CI, conflicts and review comments, and never approves or merges.
4. Add a Claude Approvals policy (beta) on the default branch in observe-only mode. Follow the format in the [Claude Ship docs](https://code.claude.com/docs/en/claude-ship), and add the policy file to `CODEOWNERS`. A policy that uses Claude's review bills a Code Review even while observing.
5. Once you trust its decisions, require it in the `develop` ruleset.

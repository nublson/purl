# AI Workflow Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add guardrails to Purl that an agent can't break (one check command, hooks, deny rules, code owners, a playbook), so a session can be left running and reviewed less.

**Architecture:** One script, `scripts/check.sh`, defines "done". CI runs it as the `check` job and a Stop hook runs it before a session may end. A PreToolUse hook gates production commands, a PostToolUse hook lints the edited file, and deny rules in `.claude/settings.json` cover what can't be taken back. Branch rules are written down for the owner to apply after the merge.

**Tech Stack:** Bash, Claude Code project settings and hooks, GitHub Actions, GitHub rulesets, pnpm, ESLint, tsc, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-ai-workflow-setup-design.md`

## Global Constraints

- Branch `chore/ai-workflow-setup` from `develop`. Small atomic commits. Push the branch. **Don't open the PR.**
- **Don't run** the branch-rules `gh api` command. Write it into `docs/ai-workflow.md`.
- No product code, no evals in CI, no Claude Ship switch-on, Purl only.
- `main` rules: block force pushes and deletion only. Never require a PR on `main` (the Release workflow pushes it as `github-actions[bot]`).
- `develop` rules: no required approvals, no code-owner review (solo repo).
- No `if:` on the `check` or `build` jobs (a skipped job counts as passed).
- Add the deny rules last. They block this session's own edits to hooks, settings and `check.sh`.
- Hooks must stay livable: no test run after a session that changed nothing.
- Don't invent the Claude Approvals policy file format.

## Facts checked against the repo (2026-12-21, `origin/develop` at `4f2d8e9`)

| Design statement | Result |
|---|---|
| `.claude/` holds only `launch.json` and `skills/` | True |
| No `settings.json`, hooks, `scripts/check.sh`, `.github/CODEOWNERS` | True |
| `pr-checks.yml` jobs: setup, prisma-setup, lint, type-check, test, build; Node 20; dummy `DATABASE_URL` | True. Job display names carry emoji (`🔍 Lint`), so status contexts are those names today |
| `release.yml` is `workflow_dispatch` only, pushes `main` as the bot, then `prisma migrate deploy` on production | True |
| `review` job in `claude.yml` on non-draft, non-Dependabot PRs, rules from the base branch | True |
| Secrets: `.env.vault` committed, `.gitignore` covers `.env*` | True. `.env.e2e` and a vault key file aren't present in this checkout; `.env.local` is |
| Nothing else depends on the CI job names | True: `scripts/vercel-wait-github-ci.mjs` waits on all check suites, not on names. `README.md:68` has a stale pipeline image and alt text |
| No branch protection or rulesets today | True (`gh api` read: none on `develop` or `main`) |
| **Not in the design:** `auto-bump-versions.yml` pushes a version-bump commit straight to `develop` as `github-actions[bot]` | A "require a PR, no bypass" rule on `develop` rejects that push. Owner decision; see Task 6 |

## File Structure

- Create `scripts/check.sh`: the one command for "done".
- Modify `.github/workflows/pr-checks.yml`: jobs `check` and `build` only.
- Create `.claude/settings.json`: hooks, then (last) `permissions.deny`.
- Create `.claude/hooks/on-stop.sh`, `.claude/hooks/lint-changed-file.sh`, `.claude/hooks/production-gate.sh`, `.claude/hooks/production-gate.test.sh`.
- Create `.github/CODEOWNERS`, `docs/ai-workflow.md`.
- Modify `CLAUDE.md`, `.claude/skills/verify/SKILL.md`, `docs/agents/ci-and-environments.md`, `README.md` (the PR checks line).

## Review Focus

1. A session on a branch that already has commits asks a question: the Stop hook must not rerun the checks when nothing changed since they last passed. Pinned in Task 2 (fingerprint test).
2. A session commits its work, leaving a clean tree: the Stop hook must still run. Pinned in Task 2.
3. `prisma migrate deploy` with no `DATABASE_URL` anywhere in the command or environment: the gate must block (fail closed). Pinned in Task 3.
4. A harmless command that mentions a gated one in text (`grep "vercel --prod" docs/`): acceptable to block, because the gate matches command text; documented as a known limit in the playbook, not tested.
5. The environment can't run the checks at all (no `node_modules`): the hook gives up after three tries with a message, and doesn't loop. Pinned in Task 2.

---

### Task 1: `scripts/check.sh` and CI

**Files:** Create `scripts/check.sh`. Modify `.github/workflows/pr-checks.yml`, `docs/agents/ci-and-environments.md`, `README.md:63-68`.

**Produces:** `bash scripts/check.sh` exits 0 when every step passes, 1 otherwise, and ends with a summary line per step. CI status contexts `check` and `build`.

- [ ] **Step 1:** Write `scripts/check.sh`. Steps in order: `prisma` (only when `src/generated/prisma/client.ts` is missing or older than `prisma/schema.prisma`, or `CI` is set: `pnpm exec prisma generate` then `pnpm run fix:prisma-types`), `hooks` (`bash .claude/hooks/production-gate.test.sh`, when the file exists), `lint`, `typecheck`, `test`. Run every step even after a failure, so one run shows everything. Default `DATABASE_URL` to the CI dummy when unset.
- [ ] **Step 2:** Run `time bash scripts/check.sh`. Expected: exit 0, summary shows each step `ok`. Record the wall time for the playbook.
- [ ] **Step 3:** Prove it can fail: add `expect(1).toBe(2)` in a scratch `src/lib/zz-planted.test.ts`, run, expect exit 1 and `test FAILED` in the summary; delete the file.
- [ ] **Step 4:** Replace `setup`, `prisma-setup`, `lint`, `type-check`, `test` in `pr-checks.yml` with one job, id and `name: check`, that installs with `--frozen-lockfile` and runs `bash scripts/check.sh`. Keep `build` (id and `name: build`), drop its `needs:`. No `if:` on either.
- [ ] **Step 5:** Update the pipeline sentence in `docs/agents/ci-and-environments.md` and the README's PR-checks text.
- [ ] **Step 6:** Commit `chore: add scripts/check.sh as the one command for done`, then `ci: run scripts/check.sh as the check job`.

### Task 2: Stop hook

**Files:** Create `.claude/hooks/on-stop.sh`, `.claude/settings.json`.

**Produces:** Stop hook entry with `timeout` in seconds.

Behaviour:
- Exit 0 at once when the tree is clean and `HEAD` is already contained in `origin/develop` (nothing of this session's to check).
- Otherwise compute a fingerprint of `HEAD` + tracked diff + untracked files. If it equals the fingerprint stored at the last pass (`<git-dir>/claude-check.passed`), exit 0.
- Otherwise run `scripts/check.sh`. Pass: store the fingerprint, clear the tries file, exit 0. Fail: append to `<git-dir>/claude-check.tries.<session_id>`; on the fourth failure print `{"systemMessage": "scripts/check.sh is still failing after three tries"}` and exit 0; before that print the log tail on stderr, a final `echo "Checks failed"` on stdout, exit 2.

- [ ] **Step 1:** Write the script and the settings entry (`"command": "bash"`, `"args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/on-stop.sh"]`, `"timeout": 300`).
- [ ] **Step 2:** Verify by hand with `CLAUDE_PROJECT_DIR=$PWD` and `{"session_id":"t"}` on stdin: (a) dirty tree, passing → exit 0 and a second run returns in under a second; (b) planted failing test → exit 2 three times with the failure on stderr, then exit 0 with the `systemMessage`; (c) commit the planted test (scratch commit, then `git reset --soft`) → still exit 2.
- [ ] **Step 3:** Commit `chore: add a Stop hook that runs the checks before a session ends`.

### Task 3: Production gate and lint hook

**Files:** Create `.claude/hooks/production-gate.sh`, `.claude/hooks/production-gate.test.sh`, `.claude/hooks/lint-changed-file.sh`. Modify `.claude/settings.json`.

Gate (PreToolUse, matcher `Bash`, reads `.tool_input.command`), exit 2 with what, why and the route ("ask Nubelson to run it, see the release skill") for:
- `gh workflow run` naming `release`, and `gh api` calls to `workflows/release…/dispatches`.
- `prisma migrate deploy` unless the effective `DATABASE_URL` (inline in the command, else the environment) points at `localhost`, `127.0.0.1` or `[::1]`. Unknown URL blocks.
- `vercel` with `--prod` or `--production`.

- [ ] **Step 1:** Write `production-gate.test.sh` first: block cases `gh workflow run release.yml --ref develop`, `pnpm prisma migrate deploy` (no URL), `DATABASE_URL=postgresql://u:p@db.example.com:5432/x pnpm exec prisma migrate deploy`, `vercel --prod`, `vercel deploy --prod`; allow cases `DATABASE_URL=postgresql://purl:purl@127.0.0.1:5432/purl_dev pnpm prisma migrate deploy`, `gh run list --branch develop --limit 5`, `gh workflow run publish-extension.yml`, `pnpm prisma generate`, `vercel env ls`. Run it: fails (no gate yet).
- [ ] **Step 2:** Write the gate. Run the test: all pass.
- [ ] **Step 3:** Write `lint-changed-file.sh` (PostToolUse, matcher `Edit|Write`): lint only `.tool_input.file_path` when it's a JS or TS file inside the project and outside `src/generated/`; on findings print them on stderr and exit 2 (the edit already happened, so this reports and doesn't block). Time it on one file; drop the hook if it's over about 3 seconds.
- [ ] **Step 4:** Commit `chore: gate production commands behind a PreToolUse hook`, `chore: lint the edited file after each edit`.

### Task 4: CODEOWNERS

- [ ] **Step 1:** Create `.github/CODEOWNERS` with `/.github/`, `/.claude/`, `/scripts/check.sh`, `/REVIEW.md`, `/CLAUDE.md`, `/package.json`, `/pnpm-lock.yaml`, `/prisma/migrations/`, each `@nublson`.
- [ ] **Step 2:** Commit `chore: add CODEOWNERS for the guardrail paths`.

### Task 5: Playbook and CLAUDE.md

**Files:** Create `docs/ai-workflow.md`. Modify `CLAUDE.md`, `.claude/skills/verify/SKILL.md`.

- [ ] **Step 1:** Write `docs/ai-workflow.md` (1 to 2 pages) with the sections the spec lists in item 8, the measured `check.sh` time, the known gaps of deny rules, the ruleset commands (Task 6), and the Claude Ship rollout path.
- [ ] **Step 2:** In `CLAUDE.md`: add `bash scripts/check.sh` to Commands, name it in "Done means", add one line under "Where the detail lives" linking the playbook, and one sentence saying which rules are enforced. In the `verify` skill, step 4 names `scripts/check.sh`.
- [ ] **Step 3:** Commit `docs: add the AI workflow playbook`, `docs: point CLAUDE.md and the verify skill at scripts/check.sh`.

### Task 6: Branch rules (written, not run)

- [ ] **Step 1:** In the playbook, two `gh api --method POST repos/nublson/purl/rulesets` commands. `develop`: `pull_request` (0 approvals, no code-owner review, resolved threads required), `required_status_checks` (`check` and `build`, `integration_id` 15368 for GitHub Actions, strict), `non_fast_forward`, `deletion`, `bypass_actors: []`. `main`: `non_fast_forward` and `deletion` only.
- [ ] **Step 2:** State the `auto-bump-versions.yml` conflict next to the command, with the options, as an open decision for the owner. Don't change that workflow without their answer.

### Task 7: Deny rules (last)

- [ ] **Step 1:** Add `permissions.deny` to `.claude/settings.json`: `Read` for `.env` files except `.env.example`; `Bash` for `git reset --hard`, `git checkout -- `, `git clean`, `git restore`, `git stash drop`, `git push --force` / `-f`, `gh pr merge`, `gh api *merge*`; `Edit` for `/.claude/hooks/**`, `/.claude/settings*.json`, `/scripts/check.sh`, `/src/generated/**`.
- [ ] **Step 2:** Verify with a dummy file (`.env.denytest`, no real secret): reading it is refused, reading `.env.example` works. `/permissions` is interactive, so the owner confirms the list there (proof 2).
- [ ] **Step 3:** Commit `chore: deny reads of secrets and commands that can't be taken back`. Run `bash scripts/check.sh` one last time, push the branch.

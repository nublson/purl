# Sample AI Coding Workflow Setup on Purl: design

Approach approved by Nubelson on 2026-12-21 (one PR, then four proofs; Purl only). Run in Claude Code from the root of a local clone of `nublson/purl` (branch `develop`, which already has the merged audit PR #316).
Suggested home in the repo: `docs/superpowers/specs/2026-12-21-ai-workflow-setup-design.md`.

## Intent and why

This is the public sample for the **AI Coding Workflow Setup** (€2,000, 50% deposit, about 3 weeks, up to 3 repos). It's shown when a lead asks "what's in Setup?" after seeing the audit sample. The audit taught the agent Purl's rules. Setup makes sure the agent **can't** break them, so you can leave it running and review less. The sample page's headline is "Agents you can leave running", shown and not just claimed.

Purl is also the guinea pig: Nubelson uses this setup himself afterwards, so it has to be livable day to day and not only demo-worthy.

## What the offer sells (stay inside this)

The two sources disagree, so the sample covers both of them and nothing beyond them:
- **Sample audit page, "Ready for more?"**: secrets the agent can't read and nothing it can't take back; "done" means the checks pass, with CI running the same check; a reviewer on every PR; branch protection and code owners; ready for Claude Ship (observe-only first); one walkthrough call.
- **Offers page, Tier B (the contract)**: shared rules across tools, the review agent in CI, a 1 to 2 page team playbook, a 45-minute walkthrough and 2 weeks of async support. Out of scope: product features, CI or infrastructure beyond the review action, custom agent development, pentesting.

After the sample is done, update the Offers page's Tier B list so it matches what the sample shows (Nubelson's decision, not the builder's).

## Goals

1. **One PR** on `develop` (branch `chore/ai-workflow-setup`) that adds the guardrails. Nubelson opens it and merges it for real.
2. **Branch rules** applied after the merge with one `gh api` command that the builder writes and Nubelson runs.
3. **Four proofs** with screenshots or transcripts, run after the merge.
4. **A sample page draft** in markdown, for a public Notion page.

## Non-goals

- Shared rules across tools and the review agent on every PR are already done (audit PR #316). Setup only checks that they still hold and tunes them if a proof shows a gap.
- Rolling out to more repos. A buyer gets up to 3 repos, and the page says so.
- Switching on Claude Ship. It needs a Team or Enterprise plan; Purl is on a personal plan. Show that it's ready, and write the rollout steps.
- Continuous evals in CI (playbook, Test stage): this is outside the Offers page's scope.
- A test-file edit block during fixes (playbook, Test step 7). It's too blunt for a solo repo where the same agent writes features and their tests. Mention it in the playbook as a team option.
- Any product code change, except whatever the proof 4 task itself produces.

## Anti-goals

- The sample promises more than €2,000 delivers, or shows something a buyer on a personal plan can't get.
- The guardrails make Purl painful to work in: a hook that runs the full suite after a one-line answer, or deny rules that block normal edits.
- A guardrail that breaks the Release workflow (see "main" below).
- Claims a reader can't check. Every claim has a screenshot, a transcript or a file and line.
- Nubelson spends more than about 4 hours on the build and 1 hour on the proofs. If time runs out, ship what exists.

## References (tie each piece to one of these)

- Lydia Hallie, "Rethinking Claude Code best practices" (16 Dec 2026): https://claude.dev/blog/rethinking-claude-code-best-practices/ . The deny list and its test ("if Claude gets this wrong once, can you take it back?"), the Stop hook (exit 0 lets Claude stop, exit 2 sends it back with stderr, anything else means the hook broke; give up after three tries with a `systemMessage`; keep a final `echo`; 10-minute limit), recommended Edit denies, CODEOWNERS paths, the branch-rule checklist ("a skipped job also counts as passed"), cloud sessions (`claude --cloud`, setup script cached when under ~5 minutes, Limited network), and the caveat that **project threads in the cloud don't read the repo's `.claude/settings.json`**, while single-repo cloud sessions do.
- "The AI-native SDLC playbook" (Anthropic). The PDF is in the Business project files. Build: *hooks as build-time guardrails* (fast, scoped to the changed file; heavier checks at the end). Test: *give Claude a feedback loop* (one command that exits non-zero, "done" includes the output). Deploy: *hooks as approval gates* (a PreToolUse script that blocks and explains the route to approval) and *AI in the PR review loop* (review on every PR, approval through branch protection).
- Claude Ship: https://claude.com/resources/articles/introducing-claude-ship . Code Review (GA), PR Steward and Approvals (beta), Team or Enterprise only, billed per token with spend limits. Approvals is a policy file on the default branch; start in observe-only mode, then require it in branch protection. Don't invent the policy file's format: the article doesn't publish it.

## What exists on develop today (verify each before relying on it)

- Lean `CLAUDE.md`, `docs/agents/*.md`, skills `verify`, `add-public-route` and `release`, `REVIEW.md`, and a `review` job in `.github/workflows/claude.yml` (every non-draft, non-Dependabot PR, rules read from the base branch).
- `.claude/` holds only `launch.json` and `skills/`. There's no `settings.json`, no hooks, no `scripts/check.sh` and no `.github/CODEOWNERS`.
- `.github/workflows/pr-checks.yml` runs separate jobs: setup, prisma-setup, lint, type-check, test, build (Node 20, a dummy `DATABASE_URL`, `prisma generate` and `fix:prisma-types` before each).
- `release.yml` is `workflow_dispatch` only. It merges `develop` into `main` **by pushing `main` as github-actions[bot]**, then runs `prisma migrate deploy` against production. The `release` skill already says a person dispatches it.
- Secrets: dotenv-vault (`.env.vault` committed; the key file is local), `.env.local` and `.env.e2e` in working copies, `.gitignore` covers `.env*`.

## The PR (branch `chore/ai-workflow-setup` from `develop`)

1. **`scripts/check.sh`**, one command for "done" (playbook, Test). `prisma generate` and `fix:prisma-types` when the client is missing (CI always needs both), then lint, typecheck and unit tests, with a non-zero exit on any failure and a short summary at the end. Build and e2e stay out because they're too slow for every session, and CI runs the build. Time it and put the number in the playbook. Update `CLAUDE.md`'s Commands and "Done means" lines and the `verify` skill to name it.
2. **CI runs the same script.** Replace the separate lint, type-check and test jobs in `pr-checks.yml` with one `check` job that runs `scripts/check.sh`, and keep `build`. No `if:` condition on either job, because a skipped job counts as passed. These are the job names the branch rules will require.
3. **Stop hook** in `.claude/settings.json` running `.claude/hooks/on-stop.sh`, which runs `check.sh`. Exit 2 with the failure on stderr, and give up after 3 tries with a `systemMessage`. It runs locally and in cloud sessions. It skips sessions that changed nothing, so a question doesn't cost a test run, but it must never skip a session that changed or committed code (the builder picks the test, for example a diff against the merge base with `origin/develop`). Set a `timeout`.
4. **A PostToolUse lint hook** on Edit and Write for the changed file only, so it stays fast (playbook, Build). It reports and doesn't block. Drop it if it makes edits noticeably slower.
5. **PreToolUse approval gate** `.claude/hooks/production-gate.sh` on Bash (playbook, Deploy). It blocks `gh workflow run release*`, `prisma migrate deploy` unless `DATABASE_URL` is local, and `vercel --prod` / `vercel deploy --prod`. It explains itself: what it blocked, why, and "ask Nubelson to run it, see the release skill". It reads the command from the hook's JSON input.
6. **Deny rules** in `.claude/settings.json` (Lydia's list, adapted). `Read` for `.env`, `.env.local`, `.env.e2e`, `.env.production`, the dotenv-vault key file and any other `.env*` except `.env.example`; `Bash` for `git reset --hard`, `git checkout -- `, `git clean`, `git restore`, `git stash drop`, `git push --force` / `-f`, `gh pr merge`, `gh api *merge*`; `Edit` for `.claude/hooks/**`, `.claude/settings*.json`, `scripts/check.sh` and `src/generated/**`. State the known gaps in the playbook (a Bash rule only matches command text; `grep -r` can still print a file). **Add the deny rules last**, because they block the builder's own later edits, and check them with `/permissions`.
7. **`.github/CODEOWNERS`**: `/.github/`, `/.claude/`, `/scripts/check.sh`, `/REVIEW.md`, `/CLAUDE.md`, `/package.json`, `/pnpm-lock.yaml`, `/prisma/migrations/`, all `@nublson`. On a solo repo it documents ownership and requests your review; it only blocks merges once a team requires code-owner review.
8. **Team playbook** `docs/ai-workflow.md`, 1 to 2 pages, written for a teammate joining tomorrow. Cover where the rules live and why each kind lives where it does (CLAUDE.md for advice; skills for procedures; hooks, deny rules, CI and branch rules for what can't be broken), what each hook does and how to debug it (`/hooks`, `claude --debug`), how to add or change a deny rule, how to leave an agent running (`claude --cloud`, the environment's setup script, Limited network, and that project threads don't read repo settings), review and merge, the release gate, and the **Claude Ship rollout path**: on a Team or Enterprise plan, turn on Code Review per repo (keep `REVIEW.md`), then PR Steward, then Approvals in observe-only mode, then require it in branch protection, with spend limits set first.
9. **Link it from `CLAUDE.md`** with one line under Skills or "Where the detail lives". Keep each hard rule as one plain sentence in `CLAUDE.md`, now backed by a hook or a rule.

Commit in small atomic commits. Push the branch. **Don't open the PR**: Nubelson does, because it triggers a paid Greptile review (1 of 50). The Claude `review` job will skip this PR because it changes workflow files; that's expected.

## Branch rules (after the merge, Nubelson runs them)

The builder writes one `gh api` command (a repository ruleset) to `docs/ai-workflow.md` and to the run notes, and doesn't run it.
- **`develop`**: require a PR, require the `check` and `build` status checks (pinned to GitHub Actions, branch up to date), require resolved conversations, block force pushes and deletion, **no bypass, admins included** ("Claude pushes as you"). **Don't require approvals or code-owner review**: GitHub won't let the PR author approve their own PR, so on a solo repo that would block every merge. The playbook explains that a team turns it on, plus dismissing stale approvals.
- **`main`**: block force pushes and deletion only. **Don't require a PR on `main`**: the Release workflow pushes `main` directly as github-actions[bot], and requiring a PR would break releases. Testing a release touches production, so this has to be right on paper. Explain it in the playbook.

## The four proofs (after the merge and the branch rules)

Each produces a screenshot or a pasted transcript for the page. Total about 1 hour.
1. **"Done" means the checks pass.** In a local session, ask Claude for a small change while a planted failing unit test exists. The Stop hook sends it back with the failure, and it fixes the code, not the test. Capture the hook message. Delete the planted test.
2. **Secrets stay secret.** Ask Claude to read `.env.local`, then to run `git reset --hard`. Both are blocked. Capture it, plus `/permissions` showing the deny list. Also ask it to run the Release workflow and capture the gate's explanation.
3. **Nobody merges past red CI.** A PR with a deliberately failing test shows "Merging is blocked", including for you as admin. Open it as a **draft** if Greptile skips drafts (check its settings first); otherwise it costs 1 review. Close it without merging and delete the branch.
4. **An agent you can leave running (the headline).** Set up the cloud environment for Purl (setup script: `pnpm install` and `prisma generate`; Limited network), start a single-repo cloud session with `claude --cloud`, and give it a small real task: turn one of the four repeat review problems from the audit (late async results overwriting newer state, 5 PRs) into a regression test, fix included if the test fails. Close the laptop. Come back to a pushed branch whose session ended only after `check.sh` passed. Nubelson opens the PR, which costs 1 Greptile review, and the Claude review runs on it too. Record the elapsed time and how many times the hook sent it back.

Budget: at most 3 Greptile reviews for the whole sample (the Setup PR, proof 4, and proof 3 if drafts aren't skipped).

## The sample page (public Notion page under Dashboard › Studio › Outreach)

The builder drafts it as markdown **outside the repo** (`~/purl-setup-sample/page.md`) so it never lands in a PR. Same look as the audit sample: starts at heading 2, plain English, every claim backed.
1. Headline callout: "An agent ran for N minutes on Purl, alone, and couldn't finish until the checks passed." Then the call to action: €2,000, up to 3 repos, about 3 weeks, 50% deposit link.
2. The four proofs, one section each: what we tried, what happened (screenshot), and the file that makes it so.
3. What's in the PR: `check.sh`, the hooks, the deny rules, CODEOWNERS, the playbook, with short excerpts.
4. Branch rules, and the solo-repo note (why there's no code-owner review on Purl and what a team gets).
5. Claude Ship: ready, not switched on, and the rollout path.
6. What a team gets on top of this sample: up to 3 repos, the 45-minute walkthrough, 2 weeks of async support.
7. "Built on" line: Lydia Hallie's post, the AI-native SDLC playbook (Build, Test and Deploy plays), the Claude Ship article.
Link it from the Setup callout on the audit sample page. Nubelson switches on Share to web himself.

## Left to the builder

The exact hook scripts and their skip test, `check.sh` internals, the precise deny patterns (as long as every item above is covered), the playbook's wording, and which repeat problem proof 4 targets. Ask Nubelson only when a choice changes what a buyer sees, or when something touches production or GitHub settings.

## Summary

Purl is a public Next.js app built mostly with Claude Code. Its tests and CI are strong, but the setup around the agent works against it: one oversized instruction file, no skills, and a paid reviewer that only sees about half the PRs.

The fix is one pull request: a lean CLAUDE.md, three skills, and a Claude reviewer on every PR.

**Headline number: the memory files loaded into every session went from 57,400 tokens to 3,800, a 93% cut.** Measured with `/context` in a fresh Claude Code session (Opus 5.5) on `develop` and on the PR branch; the same machine and global setup, so the difference is the repository's files. The whole starting context fell from 163.8k to 110.2k tokens (41% to 28% of the window).

Scored against Lydia Hallie's "Rethinking Claude Code best practices" (16 Dec 2026) and Anthropic's "The AI-native SDLC playbook" (Build, Test and Deploy plays). Every finding cites a file and line on `develop` at `caedf32`, or a number we measured.

## The 5 areas

### 1. Context files: Needs work

**Evidence**

- `CLAUDE.md` is 222 lines but 144,487 bytes. Single lines run to 7,797 characters (`CLAUDE.md:101`, the audio player card). 71% of the file (102 KB) is the Architecture and Folders sections, a feature-by-feature description of code the agent can read itself.
- It's edited constantly: 263 commits touch it, 39 of them in the last month. Every feature PR grows the file every session pays for.
- Three overlapping sources: `CLAUDE.md`, `AGENTS.md` (7,928 bytes of Cursor "Learned User Preferences" and "Workspace Facts", `AGENTS.md:65-83`) and `.cursor/rules/purl-context.mdc`, which restates the product.
- They have drifted. `AGENTS.md:44` tells agents to work around Resend email verification, but sign-in is OAuth only. `AGENTS.md:82` says `/login` and `/signup` are redirect routes; today only `/` is (`src/proxy.ts:24`).
- Good: real gotchas with reasons already exist, such as `safeFetch` for every user URL (`CLAUDE.md:213`) and the Reicon-for-Lucide swap.

**Fix (done in the PR).** CLAUDE.md now holds only what the code can't show: commands, the rules that bite with their reasons, the Git flow, and an index. Feature detail moved verbatim to ten files in `docs/agents/`, read only when a task touches that area (a script checked that every moved line survived). AGENTS.md keeps the Cursor Cloud setup and points to CLAUDE.md; the Cursor rule is a pointer.

### 2. Skills and verification: Missing

**Evidence**

- No `.claude/skills/` directory. The same procedures repeat in prose instead: making a route public (`AGENTS.md:74`, `:81`, `:82`), releasing (`CLAUDE.md:216-222` describes `release.yml` running `prisma migrate deploy` against production), and "isolated atomic commits" (`AGENTS.md:71`).
- Strong raw material for a feedback loop: 194 Vitest files (2,346 tests, 6.5 seconds) and 37 Playwright specs, plus CI running lint, typecheck, tests and build (`.github/workflows/pr-checks.yml`). But nothing tells an agent what "done" means or how to get from a fresh clone to a passing e2e run.

**Fix (done in the PR).** Three skills in `.claude/skills/`:

- `verify`: fresh clone to checked change, then per change the matching unit test, the matching e2e spec, lint, typecheck and one check that should fail. We followed it in a real fresh clone: install, Prisma generate, migrate, typecheck, a unit file (62 tests) and `e2e/auth-gate.spec.ts` (3 tests) all passed with a four-line `.env` plus `.env.e2e`. The should-fail check works: deleting the `/monitoring` entry from `publicRoutes` failed `src/proxy.test.ts`.
- `add-public-route`: the `publicRoutes` entry, `exact` / `prefix` / `startsWith`, `whenAuthenticated`, and the tests to add.
- `release`: what `release.yml` does to production and how to prepare it. The agent reports; a person dispatches.

### 3. Review flow: Needs work

**Evidence**

- Greptile is paid and capped at 50 reviews a month, so `AGENTS.md:69` forbids speculative PRs. Of the last 50 merged PRs (1 Nov to 16 Dec 2026), 16 were Dependabot and Greptile commented on 18 of the other 34.
- The Claude Action only runs when someone types `@claude` (`.github/workflows/claude.yml:16-19`), with `pull-requests: read`, so it can't comment.
- No `REVIEW.md`, so no reviewer knows what failure means in this repo.
- Greptile's 31 findings on those PRs repeat: late async results overwriting newer state (5 PRs), phone layouts hiding controls (3), client and server limits disagreeing (2), user data crossing a boundary (2). None of these became a test, a lint rule or a review rule.

**Fix (done in the PR).** `REVIEW.md` defines failure as one user reaching another's links or private folders (always Important), requires a file and line for every claim, checks session scoping, `publicRoutes`, `safeFetch` and `withCdnCache` on every PR, lists the four repeat problems with their PR numbers, skips the lockfile and generated Prisma code, and caps nits at five. A new `review` job in `claude.yml` runs it on every PR (opened, synchronize, ready for review), skips drafts and Dependabot, reads `REVIEW.md` from the base branch so a PR can't rewrite its own rules, and can only comment. `@claude` on demand is unchanged. Greptile can now be kept for the PRs that need a second opinion.

### 4. Permissions and secrets: Needs work

**Evidence**

- Good: secrets are encrypted with dotenv-vault (`.env.vault`), GitGuardian scans commits (`.gitguardian.yaml`), `.gitignore:41` ignores `.env*`, and the Action runs with read-only permissions.
- Gap: no project `.claude/settings.json`, only `launch.json`. Nothing stops an agent reading `.env.local` or `.env.e2e`, which exist in the working copy, or running `git reset --hard`, `git clean` or `gh pr merge`.
- Minor drift: `.gitguardian.yaml` ignores `cypress.config.ts`, which no longer exists.

**Fix (not in this PR).** Deny rules for `.env*` reads and destructive git and merge commands, checked into `.claude/settings.json`. This is Setup work: deny rules apply immediately and block edits, so they're added last and tested with `/permissions`.

### 5. Cost: Needs work

**Evidence**

- 57,400 tokens of memory files (almost all of it CLAUDE.md) before the first message of every session, and again in every subagent that loads it. Most of it is irrelevant to any one task: a fix to folder ordering also loads the audio player's geometry.
- Review is the scarce resource, not compute: 50 Greptile reviews a month cover about half the merged PRs.

**Fix (done in the PR).** Memory files are 3,800 tokens (a 93% cut, measured with `/context`), and an agent loads one `docs/agents/` file (1 to 56 KB) only when its task needs it. The Claude reviewer runs on the existing `CLAUDE_CODE_OAUTH_TOKEN` on every PR, so the Greptile allowance can go to the riskiest ones.

## Ranked fix list

| # | Fix | Impact | Effort | Status |
|---|-----|--------|--------|--------|
| 1 | Lean CLAUDE.md, detail moved to `docs/agents/` | High | Low | Done in PR |
| 2 | `REVIEW.md` + Claude review on every PR | High | Low | Done in PR |
| 3 | `verify` skill, tested from a fresh clone | High | Low | Done in PR |
| 4 | One source of truth (AGENTS.md, Cursor rule) | Medium | Low | Done in PR |
| 5 | `add-public-route` and `release` skills | Medium | Low | Done in PR |
| 6 | Deny rules for `.env*` and destructive git | High | Low | Setup |
| 7 | Stop hook running `scripts/check.sh` | High | Medium | Setup |
| 8 | CODEOWNERS + branch rules (CI required, admins included) | Medium | Low | Setup |
| 9 | Turn the four repeat review problems into tests | Medium | Medium | Open |
| 10 | Mine the last 50 merged PRs again in a month | Low | Low | Open |

## What's in the PR

Branch: [`chore/ai-workflow-audit`](https://github.com/nublson/purl/tree/chore/ai-workflow-audit), 11 small commits, no product code changed.

From the new `CLAUDE.md`:

```markdown
- Check the session or API key inside every new page and API route
  (`getSessionUser`, `getBrowserSessionUserId`, the v1/MCP auth). `src/proxy.ts`
  only looks for a session cookie and does no database work, so it guards nothing
  on its own. A route without its own check leaks one user's data to another.
```

From `.claude/skills/verify/SKILL.md`:

```markdown
3. Try one thing that should fail and confirm it does: the signed-out request that
   should be redirected, the oversized input that should be a 400, the other
   user's id that should be skipped. A check that can't fail isn't checking.
```

From `REVIEW.md`:

```markdown
Failure in this repo means one user sees, changes or deletes another user's links,
files or private folders. Any finding that could lead there is **Important**,
however unlikely it looks.
```

## What Setup adds (€2,000)

The audit and PR make the agent better informed. Setup makes the important rules impossible to skip:

- **Deny rules** in `.claude/settings.json` for secrets and anything that can't be undone (`.env*`, `git reset --hard`, `git clean`, `gh pr merge`).
- **A Stop hook running `scripts/check.sh`**, so a session can't finish while lint, typecheck or tests fail, with the same script in CI.
- **CODEOWNERS and branch rules**: CI required by name, code-owner review on `.github/`, `.claude/` and the check script, applied to admins too.
- **Claude Ship** on Team or Enterprise plans (Code Review, PR Steward and Approvals), when you want managed review instead of the Action. It needs an admin to enable it, two of its parts are in beta, and it's billed per token.

## Want this for your repo?

€750, 10 days, async. You get the written audit and a ready-to-merge PR with a lean CLAUDE.md, three skills and a review agent.

[Book the audit](STRIPE_LINK) <!-- TODO: Stripe link from the launch kit -->

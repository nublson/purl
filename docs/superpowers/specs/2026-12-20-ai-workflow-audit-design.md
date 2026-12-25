# Sample AI Coding Workflow Audit on Purl — design

Approved by Nubelson on 2026-12-20. Run in Claude Code from the root of a local clone of `nublson/purl` (branch `develop`).
Suggested home in the repo: `docs/superpowers/specs/2026-12-20-ai-workflow-audit-design.md`.

## Intent and why

This is the public sample linked from every outreach DM for the **AI Coding Workflow Audit** (€750, async, 10 days, a written audit plus a ready-to-merge PR with CLAUDE.md, 3 skills and a review agent). A stranger who gets a cold DM clicks the link and has to think "that's my repo, I want this." Purl is the subject because it's public and it has the real problems a paying team has.

Outreach starts **Tue 22 Dec at 08:00 Lisbon**. The sample gets finished on Mon 21 Dec, with about **3.5 hours of Nubelson's time**. Tuesday's sends go out whatever state the sample is in.

## Goals

1. An **audit page** that scores Purl across the 5 audit areas, measured against the two references below, with real numbers and a ranked fix list.
2. A **PR on Purl** (`develop`) that delivers exactly what €750 buys, rebuilt to current practice. Nubelson merges it for real.

## Non-goals (Setup tier, €2,000; list them in the audit as "what Setup adds", don't build them)

- Hooks (the Stop hook running check.sh), permission deny rules, `scripts/check.sh`, CODEOWNERS and branch-protection rules.
- Claude Ship (Code Review, PR Steward, Approvals). It needs a Team or Enterprise plan and an admin to switch it on, PR Steward and Approvals are beta, and it's billed per token. The audit gets one line on the upgrade path.
- intent.md / spec.md templates and anything else from the playbook's Plan, Design and Maintain stages.
- Any change to product code.

## Anti-goals

- The sample promises more than €750 delivers.
- Nubelson spends Monday perfecting Purl instead of finishing the sample.
- Claims a reader can't check. Every finding cites a file and line, or a number we measured.

## References (score against these)

- Lydia Hallie, "Rethinking Claude Code best practices" (16 Dec 2026): https://claude.dev/blog/rethinking-claude-code-best-practices/
  Its key rules: keep only what the agent can't see in the code in CLAUDE.md; give each rule its reason; no all-caps MUST/NEVER, "think hard", stack or folder tours, or fixes for old model mistakes; procedures go in skills; hard rules go in deny rules, hooks or CI (keep one plain sentence in CLAUDE.md); a `verify` skill that works from a fresh clone; a fresh-context reviewer with REVIEW.md and nits capped at 5; the author agent never reviews its own PR; mine the last 50 merged PRs for repeat problems.
- "The AI-native SDLC playbook" (Louis Claxton, Anthropic). The PDF is in the Business project files. Use its Build (CLAUDE.md, skills, hooks), Test (feedback loop, evals in CI) and Deploy (AI in the PR review loop, hooks as approval gates) plays as the scoring lens. Its principle: every stage commits an artifact the next stage reads.
- Claude Ship: https://claude.com/resources/articles/introducing-claude-ship (mention only).

## Findings so far (first pass, verify each one before it goes on the page)

- **Context files.** `CLAUDE.md` is 222 lines but **144 KB** (single lines run to ~7,800 chars), roughly 36k tokens loaded into every session. Confirm with `/context`. Much of it is a feature changelog (folders, haptics, menus, iOS quirks) that the code already shows. `AGENTS.md` (8 KB) holds Cursor's "Learned User Preferences / Workspace Facts" and the Next.js block, and `.cursor/rules/purl-context.mdc` restates the product. Three overlapping sources, beginning to drift.
- **Skills.** None, although the same workflows repeat: implementing a plan file, isolated atomic commits, adding a public route (`publicRoutes` in `src/proxy.ts`), and releases (`release.yml` runs `prisma migrate deploy` against production).
- **Review flow.** Greptile is paid and rationed (50 reviews a month), so AGENTS.md forbids speculative PRs. `.github/workflows/claude.yml` only runs when someone tags `@claude`. There's no REVIEW.md.
- **Permissions and secrets.** Good: dotenv-vault plus GitGuardian, and the Action has read-only permissions. Gaps: no deny rules for `.env*`, and no project `.claude/settings.json` (only `launch.json`).
- **Verification.** Strong raw material: 231 test files (vitest plus ~38 Playwright specs) and CI with lint, typecheck, test and build. But no single command or skill that tells an agent "you're done only when this passes."
- **Cost.** Token cost of CLAUDE.md per session before and after; Greptile at 1 review per PR against an Action review on every PR.

## The PR (branch `chore/ai-workflow-audit` from `develop`)

1. **Lean `CLAUDE.md`.** Target under ~150 lines and under ~4k tokens. Keep only what the agent can't get from the code: commands, gotchas that bite (prisma generate, `safeFetch` for every user URL, Reicon not Lucide, named imports only, a `(public)` route still needs a `publicRoutes` entry, server-only modules, the Git flow to `develop`, no speculative PRs), each with its reason. Move feature detail into `docs/agents/*.md`, loaded on demand and linked from CLAUDE.md. Nothing gets deleted outright: either move it or confirm the code shows it.
2. **One source of truth.** `AGENTS.md` keeps the Cursor Cloud setup it needs and points to CLAUDE.md for everything else. Fold its learned preferences into CLAUDE.md or a skill. The Cursor rule stays a short pointer. Leave the Next.js agent block alone (`next dev` re-adds it).
3. **3 skills** in `.claude/skills/<name>/SKILL.md`:
   - `verify`: how to install, generate Prisma, seed and run the app from a fresh clone; for each change, run the matching unit and e2e tests, try one thing that should fail, and show the output. Follow it once in a fresh clone and fix any broken step.
   - `add-public-route`: the `(public)` group plus the `publicRoutes` entry, exact or prefix matching, `whenAuthenticated`, and a test.
   - `release`: the `develop` to `main` flow, versioning, and what the workflow does to production. The agent prepares, and a human triggers anything that touches production.
4. **Review agent.** Update `claude.yml` so the Action also reviews every PR (opened and synchronize) using `REVIEW.md`, and keep `@claude` on demand. `REVIEW.md` defines failure as "one user sees another user's links or private folders" (always Important); requires a file and line for every claim; checks `safeFetch` and `publicRoutes` on routing changes; skips the lockfile and generated Prisma code; caps nits at 5. Read-only permissions plus `pull-requests: write` for comments only.
5. **Optional, only if time allows:** a before/after on 1 to 3 small real tasks (tokens, turns, conventions followed). Skip it rather than overrun.

Watch out: **opening a PR on Purl triggers a paid Greptile review (1 of 50).** Push the branch. Nubelson opens the PR himself.

## The audit page (public Notion page under Dashboard › Business › Studio › Outreach)

Starts at heading 2, plain and minimal, in English.
1. Summary: 3 lines and the headline number (CLAUDE.md tokens before and after).
2. The 5 areas (context files, skills, review flow, permissions and secrets, cost), each with a score (Good / Needs work / Missing), evidence (a file and line, or a number), and the fix.
3. Ranked fix list: impact against effort, marking what the PR did and what's left.
4. What's in the PR, with a link to the branch or PR and an excerpt of the new CLAUDE.md, one SKILL.md and REVIEW.md.
5. What Setup adds (€2,000): hooks and check.sh, deny rules, CODEOWNERS and branch rules, and Claude Ship on Team/Enterprise.
6. Call to action: "Want this for your repo? €750, 10 days" with the Stripe link from the launch kit.
Nubelson switches on Share to web himself.

## Left to the builder

Exact line budget, which detail docs to split out, skill wording, and the scores. Ask Nubelson only when a choice changes what a buyer sees.

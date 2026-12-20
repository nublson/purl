# AI Workflow Audit (Purl sample) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the €750 audit deliverable on Purl: a lean CLAUDE.md, one source of truth for agent context, three skills, a review agent with REVIEW.md, and the audit page draft.

**Architecture:** Documentation and CI config only. Feature detail moves out of CLAUDE.md verbatim into `docs/agents/*.md` (loaded on demand); CLAUDE.md keeps what the code can't show. Skills live in `.claude/skills/<name>/SKILL.md`. The existing `claude.yml` Action gains a review job on `pull_request`.

**Tech Stack:** Markdown, GitHub Actions (`anthropics/claude-code-action@v1`), pnpm, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-ai-workflow-audit-design.md`

## Global Constraints

- Branch `chore/ai-workflow-audit` from `develop`. Push the branch; never open the PR (it triggers a paid Greptile review).
- No hooks, deny rules, `scripts/check.sh`, CODEOWNERS, branch rules or Claude Ship in the PR. They go in the audit as "what Setup adds".
- No product code changes.
- Lean CLAUDE.md: under ~150 lines and under ~4k tokens.
- Nothing deleted outright from CLAUDE.md: move it to `docs/agents/` or confirm the code shows it.
- Every rule kept gets its reason. No all-caps MUST/NEVER, no "think hard", no folder tours.
- Leave the Next.js agent block in AGENTS.md exactly as is.
- REVIEW.md: failure = one user sees another user's links or private folders (always Important); file and line for every claim; check `safeFetch` and `publicRoutes` on routing changes; skip lockfile and generated Prisma code; nits capped at 5.
- Review Action permissions: read-only plus `pull-requests: write` for comments.
- Every audit finding cites a file and line or a measured number.
- Small atomic commits. Audit page markdown starts at heading 2.

## Review Focus

- A link in lean CLAUDE.md to a `docs/agents/*.md` file that doesn't exist: check every link resolves.
- Text lost in the move: byte count of moved sections must equal the original sections' bytes (verbatim move).
- A `verify` step that fails on a fresh clone (missing `.env.e2e`, Prisma client not generated): follow it in a real fresh clone.
- The review job running on Dependabot PRs or forks without secrets: skip it when the actor is `dependabot[bot]`, and let fork PRs fail closed (no secrets) rather than leak.
- `claude.yml` YAML that no longer parses, or the `@claude` path broken: parse the file and keep the original job unchanged.

---

### Task 1: Move feature detail to `docs/agents/`

**Files:**
- Create: `docs/agents/architecture.md` (CLAUDE.md lines 33–74 and 142–175: route groups, core library, save flow, auth and routing, components, monitoring, database)
- Create: `docs/agents/links-and-folders.md` (lines 75–98)
- Create: `docs/agents/media-and-uploads.md` (lines 99–121)
- Create: `docs/agents/import-export.md` (lines 122–135)
- Create: `docs/agents/static-pages.md` (lines 136–141)
- Create: `docs/agents/testing.md` (lines 176–196)
- Create: `docs/agents/gotchas.md` (lines 197–215, the long-form gotchas incl. browser extension, SEO, iOS)

- [ ] Step 1: Cut each range from the current CLAUDE.md into its file verbatim, under a one-line intro saying it was moved from CLAUDE.md on 2026-12-20 and that the code is the source of truth.
- [ ] Step 2: Verify: concatenated moved ranges' byte count equals the sum of bodies in `docs/agents/*.md` minus intros.
- [ ] Step 3: Commit `docs(agents): move feature detail out of CLAUDE.md`.

### Task 2: Lean CLAUDE.md

**Files:** Modify `CLAUDE.md`

- [ ] Step 1: Rewrite with sections: What Purl is (3 lines), Commands, Rules with reasons (safeFetch, prisma generate, Reicon, named imports, `publicRoutes`, server-only + `*-shared.ts`, real auth checks server-side, local DB only for e2e, additive migrations, UI wrappers, context + `use-*` hooks), Git workflow (branches from `develop`, PRs to `develop`, atomic commits, no speculative PRs because Greptile is rationed), Skills, Where detail lives (links to Task 1 files).
- [ ] Step 2: Verify `wc -l` < 150, `wc -c` < 16000 (~4k tokens), every `docs/agents/` link exists, no `MUST|NEVER|IMPORTANT` in caps.
- [ ] Step 3: Commit `docs: cut CLAUDE.md to what the code can't show`.

### Task 3: One source of truth

**Files:** Modify `AGENTS.md`, `.cursor/rules/purl-context.mdc`

- [ ] Step 1: AGENTS.md keeps Cursor Cloud env setup and key commands, points to CLAUDE.md for everything else; Learned preferences/facts folded into CLAUDE.md (Task 2); stale facts dropped (Resend email verification: sign-in is OAuth only; `/login`/`/signup` redirect routes: only `/` is one now, `src/proxy.ts:24`). Next.js block untouched.
- [ ] Step 2: Cursor rule becomes a 3-line pointer.
- [ ] Step 3: Commit `docs: make CLAUDE.md the one source of agent context`.

### Task 4: Three skills

**Files:** Create `.claude/skills/verify/SKILL.md`, `.claude/skills/add-public-route/SKILL.md`, `.claude/skills/release/SKILL.md`

- [ ] Step 1: `verify`: fresh-clone setup (pnpm install, `.env.e2e` from `.env.example` template, `prisma generate`, `migrate deploy` on local DB), per-change: matching `vitest` file + matching e2e spec, `pnpm lint && pnpm typecheck`, one should-fail check, paste output.
- [ ] Step 2: `add-public-route`: `(public)` page + `publicRoutes` entry, `exact`/`prefix`/`startsWith`, `whenAuthenticated`, test in `src/proxy.test.ts` and `e2e/auth-gate.spec.ts`.
- [ ] Step 3: `release`: develop→main via `release.yml` dispatch, what it does (merge, build, production `migrate deploy`, destructive guard, deploy gate, extension + MCP publish), version bumps from `auto-bump-versions.yml`; agent prepares, human dispatches.
- [ ] Step 4: Follow `verify` once in a fresh clone; fix any broken step.
- [ ] Step 5: Commit each skill separately.

### Task 5: Review agent

**Files:** Create `REVIEW.md`; Modify `.github/workflows/claude.yml`

- [ ] Step 1: REVIEW.md per Global Constraints, plus repeat problems mined from the last 50 merged PRs.
- [ ] Step 2: Add `review` job on `pull_request: [opened, synchronize, ready_for_review]`, skip drafts and Dependabot, prompt tells it to read REVIEW.md (the Action doesn't read it on its own), permissions `contents: read`, `pull-requests: write`, `id-token: write`, `actions: read`. Existing `@claude` job unchanged.
- [ ] Step 3: Parse YAML; commit `ci: review every PR with Claude against REVIEW.md`.

### Task 6: Audit page

**Files:** Create `docs/audit/2026-12-ai-workflow-audit.md`

- [ ] Step 1: Sections per spec (summary + headline number, 5 areas scored with evidence, ranked fix list, what's in the PR with excerpts, what Setup adds, CTA). Start at heading 2.
- [ ] Step 2: Commit `docs(audit): draft the sample audit page`.

### Task 7: Final checks and push

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`; push `chore/ai-workflow-audit` to origin. Do not open a PR.

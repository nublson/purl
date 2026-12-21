# CLAUDE.md

Purl is a calm place to save and share links ("pearls") and uploaded files. One Next.js App Router app (not a monorepo) with Prisma on Postgres, Better Auth and Supabase Realtime. There is no AI layer in the product. Every account gets the same 1,000 links and 250 MB of uploads; there are no paid plans.

This file holds only what the code can't tell you. Feature detail lives in `docs/agents/` (index at the end): read the file for the area you're changing before you change it. Before building or changing UI, read `DESIGN.md`.

## Commands

```bash
pnpm install
pnpm prisma generate          # needed before pnpm dev when src/generated/prisma is missing
pnpm dev                      # port 3000
bash scripts/check.sh         # lint + typecheck + unit tests: the one command for "done" (about 15s)
pnpm lint
pnpm typecheck
pnpm test                     # vitest, one pass
pnpm vitest run src/lib/entitlements.test.ts   # one file
pnpm exec playwright install chromium webkit   # once, for e2e
pnpm test:e2e                 # Playwright, Chromium + WebKit, local database only
pnpm build                    # runs prisma generate itself
pnpm build && pnpm start      # the only way to test the PWA: the service worker is off in dev
```

Done means `bash scripts/check.sh` exits 0, the matching e2e spec passes, and you've shown the output. A Stop hook runs `check.sh` before a session can end and CI runs it as the `check` job, so fix the code, not the check. The `verify` skill has the steps.

## Rules, and why

- Send every user-supplied URL through `safeFetch` (`src/lib/safe-outbound-fetch.ts`), never plain `fetch`. Saved URLs are attacker-controlled, so a raw fetch is an SSRF hole into Vercel's network. `safeFetch` also runs under `Sentry.suppressTracing`, which keeps saved URLs out of traces.
- Check the session or API key inside every new page and API route (`getSessionUser`, `getBrowserSessionUserId`, the v1/MCP auth). `src/proxy.ts` only looks for a session cookie and does no database work, so it guards nothing on its own. A route without its own check leaks one user's data to another.
- A new page under `src/app/(public)/` also needs an entry in `publicRoutes` in `src/proxy.ts`, because the route group alone doesn't skip the sign-in redirect. Extend `publicRoutes` (with `match: "prefix"` or `"startsWith"`) rather than adding special-case path checks. The `add-public-route` skill has the steps.
- Never wrap a route that reads a session or API key in `withCdnCache` (`src/lib/cdn-cache.ts`): the CDN would serve one user's answer to everyone.
- Keep server-only modules (anything importing Prisma or `pg`) out of the client bundle: start them with `import "server-only"` and put shared types, constants and pure functions in a `*-shared.ts` sibling (see `src/utils/link-content-type-shared.ts`). A client component that imports the server module pulls Prisma into the browser bundle; `server-only` turns that into a build error.
- Icons come from `reicon-react`, not Lucide. `components.json` still says `"iconLibrary": "lucide"` because the shadcn CLI has no Reicon option, so `shadcn add` writes `lucide-react` imports: swap each one (`CheckIcon` → `Check`, `XIcon` → `X`, `ChevronDownIcon` → `ChevronDown`, `Loader2Icon` → `Loader`; names at reicon.dev) and don't install `lucide-react`. ESLint rejects it, and namespace imports from `reicon-react` or `@radix-ui/*`, so use named imports.
- Keep migrations additive (no drops, deletes or type changes in a normal release). The Release workflow runs `prisma migrate deploy` against production before the new code deploys, while the previous deploy keeps serving the old code. The `release` skill explains the gate.
- Never start the Release workflow, migrate a hosted database or deploy to production yourself: a person does. A hook blocks these commands (`.claude/hooks/production-gate.sh`).
- Never read a `.env*` file other than `.env.example`, and never edit `.claude/hooks/`, `.claude/settings*.json`, `.githooks/`, `scripts/check.sh` or `src/generated/`. Deny rules refuse both; if one is in your way, say so instead of working around it.
- Run e2e only against the local database (`.env.e2e`, see `docs/agents/testing.md`). The tests create and delete users, folders and links, and dev and preview share the hosted `purl-dev` database. `playwright.config.ts` refuses any non-localhost `DATABASE_URL`.
- Never add a secret to `next.config.ts` `env`: that ships it to the browser. Supabase variables use the Vercel integration's names (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`); only the URL and anon key go to the client.
- Keep log lines and Sentry events free of saved URLs, titles and notes. Users' links are private, and logs go to Sentry and Vercel's drain (`docs/agents/monitoring.md`).
- Start hover timers from `onPointerEnter` and skip `pointerType === "touch"`, never from `onMouseEnter`. iOS Safari holds a tap's click until any timer started on its emulated `mouseover` has run, which made every row tap ~400ms late.
- When you change the 1,000-link cap (`MAX_SAVED_LINKS` in `src/lib/limits.ts`), also update the in-app copy and tell the owner: the API docs and Terms are Notion pages, outside the repo.
- Keep heavy, rarely used modules out of Home's static imports (load them with `next/dynamic`); Home's first load is the one users feel.

## Code conventions

- Use the existing wrappers (`dialog-wrapper`, `dropdown-wrapper`, `alert-dialog-wrapper`, `tooltip-wrapper` in `src/components/`) for modals, menus and confirms, instead of raw Radix or shadcn primitives, so focus and motion stay consistent.
- Share reactive state across components with React context, not custom events or emitters. A context file exports only the context and its Provider; its `useX` hook goes in `src/hooks/use-*.ts` (see `src/contexts/usage-context.tsx` and `src/hooks/use-usage.ts`).
- Write Vitest tests for business logic, not shallow UI wrappers. `src/vitest.setup.ts` sets a dummy `DATABASE_URL` and mocks `server-only`, `undici` and DNS so SSRF guards pass in tests; don't bypass it.
- Next.js here is 16.x and differs from older training data: read the guide in `node_modules/next/dist/docs/` before writing Next.js code.

## Git and pull requests

- Branch from `develop` (`feat/…`, `fix/…`, `chore/…`) and target PRs at `develop`. `main` only receives the Release merge. Don't commit to `develop` or `main` directly.
- Commit in small, logical, atomic commits per area, not one catch-all commit.
- Open a pull request only when asked, and only once the work is finished. Every PR triggers a paid Greptile review (50 a month), so don't open speculative PRs, split one change across several, or push follow-up commits to an open PR without asking.
- When you implement a plan file, treat the plan as read-only and work through it until every step is done.

## Debugging hints

- `SCRAPE_FAILED` on every URL in local dev usually means `SAFE_OUTBOUND_HTTP_PROXY` is set but unreachable (or answers 407). Unset it, or test it with `curl -x "$SAFE_OUTBOUND_HTTP_PROXY" https://example.com`, before debugging the scrapers. More in `docs/production-outbound-proxy.md`.
- Sign-in is Google or GitHub OAuth only (Apple when its env vars exist). Local dev needs OAuth apps with callbacks `http://localhost:3000/api/auth/callback/{google,github}`; e2e signs in with minted test sessions instead.
- Test the iOS keyboard in the iOS Simulator's Safari at `localhost:3000`: Next's dev server blocks its scripts on `127.0.0.1`.

## Skills

- `verify`: from a fresh clone to a checked change. Use before saying any task is done.
- `add-public-route`: make a page or API path reachable without signing in.
- `release`: ship `develop` to production. You prepare; a person dispatches the workflow.

## Where the detail lives

Read only what your task touches:

- `docs/ai-workflow.md`: the guardrails (check script, hooks, deny rules, branch rules), how to leave a session running, and how to change them.
- `docs/agents/product.md`: what Purl is, the save and storage caps and their error codes.
- `docs/agents/architecture.md`: route groups, `src/lib/` modules, the save flow, the landing demo, auth and routing, OAuth scopes, Prisma.
- `docs/agents/links-and-folders.md`: folders, bulk selection, views, the search field, pasting many links, sharing, ordering, haptics, shortcuts.
- `docs/agents/media-and-uploads.md`: media links and faces, the audio player, the media viewer, uploads and their limits, the share target, Show live embeds.
- `docs/agents/import-export.md`: bookmarks import and export, the enrich cron.
- `docs/agents/static-pages.md`: the Notion-backed pages and their webhook.
- `docs/agents/monitoring.md`: Sentry setup and its privacy settings.
- `docs/agents/testing.md`: Vitest mocks, Playwright setup, seeding and sign-in.
- `docs/agents/gotchas.md`: iOS keyboard, bundle size, SEO and agent discovery, the browser extension, Supabase, the outbound proxy.
- `docs/agents/ci-and-environments.md`: CI, the Release workflow, the dev database.

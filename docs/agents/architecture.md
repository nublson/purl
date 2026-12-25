# Architecture: route groups, the core library, the save flow, auth and routing, the database

> Moved verbatim from CLAUDE.md on 2026-12-20 so it loads only when a task needs it. The code is the source of truth: when this disagrees with it, trust the code and fix this file.

## Architecture

Single Next.js App Router application (not a monorepo).

### Route groups

- `src/app/(public)/` — Marketing site (landing page with Google/GitHub sign-in)
- `src/app/(private)/` — Authenticated app: `/home` (save links), `/folders/[slug]` (one folder's links)
- `src/app/api/` — API routes (links, folders, auth, feedback, user, v1, MCP, pdf-proxy)
- `src/app/sw.ts` — Serwist PWA service worker (compiled to `public/sw.js` on build; **disabled in dev**)
- `src/app/~offline/` — Static offline fallback page
- **Landing page** (`src/app/(public)/page.tsx`, static): pieces in `src/components/landing/` (`LandingHero`, `ProductPreview`, `LandingFooter`, `LandingIntro`); no top bar. The hero is left-aligned on the product panel's left edge (the same `md:px-[6%]` as `ProductFrame`, against the same parent): the pearl and a "Purl" wordmark (`BrandMark`, shared with the static pages; the pearl is decorative) arrive first, then a quiet 46px headline (36px on phones), the sub-headline, and the sign-in buttons; the demo is the big moment. Inter loads its `opsz` axis (root layout), so headlines get its display cut. The copy lives in `landing-hero.tsx` / `landing-footer.tsx`. The theme follows the system (dark first), with the panel's glow in globals.css (`--pearl-glow`, `pearl-glow` utility: a shadow cast up from the panel's top edge, behind the opaque panel); the headline has no special styling ("pearls" is plain text). The first-visit arrival is CSS only (`landing-arrive` / `landing-rise` / `landing-row` keyframes, all under `html:not([data-landing-seen])`; reduced motion swaps them for a plain `landing-fade`): `LandingIntro` writes `localStorage["purl:landing-seen"] = "1"` 1,400ms after load (just past the arrival), and the inline `LANDING_SEEN_SCRIPT` (`src/lib/landing-intro.ts`, in the root layout's `<head>`, so it runs on every full load) sets `data-landing-seen` on `<html>` before paint on later visits; `LandingIntro`'s `useLayoutEffect` does the same for client navigations (log out → `/`). `both` fill keeps content visible without JS. The product panel is a live, read-only demo of the `@purl` account (`DEMO_USERNAME` in `src/lib/demo-links.ts`): `getDemoFolders` (`src/lib/demo-folders.ts`) reads its **public** folders (in its owner's order) and their latest links, the page revalidates hourly (`revalidate = 3600`; `pnpm dev` renders per request) and on demand: every link/folder write calls `broadcastLinksChanged`, whose deferred task also runs `revalidateLandingDemoFor` (`src/lib/demo-revalidation.ts`: `revalidatePath("/")` when the writer is `@purl`), so the account's changes show on the next visit. With no `purl` user or no public folders, `getDemoFolders` returns null and the page keeps the still `ProductPreview`. `DemoProvider` (`src/components/landing/demo-provider.tsx`) feeds the app's real providers demo data: `FoldersProvider` `offline` (never fetches), `LinkViewProvider` `persist={false}`, `CurrentFolderProvider`/`CurrentUserProvider`, and no `LinksSyncProvider`; `LandingDemo` then draws the app's own header controls (folder menu, share popover, + menu, List / Grid switch, account menu) and `LinkItem`/`LinkCard` by day, list or grid (at most three columns: `DEMO_GRID_COLUMNS` / `DEMO_GRID_FRAME`, passed to `LinkGrid` as `columns`), opening on the account's first public folder in its owner's order (nothing is hardcoded to a folder name). `useIsDemo` (`src/contexts/demo-mode-context.tsx`) switches these components: `FolderSelectDropdown` (folders switch in place, digit keys too, Home/New/Edit/Delete disabled), `FolderSharePopover` (Public on and locked, Copy works), `HeaderAddMenu` (no `A` or `U`; Apps & Extensions links open), `User` (`@purl`, Settings/Feedback/Log out disabled, Folder tags disabled), the header's List / Grid switch (local state, `LinkViewProvider persist={false}`), `LinkItem` and `LinkCard` (links open in a new tab, no selection, menu or read marking; an audio pearl plays in place instead). The demo makes no `/api/` requests. e2e: `e2e/landing-demo.spec.ts` (it creates the `purl` user, so local database only). The footer's API, MCP, Privacy and Terms links go to the static pages (see Static pages). e2e: `e2e/landing.spec.ts`. **Preview image:** `src/app/opengraph-image.tsx` (the site's, inherited by any page without its own; rebuilt daily) and each static page's `opengraph-image.tsx` (its Notion title and description, refreshed with the page) all draw `renderSiteOgImage` (`src/components/site-og-image.tsx`): the Purl mark, headline and line on the left, the site's host (`BASE_URL`) at the bottom; the site's alone (`showcase`) adds six hand-picked links (`SHOWCASE_LINKS`, fixed, not an account's) as grid cards fading in on the right, and the static pages' are text only. Thumbnails and favicons go through `fetchImageAsDataUrl`, so favicons must be PNG/JPEG (the renderer can't read .ico or SVG: use the site's `apple-icon.png` or Google's favicon service), and the renderer ignores `em` letter-spacing (use px). The palette, pearl/globe marks and Inter loader are shared with the shared folder's image in `src/lib/og-theme.ts`. The proxy lets `/opengraph-image*` and `<static page>/opengraph-image*` through (Next adds a hash to nested ones).

### Core library (`src/lib/`)

Business logic. Key modules:

| Module | Purpose |
|--------|---------|
| `links.ts` | Link CRUD, `scrapeLinkMetadata`, `resolveLinkFromUrl` |
| `server-detect-content-type.ts` | SSRF-safe HEAD/sniff to classify URL |
| `safe-outbound-fetch.ts` | SSRF-hardened fetch wrapper — **all outbound HTTP must go through this** |
| `folders.ts` | Folder CRUD, slugs, `FolderSummary`, folder cap (`MAX_FOLDERS`) and ownership checks |
| `folder-errors.ts` | `mapFolderError` — shared folder error → HTTP response mapping for `/api/folders` and `/api/v1/folders` |
| `limits.ts`, `entitlements.ts`, `usage-summary.ts` | Flat save and storage caps and the Settings → Usage lines |
| `uploads.ts`, `upload-token.ts`, `uploads/`, `save-uploads.ts` (client), `sweep-uploads.ts` | Uploads to Vercel Blob: rows, tokens, file rules, the client queue, the orphan sweep (see Media and uploads) |
| `auth.ts`, `prisma.ts` | Better Auth and Prisma client singletons |
| `notion.ts` | Notion CMS reads for the static pages, rendered with notionic (see Static pages) |
| `usernames.ts` | Username validation/generation rules, changed only via `PATCH /api/user/username` |
| `realtime-broadcast.ts` | Supabase Realtime sync |
| `proxy-rate-limit.ts` | Optional Upstash Redis rate limiting (applied in `src/proxy.ts`) |

### Save flow

Saving is fully **synchronous**; there is no background processing:

1. `POST /api/links` (or v1 API / MCP `save_link`) → `assertCanSaveLink` → `detectContentType` + `scrapeLinkMetadata`
2. Insert (or refresh, for a duplicate URL) the `Link` row. A duplicate deleted while its metadata was resolving (the app sends a delete 5 s after the row leaves the list, so delete-then-resave gets here; Prisma `P2025` on the update) is inserted fresh with the metadata already resolved, never a 500.
3. `broadcastLinksChanged` → Supabase Realtime → client refresh

**X posts** (`getXPostId` in `src/utils/x-post.ts`: x.com and twitter.com `/status/<id>`) are read from X's public oEmbed endpoint (`scrapeXPostMetadata` in `links.ts`), never the page, which is an empty shell titled "X" without JavaScript (since December 2026). It gives the author ("Name (@handle) on X") and the text; no image, long posts cut, and an Article has no text. No answer (deleted, private) falls back to the domain like any failed scrape.

**A re-save never erases details** (`refreshExistingLink`): the stored description and thumbnail stay when the lookup found none, and the stored title stays when the lookup failed (its title is only the domain) or found an X post without the text the row has (an Article, whose stored title may be its headline).

Uploaded files take their own path, `POST /api/uploads { upload }` after the browser has put the file in Blob, also synchronous and ending in `broadcastLinksChanged` (see Media and uploads under Folders).

### Authentication & routing

- **Better Auth** (`src/lib/auth.ts`) — sign-in is Google/GitHub OAuth only (Apple is enabled when its env vars exist), sessions stored in Postgres
- **`src/proxy.ts`** — Next.js middleware: rate limiting, and an **optimistic** sign-in check (a Better Auth session cookie is present; no database work, as Next.js and Better Auth recommend). Without the cookie, private pages redirect to `/`. Only `/` (which sends signed-in users to `/home`) validates the session there, so a stale cookie can't loop `/` ↔ `/home`; `@/lib/auth` is imported dynamically for that (and for API-key rate limiting), keeping Better Auth and Prisma out of the proxy's cold start (it was ~1.2s p75 cold). API routes (`/api/*`) pass through to their handlers.
- **The real checks are server-side, where the data is:** the `(app)` layout and `/oauth/consent` `redirect("/")` without `getSessionUser()`, and every API route checks its own session or key (`getSessionUser`, `getBrowserSessionUserId`, `auth.api.getSession`, MCP/v1 auth) and answers 401. A new private page or API route must do the same: the proxy no longer guards it. e2e: `e2e/auth-gate.spec.ts`.
- **OAuth discovery** (`/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, Better Auth's MCP metadata) is the same for every caller (Better Auth builds it from `BETTER_AUTH_URL`, not the request; `src/app/.well-known/oauth-discovery.test.ts` checks every host gets the same document), so both routes are wrapped in `withCdnCache` (`src/lib/cdn-cache.ts`: `public, s-maxage=3600, stale-while-revalidate=86400`, errors uncached) and the CDN answers MCP clients' lookups. Never use `withCdnCache` on a route that reads a session or API key.
- **Save-only OAuth tokens (`links:save`):** a third-party site (the registered public client `nublson-com`, from a migration; redirects `https://nublson.com/purl/callback` and the localhost one) and the browser extension (`purl-extension-chrome` / `purl-extension-safari`, `EXTENSION_CLIENT_IDS`, redirect `/extension/connected`; see Browser extension) can get a token that can only save links. The scope is `SAVE_SCOPE` in `src/lib/oauth-scopes.ts`, advertised in discovery and accepted by the OAuth plugin. Guards: MCP rejects these tokens (`verifyToken` returns `undefined`, so `/api/mcp` answers 401); `POST /api/v1/links/save` is the one endpoint they open and takes a Bearer token only (no cookie or API key); `GET /api/v1/links` and the rest stay cookie/API-key. `src/lib/oauth-route.ts` wraps `src/app/api/auth/[...all]/route.ts`: the `SAVE_ONLY_CLIENT_IDS` (the portfolio and both extension clients) may request only `links:save` + `offline_access` (anything else, or no scope, is a plain 400), must send an S256 `code_challenge` (else a plain 400) and are forced to `prompt=consent`, because Better Auth only consents on that and only checks PKCE when a challenge is sent; any other client never gets `links:save`: discovery advertises it and clients such as Claude ask for every advertised scope, so it's dropped from their authorize request (with it their token would be one MCP refuses, and the consent screen would describe save-only access), and a request for it alone (or with `offline_access` only) is a plain 400; the token endpoint answers CORS (preflight 204, `Access-Control-Allow-Origin` echoed, never credentials) for any browser extension origin (`chrome-extension://…`, `safari-web-extension://…`: ids differ per install, and without it Safari hides the answer from an extension that wasn't granted access to Purl's site, so a refresh reads as a network failure) and for exact origins in `OAUTH_CORS_ORIGINS` (comma-separated; unset = none), so `OAUTH_CORS_ORIGINS=https://nublson.com` must be set in Vercel Production (and the dev Preview if the portfolio uses it) or the browser's token exchange/refresh fail CORS. Denying consent redirects with `error=access_denied` but no `state` (Better Auth), so the portfolio must handle an error callback without `state`. The refresh grant works with `client_id` alone but does not rotate or invalidate earlier tokens (no reuse detection); disconnecting in Settings → Connected apps (`revokeConnectedApp`) deletes them all. e2e proof was manual against the local database (no spec: OAuth sign-in can't be automated). **Signing out of Purl revokes only the save-only clients' connections** (`revokeSaveOnlyAppsOnSignOut` in `src/lib/auth-hooks.ts`, a Better Auth `hooks.before` on `/sign-out` in `auth.ts`: `revokeConnectedApp(userId, clientId)` for each of `SAVE_ONLY_CLIENT_IDS` deletes its tokens and consent while the session is still readable; a failure is logged per client and never blocks the sign-out), so the portfolio's or extension's next save gets a 401 and runs the connect flow, which asks for a sign-in; other connected apps (Claude and other MCP clients) are untouched.
- Every user has a unique `username` (rules in `src/lib/usernames.ts`), changed only via `PATCH /api/user/username`

### Components (`src/components/`)

- `ui/` — Radix UI + shadcn/ui base components
- `animate-ui/` — Motion animations
- `skeletons/` — Loading states

### Database (Prisma)

Key enum: `ContentType` (WEB, YOUTUBE, PDF, AUDIO, IMAGE, VIDEO).

Prisma client output: `src/generated/prisma` (gitignored — must be generated).

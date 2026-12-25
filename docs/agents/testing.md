# Testing: Vitest and Playwright

> Moved verbatim from CLAUDE.md on 2026-12-20 so it loads only when a task needs it. The code is the source of truth: when this disagrees with it, trust the code and fix this file.

## Testing

Vitest, node environment. Test files: `src/**/*.test.ts`.

`src/vitest.setup.ts` handles three important mocks that must not be bypassed:
- Sets a dummy `DATABASE_URL` so Prisma modules load without a real DB
- Mocks `server-only` so server modules can be imported in tests
- Mocks `undici` fetch to respect `globalThis.fetch` stubs
- Mocks `node:dns/promises` to return a public IP (passes SSRF guards)

Test patterns: mock `globalThis.fetch`, mock Prisma client calls, mock Supabase clients. Tests focus on business logic — avoid shallow UI-only wrappers.

### End-to-end (Playwright)

`e2e/*.spec.ts`, run with `pnpm test:e2e` in Chromium and WebKit (not in CI); install the browsers once with `pnpm exec playwright install chromium webkit`. It reuses a running `pnpm dev` on :3000 or starts one, and loads `.env` + `.env.local` like the app. Each worker first checks the app accepts its test session, so a reused server running with a different database or auth secret fails fast with a clear error. The save test fetches `https://example.com`, so it needs network access.

- **Local database only.** `playwright.config.ts` refuses to run unless `DATABASE_URL` points at localhost: the tests create and delete users, folders and links (and `landing-demo.spec.ts` creates the `purl` user). Local, dev and preview run on the hosted `purl-dev` Supabase database, so e2e uses a git-ignored `.env.e2e`, loaded after `.env.local` (and inherited by the dev server Playwright starts): `DATABASE_URL` for the local Docker Postgres (`purl-postgres`, `postgresql://purl:purl@127.0.0.1:5432/purl_dev`; migrate it with `DATABASE_URL=… pnpm prisma migrate deploy`), `BETTER_AUTH_URL`/`BASE_URL` on `http://localhost:3100`, `NEXT_DIST_DIR=.next-e2e` (`distDir` in `next.config.ts`) and empty `SUPABASE_*`, so that server runs beside your own `pnpm dev` on :3000 without sharing its port, `.next` cache or Realtime. The template is in `.env.example`.
- **Sign-in:** OAuth can't be automated, so `e2e/fixtures.ts` gives each worker its own `@purl.test` user (reserved domain, deleted afterwards) and signs the browser in with session cookies minted by a test-only Better Auth instance with the `testUtils` plugin (`e2e/support/auth.ts`, same DB, secret and base URL as the app). Nothing test-only ships in `src/lib/auth.ts`. Opt out per test with `test.use({ signedIn: false })`.
- **Seeding** goes through plain `pg` (`e2e/support/db.ts`), not the generated Prisma client, which Playwright's CommonJS loader can't load. Use the `seed` fixture (`seed.link`, `seed.folder`); every test starts with no links or folders.
- **Hydration:** pages are server-rendered, so a control can be clicked before React hydrates it. Call `waitForHydration(page, selector)` before interacting with client-only controls (menus, dialogs).

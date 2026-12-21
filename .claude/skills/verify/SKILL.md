---
name: verify
description: Prove a change works before calling it done. Use before reporting any task in Purl as finished, before committing a feature or fix, and when setting the repo up from a fresh clone. Covers setup with a local database, the matching unit and e2e tests, lint, typecheck, and one check that should fail.
---

# Verify

A task is done when the checks below ran on this change and you showed their output. Tests that passed before your change prove nothing about it.

## 1. From a fresh clone (skip what's already there)

Needs Node 20 or newer (CI uses 20), pnpm, and a Postgres on `127.0.0.1:5432` with a `purl` / `purl` role (Docker `purl-postgres` or a local install).

```bash
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 -U purl purl_dev          # once; skip if it exists
```

Create `.env` (git-ignored). Four lines are enough to build, test and run e2e; OAuth sign-in in the browser also needs the Google or GitHub keys from `.env.example`:

```bash
BETTER_AUTH_SECRET=<openssl rand -hex 32>
BETTER_AUTH_URL=http://localhost:3000
BASE_URL=http://localhost:3000
DATABASE_URL=postgresql://purl:purl@127.0.0.1:5432/purl_dev
```

Create `.env.e2e` from the e2e template at the end of `.env.example` (uncomment its lines). It points the tests and their own dev server at the local database on port 3100, so they never touch the hosted `purl-dev` database and never collide with your `pnpm dev` on 3000.

```bash
pnpm prisma generate
DATABASE_URL=postgresql://purl:purl@127.0.0.1:5432/purl_dev pnpm prisma migrate deploy
pnpm exec playwright install chromium webkit   # once
```

## 2. For each change

1. Run the unit tests next to what you changed: `pnpm vitest run <path>.test.ts`. If none cover the new behavior, write one first and watch it fail for the reason you expect.
2. Run the e2e spec for the area: `pnpm test:e2e e2e/<area>.spec.ts --project=chromium`. Find it with `grep -l "<component or route>" e2e/*.spec.ts`. UI changes also run `--project=webkit`, since iOS Safari behaves differently.
3. Try one thing that should fail and confirm it does: the signed-out request that should be redirected, the oversized input that should be a 400, the other user's id that should be skipped. A check that can't fail isn't checking.
4. Run `bash scripts/check.sh` (lint, typecheck and every unit test, about 15 seconds). It's the same command the Stop hook runs before your session can end and CI runs as the `check` job.
5. For UI, open the page in the browser preview and look at it, at phone width too.

## 3. Report

Paste the commands and the tail of each output (pass counts, or the failure). If something failed, fix the code, not the test, and run it again. Say plainly which checks you couldn't run and why.

## Notes

- `pnpm dev` doesn't run `prisma generate`; `Cannot find module '@/generated/prisma'` means you skipped it.
- A forged-cookie e2e test logs an `UnauthorizedError` stack from the dev server. That's the test working, not a failure.
- The full `pnpm test` (about 2,300 tests) runs in under 10 seconds, and `scripts/check.sh` includes it; run that before every commit. The e2e suite is slower: run the specs you touched, and all of it before a PR.

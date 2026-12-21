# CI, releases and the dev environment

> Moved verbatim from CLAUDE.md on 2026-12-20 so it loads only when a task needs it. The code is the source of truth: when this disagrees with it, trust the code and fix this file.

## CI

PRs target `develop` (default) then `main` for releases. Two jobs run in parallel: `check` (`scripts/check.sh`: Prisma client, hook tests, version bumps, lint, typecheck, unit tests) and `build`. The branch rules on `develop` require both by name, so don't rename them or put an `if:` on them (`docs/ai-workflow.md`). Releases are manual (`workflow_dispatch`) and merge `develop` into `main`.

The release workflow runs `prisma migrate deploy` against production (secret `PRODUCTION_DATABASE_URL`, the Supabase **session pooler** URL on port 5432) after the build and before it publishes the `release/build-validation` status that gates the Vercel deploy. A failed migration fails the gate, so the new code never ships against an old schema. Keep migrations backward-compatible (additive), since the previous deploy keeps serving until the new one is live. Pending migrations that drop or delete data (`DROP`, `DELETE FROM`, `TRUNCATE`, column type changes) block the release unless it's started with `allow_destructive_migrations` (back up production first).

**Dev (dev.purl.live, the Vercel Preview of `develop`) has its own database:** the `purl-dev` Supabase project, through Preview-scoped `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` and `BETTER_AUTH_SECRET` (never production's; production's Supabase variables come from Supabase's Vercel integration, Production only). The build runs `scripts/migrate-preview-db.mjs` before `next build`: on a `develop` Preview build only, it runs `prisma migrate deploy` against that database and enables row-level security on every `public` table (no policies; Prisma connects as the owner), so a merged migration reaches dev with its code. Production is never migrated by the build. PR previews share dev's database without migrating it, so a PR that adds a migration works on its preview only after it merges.

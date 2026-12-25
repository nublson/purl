---
name: release
description: Prepare a Purl release from develop to main and production. Use when asked to release, ship, deploy to production, cut a version, or check whether develop is ready to go out. The agent prepares and reports; a person dispatches the workflow.
---

# Release

Production changes only through the **Release** workflow (`.github/workflows/release.yml`), started by hand (`workflow_dispatch`) from `develop`. You prepare the release and report; a person starts it, because it writes to the production database and nothing in it can be undone from here.

## What the workflow does

1. **Merges `develop` into `main`** and pushes `main`.
2. **Build Validation** on `main`: install, `pnpm build`, then `prisma migrate deploy` against production (`PRODUCTION_DATABASE_URL`, the Supabase session pooler on port 5432). Before that it reads `prisma migrate status`; if a pending migration contains `DROP`, `DELETE FROM`, `TRUNCATE` or a column type change, the job fails unless the run was started with `allow_destructive_migrations` (after a production backup).
3. **Publishes the `release/build-validation` status.** Vercel deploys `main` only when it's green, so a failed build or migration means nothing ships. The migration runs before the new code is live while the old code keeps serving, which is why migrations must be additive.
4. **Dispatches the Chrome extension publish** (`publish-extension.yml`; it skips itself when the manifest version isn't newer than the store's).
5. **Tags the MCP server** `v<version>` from `server.json` when that tag is new, and dispatches `publish-mcp.yml`.

Versions travel with the change: a branch that touches the MCP server or the extension bumps `server.json` or `extension/public/manifest.json` itself with `bash scripts/bump-versions.sh` (`type!:` → major, `feat:` → minor, else patch), and `scripts/check.sh` fails until it has. So `develop` is already bumped when you prepare a release; don't bump again unless you mean to override.

## Prepare

1. Commits waiting: `git fetch origin && git log --oneline origin/main..origin/develop`. None means there's nothing to release.
2. CI on `develop` is green: `gh run list --branch develop --limit 5`.
3. Pending migrations: `git diff --name-only origin/main origin/develop -- prisma/migrations`. Read each new `migration.sql` and flag anything destructive (the patterns above). Destructive means a backup and the `allow_destructive_migrations` box.
4. Versions that will ship: `server.json` and `extension/public/manifest.json` on `develop` against `main`.
5. New environment variables or secrets the changes need in Vercel Production (check `.env.example` changes): they have to be set before the deploy.

## Report, then stop

Give the person: the commits going out (one line each), the migrations and whether any is destructive, the version changes, any env vars to set first, and the way to start it: Actions → Release → Run workflow on `develop`, or `gh workflow run release.yml --ref develop`. Don't run that command yourself.

After they start it, you may watch it (`gh run watch`) and report the result. If Build Validation fails, nothing deployed: read the log, fix on a branch to `develop`, and prepare again.

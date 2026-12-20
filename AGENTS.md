# AGENTS.md

`CLAUDE.md` is the source of truth for this repository: commands, rules and their reasons, the Git flow, and where feature detail lives (`docs/agents/`). Read it first. This file keeps only what Cursor Cloud needs on top of it.

## Cursor Cloud specific instructions

### Environment variables

All required secrets are injected as environment variables. On first setup, create a `.env` from `.env.example` and populate it from the environment:

```bash
python3 -c "
import os
with open('.env.example') as f:
    lines = [l.strip() for l in f if l.strip() and not l.startswith('#')]
keys = [l.split('=')[0].strip() for l in lines]
with open('.env', 'w') as f:
    for k in keys:
        v = os.environ.get(k, '')
        if k == 'BETTER_AUTH_URL': v = 'http://localhost:' + '3000'
        f.write(f'{k}={v}\n')
"
```

Then run `pnpm install` and `pnpm prisma generate` before `pnpm dev`.

### Branch names

When Cursor's diff-tab actions use the configured `cursor/` prefix, name the branch `cursor/<short-description>`; otherwise follow the Git flow in `CLAUDE.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

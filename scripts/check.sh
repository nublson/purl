#!/usr/bin/env bash
# The one command for "done": lint, typecheck and unit tests.
#
# Exits 0 only when every step passes. CI runs this same script as the `check`
# job (.github/workflows/pr-checks.yml) and the Stop hook runs it before a
# Claude session may end (.claude/hooks/on-stop.sh), so "passes here" and
# "passes in CI" mean the same thing.
#
# Build and e2e stay out: they're too slow for every session. CI runs the
# build; run the e2e spec for your area yourself (see the verify skill).

set -u
cd "$(dirname "$0")/.." || exit 1

# Prisma only needs a syntactically valid URL to generate the client, and the
# unit tests never open a connection (src/vitest.setup.ts).
export DATABASE_URL="${DATABASE_URL:-postgresql://dummy:dummy@localhost:5432/dummy?schema=public}"

names=()
results=()
failed=0

step() {
  local name=$1
  shift
  echo
  echo "== $name: $*"
  if "$@"; then
    results+=("ok")
  else
    results+=("FAILED")
    failed=1
  fi
  names+=("$name")
}

prisma_client() {
  pnpm exec prisma generate && pnpm run fix:prisma-types
}

# The generated client is git-ignored. CI always starts without it; locally it
# only needs regenerating when it's missing or the schema changed since.
client=src/generated/prisma/client.ts
if [ -n "${CI:-}" ] || [ ! -f "$client" ] || [ prisma/schema.prisma -nt "$client" ]; then
  step prisma prisma_client
fi

if [ -f .claude/hooks/production-gate.test.sh ]; then
  step hooks bash .claude/hooks/production-gate.test.sh
fi

# A branch that changes the MCP server or the extension carries its own
# version bump (scripts/bump-versions.sh).
step versions bash scripts/bump-versions.sh --check
step lint pnpm lint
step typecheck pnpm typecheck
step test pnpm test

echo
echo "== summary"
for i in "${!names[@]}"; do
  printf '%-10s %s\n' "${names[$i]}" "${results[$i]}"
done

if [ "$failed" -ne 0 ]; then
  echo "scripts/check.sh: FAILED"
  exit 1
fi
echo "scripts/check.sh: all checks passed"

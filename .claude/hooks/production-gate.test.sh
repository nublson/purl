#!/usr/bin/env bash
# Tests for production-gate.sh. Run by scripts/check.sh, so a change that
# weakens the gate fails CI.

gate="$(dirname "$0")/production-gate.sh"
fails=0

json() {
  if command -v jq >/dev/null 2>&1; then
    jq -n --arg c "$1" '{tool_name: "Bash", tool_input: {command: $c}}'
  else
    node -e 'console.log(JSON.stringify({tool_name:"Bash",tool_input:{command:process.argv[1]}}))' "$1"
  fi
}

# expect <blocked|allowed> <DATABASE_URL in the environment, or ""> <command>
expect() {
  local want=$1 env_url=$2 cmd=$3 code
  if [ -n "$env_url" ]; then
    json "$cmd" | DATABASE_URL=$env_url bash "$gate" 2>/dev/null
  else
    json "$cmd" | env -u DATABASE_URL bash "$gate" 2>/dev/null
  fi
  code=$?
  if { [ "$want" = blocked ] && [ "$code" -eq 2 ]; } || { [ "$want" = allowed ] && [ "$code" -eq 0 ]; }; then
    return
  fi
  echo "FAIL: expected $want (exit $code): $cmd"
  fails=$((fails + 1))
}

remote='postgresql://user:pw@db.example.com:5432/app'
local_db='postgresql://purl:purl@127.0.0.1:5432/purl_dev'

expect blocked "" 'gh workflow run release.yml --ref develop'
expect blocked "" 'gh workflow run Release'
expect blocked "" 'gh api --method POST repos/nublson/purl/actions/workflows/release.yml/dispatches -f ref=develop'
expect blocked "" 'pnpm prisma migrate deploy'
expect blocked "" "DATABASE_URL=$remote pnpm exec prisma migrate deploy"
expect blocked "" 'DATABASE_URL="$PRODUCTION_DATABASE_URL" pnpm prisma migrate deploy'
expect blocked "$remote" 'pnpm prisma migrate deploy'
expect blocked "" 'postgresql://localhost@db.example.com/app; DATABASE_URL=postgresql://localhost.example.com/app npx prisma migrate deploy'
expect blocked "" 'vercel --prod'
expect blocked "" 'vercel deploy --prod'
expect blocked "" 'pnpm lint && npx vercel deploy --prebuilt --prod'

expect allowed "" "DATABASE_URL=$local_db pnpm prisma migrate deploy"
expect allowed "" 'DATABASE_URL="postgresql://purl:purl@localhost:5432/purl_dev" pnpm prisma migrate deploy'
expect allowed "$local_db" 'pnpm prisma migrate deploy'
expect allowed "" 'pnpm prisma generate'
expect allowed "" 'pnpm prisma migrate status'
expect allowed "" 'gh run list --branch develop --limit 5'
expect allowed "" 'gh workflow run publish-extension.yml --ref main'
expect allowed "" 'vercel env ls'
expect allowed "" 'vercel deploy'
expect allowed "" 'git log --oneline origin/main..origin/develop'

if [ "$fails" -ne 0 ]; then
  echo "production-gate: $fails test(s) failed"
  exit 1
fi
echo "production-gate: all tests passed"

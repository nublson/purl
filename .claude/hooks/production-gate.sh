#!/usr/bin/env bash
# PreToolUse hook on Bash: the agent prepares a release, a person ships it.
# Blocks the commands that change production and says how to get them run.
#
#   exit 0  the command may run
#   exit 2  blocked; stderr goes to Claude as the reason
#
# It matches the command's text, so it stops accidents, not a determined
# workaround: CI and the branch rules are what hold if someone tries.
# Tested by production-gate.test.sh (part of scripts/check.sh).

input=$(cat)
if command -v jq >/dev/null 2>&1; then
  cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
else
  cmd=$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input.command||"")}catch{process.exit(1)}})')
fi || {
  echo "production-gate: couldn't read the command from the hook input, so it was blocked." >&2
  exit 2
}

block() {
  {
    echo "Blocked by .claude/hooks/production-gate.sh: $1"
    echo "Why: $2"
    echo "What to do: finish preparing, then ask Nubelson to run it. The release skill (.claude/skills/release/SKILL.md) lists what to report first."
    echo "If the command only mentions this in text (a commit message, a grep), reword it or move the text into a file."
  } >&2
  exit 2
}

s='[[:space:]]'

# 1. Starting the Release workflow: it merges develop into main and migrates
#    the production database.
if [[ $cmd =~ gh$s+workflow$s+run$s.*[Rr]elease ]] ||
  [[ $cmd =~ gh$s+api$s.*workflows/release[^[:space:]]*/dispatches ]]; then
  block "starting the Release workflow." \
    "it pushes main and runs prisma migrate deploy against production; neither can be undone from here."
fi

# 2. prisma migrate deploy against anything but a local database. The URL is
#    whatever the command sets inline, else the environment. Unknown counts as
#    not local.
if [[ $cmd =~ prisma$s+migrate$s+deploy ]]; then
  local_url='^[a-z]+://([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?([/?]|$)'
  urls=$(printf '%s\n' "$cmd" | grep -oE "DATABASE_URL=[\"']?[^[:space:]\"';&|]+" | sed -E "s/^DATABASE_URL=[\"']?//")
  [ -n "$urls" ] || urls=${DATABASE_URL:-}
  [ -n "$urls" ] || block "prisma migrate deploy with no DATABASE_URL in the command or the environment." \
    "Prisma would read it from a .env file this gate can't vouch for. For a local database, set it inline: DATABASE_URL=postgresql://purl:purl@127.0.0.1:5432/purl_dev pnpm prisma migrate deploy"
  while IFS= read -r url; do
    [[ $url =~ $local_url ]] ||
      block "prisma migrate deploy against a database that isn't on localhost." \
        "hosted databases (purl-dev and production) are migrated by the develop build and the Release workflow, never by hand from a session."
  done <<<"$urls"
fi

# 3. Deploying to production with the Vercel CLI.
if [[ $cmd =~ (^|[^[:alnum:]_./-])vercel($s[^\;\&\|]*)?$s--prod(uction)?($s|=|$) ]]; then
  block "a production deploy with the Vercel CLI." \
    "production deploys only from main, after the Release workflow's build-validation status is green."
fi

exit 0

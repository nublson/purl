#!/usr/bin/env bash
# Stop hook: a session that changed code may only end once scripts/check.sh
# passes. Runs locally and in single-repo cloud sessions.
#
# Exit codes (Claude Code's contract for Stop hooks):
#   0  Claude may stop.
#   2  Claude may not stop; it reads stderr and keeps working.
#   anything else means "the hook itself broke", and Claude stops anyway,
#   so every failure path below ends in 0 or 2 on purpose.
#
# Debug: /hooks shows whether it's registered, `claude --debug` shows each run,
# and you can run it by hand:
#   echo '{"session_id":"manual"}' | CLAUDE_PROJECT_DIR=$PWD bash .claude/hooks/on-stop.sh; echo $?

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 2
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

input=$(cat)
session=$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p' | head -n 1)
session=${session:-unknown}

state=$(git rev-parse --absolute-git-dir)
passed="$state/claude-check.passed"
tries="$state/claude-check.tries.$session"
log="$state/claude-check.log"

# 1. Nothing here to check: a clean tree whose commits are all on develop
#    already. A question or a read-only session costs nothing.
if [ -z "$(git status --porcelain)" ] &&
  git merge-base --is-ancestor HEAD origin/develop 2>/dev/null; then
  exit 0
fi

# 2. Changes exist, committed or not. Skip only when this exact state (HEAD,
#    tracked changes and untracked files) is the one that last passed, so a
#    follow-up question on a checked branch doesn't run the suite again. Any
#    edit or commit changes the fingerprint and the checks run.
fingerprint() {
  {
    git rev-parse HEAD
    git diff HEAD --binary
    git ls-files --others --exclude-standard -z | xargs -0 git hash-object 2>/dev/null
    git ls-files --others --exclude-standard
  } | git hash-object --stdin
}
now=$(fingerprint)
if [ -f "$passed" ] && [ "$(cat "$passed")" = "$now" ]; then
  exit 0
fi

# 3. Run the checks.
if bash scripts/check.sh >"$log" 2>&1 </dev/null; then
  # check.sh may rewrite the git-ignored Prisma client, never tracked files,
  # so the fingerprint taken before the run still describes this state.
  printf '%s\n' "$now" >"$passed"
  rm -f "$tries"
  exit 0
fi

# 4. Still failing after three tries: let Claude stop and tell the person,
#    rather than loop on something it can't fix (a missing dependency, a
#    broken environment).
echo try >>"$tries"
if [ "$(wc -l <"$tries")" -gt 3 ]; then
  rm -f "$tries"
  echo '{"systemMessage": "scripts/check.sh is still failing after three tries. This session ended with failing checks; see the last output above."}'
  exit 0
fi

# 5. Show Claude what failed and send it back.
{
  echo "scripts/check.sh failed (try $(wc -l <"$tries" | tr -d ' ') of 3). Its output ends:"
  tail -n 80 "$log" | tail -c 8000
  echo
  echo "Fix the code, not the check. If a check is wrong or you can't reach something, don't work around it: say what's blocking you."
} >&2
# Keep this last echo: with an empty stdout and a stderr that says "no such
# file" (which a test can print), Claude Code assumes the script is missing.
echo "Checks failed"
exit 2

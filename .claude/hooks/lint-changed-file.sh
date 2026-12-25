#!/usr/bin/env bash
# PostToolUse hook on Edit and Write: lint the one file that just changed, so
# lint errors are fixed while the edit is fresh instead of piling up for the
# Stop hook. It reports and doesn't block: the edit has already happened, and
# exit 2 here only hands the findings to Claude.

input=$(cat)
if command -v jq >/dev/null 2>&1; then
  file=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')
else
  file=$(printf '%s' "$input" | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
fi

root=${CLAUDE_PROJECT_DIR:-$PWD}
case "$file" in
  "$root"/src/generated/* | "$root"/node_modules/* | "$root"/.claude/*) exit 0 ;;
  "$root"/*.ts | "$root"/*.tsx | "$root"/*.js | "$root"/*.jsx | "$root"/*.mjs) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0

cd "$root" || exit 0
if out=$(pnpm exec eslint --no-warn-ignored "$file" 2>&1); then
  exit 0
fi
{
  echo "ESLint found problems in ${file#"$root"/} (the edit was kept; fix them before you finish):"
  printf '%s\n' "$out" | tail -n 40
} >&2
exit 2

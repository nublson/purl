#!/usr/bin/env bash
# Bumps a component's version inside the branch that changes it, so a release
# has something new to ship:
#   - MCP server: server.json's `version` (release.yml tags it, publish-mcp.yml
#     publishes it)
#   - Chrome extension: extension/public/manifest.json's `version`
#     (publish-extension.yml submits it to the Chrome Web Store; it is also the
#     Safari app's version). Changes to the Xcode wrapper alone
#     (extension/safari/) don't bump it: bump by hand to ship one.
#
# You rarely run this yourself: the pre-push hook (.githooks/pre-push, turned
# on by `pnpm install`) runs it on every push and commits the bump as
# "chore: bump versions".
#
#   bash scripts/bump-versions.sh           bump what needs it (edits the files; the hook commits)
#   bash scripts/bump-versions.sh --check   exit 1 if a bump is missing (scripts/check.sh runs this)
#
# "Needs it" means the branch changes the component since it left develop and
# the version is still develop's. A version already changed on the branch (a
# manual bump) is left alone. The size comes from the conventional-commit
# subjects of the branch's commits that touch the component (merge commits
# skipped): any `type!:` is major, any `feat:` is minor, else patch. The hook
# runs at push time, when those commits exist.
#
# This used to be a workflow that pushed the bump to develop after each merge.
# develop now only takes pull requests with green checks, so the bump travels
# in the PR instead.

set -u
cd "$(dirname "$0")/.." || exit 1

mode=bump
[ "${1:-}" = "--check" ] && mode=check

if ! git rev-parse --verify --quiet origin/develop >/dev/null; then
  echo "bump-versions: no origin/develop to compare with (run git fetch origin develop)."
  # CI must never pass this by accident; a local clone without the ref may.
  [ -n "${CI:-}" ] && exit 1
  exit 0
fi
base=$(git merge-base HEAD origin/develop) || {
  echo "bump-versions: this branch shares no history with origin/develop; skipped."
  exit 0
}

version_of() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).version||"")}catch{console.log("")}})'
}

missing=0
bumped=()

# component <label> <json file> <pathspec...>
component() {
  local label=$1 file=$2
  shift 2

  if [ -z "$(git diff --name-only "$base" -- "$@" | head -n 1)" ]; then
    return
  fi

  local old new
  old=$(git show "$base:$file" 2>/dev/null | version_of)
  new=$(version_of <"$file")
  if [ -n "$old" ] && [ "$old" != "$new" ]; then
    echo "$label: already bumped on this branch ($old -> $new)."
    return
  fi

  if [ "$mode" = check ]; then
    echo "$label: changed on this branch, but $file is still at $new."
    missing=1
    return
  fi

  local subjects level
  subjects=$(git log --no-merges --format=%s "$base..HEAD" -- "$@")
  if printf '%s\n' "$subjects" | grep -qE '^[a-z]+(\([^)]*\))?!:'; then
    level=major
  elif printf '%s\n' "$subjects" | grep -qE '^feat(\([^)]*\))?:'; then
    level=minor
  else
    level=patch
  fi

  local major minor patch
  IFS=. read -r major minor patch <<<"$new"
  case $level in
    major) major=$((major + 1)) minor=0 patch=0 ;;
    minor) minor=$((minor + 1)) patch=0 ;;
    patch) patch=$((patch + 1)) ;;
  esac
  local version="$major.$minor.$patch"

  # Rewrite only the first "version" line (the top-level one in both files),
  # keeping the rest of the file's formatting as written.
  awk -v v="$version" '!done && /"version": *"[^"]*"/ {
    sub(/"version": *"[^"]*"/, "\"version\": \"" v "\""); done = 1
  } { print }' "$file" >"$file.tmp" && mv "$file.tmp" "$file"
  if [ "$(version_of <"$file")" != "$version" ]; then
    echo "$label: could not set $file's version to $version."
    exit 1
  fi
  echo "$label: $new -> $version ($level)"
  bumped+=("$label to v$version")
}

component "MCP server" server.json \
  'src/lib/mcp.ts' \
  ':(literal)src/app/api/[transport]'
component "extension" extension/public/manifest.json \
  'extension/' \
  ':(exclude)extension/**/*.test.ts' \
  ':(exclude)extension/scripts/' \
  ':(exclude)extension/safari/' \
  ':(exclude)extension/.env.example'

if [ "$mode" = check ]; then
  if [ "$missing" -ne 0 ]; then
    echo "Push the branch (the pre-push hook commits the bump; push again after it), or run: bash scripts/bump-versions.sh and commit the result."
    exit 1
  fi
  echo "bump-versions: nothing missing."
  exit 0
fi

if [ ${#bumped[@]} -gt 0 ]; then
  echo "Commit server.json and extension/public/manifest.json as: chore: bump versions"
else
  echo "bump-versions: nothing to bump."
fi

#!/usr/bin/env bash
# Fail if a migration file that already exists on main was edited or deleted.
# New numbered files are allowed. Existing files are not.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
if ! git rev-parse --verify origin/main >/dev/null 2>&1; then
  git fetch origin main
fi
base=origin/main
changed=0
while IFS= read -r f; do
  [ -n "$f" ] || continue
  if ! git cat-file -e "HEAD:$f" 2>/dev/null; then
    echo "migration removed: $f"
    changed=1
    continue
  fi
  if ! git diff --quiet "$base" HEAD -- "$f"; then
    echo "migration modified in place: $f"
    changed=1
  fi
done < <(git ls-tree -r --name-only "$base" -- apps/api/migrations)
if [ "$changed" -ne 0 ]; then
  echo "Schema changes belong in a new numbered migration. Do not edit a migration that is already on main."
  exit 1
fi
echo "migration files on main are unchanged"

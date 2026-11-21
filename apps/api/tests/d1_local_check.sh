#!/usr/bin/env bash
# Applies migrations + seed to a throwaway local D1 (miniflare) using wrangler. Usage: bash tests/d1_local_check.sh
set -euo pipefail
DIR=$(mktemp -d); HERE=$(cd "$(dirname "$0")/.." && pwd); REPO=$(cd "$HERE/../.." && pwd)
if [[ -x "$HERE/node_modules/.bin/wrangler" ]]; then
  WRANGLER=("$HERE/node_modules/.bin/wrangler")
elif [[ -x "$REPO/node_modules/.bin/wrangler" ]]; then
  WRANGLER=("$REPO/node_modules/.bin/wrangler")
else
  WRANGLER=(npx -y wrangler@4)
fi
cat > "$DIR/wrangler.toml" <<TOML
name = "d1check"
main = "index.js"
compatibility_date = "2026-11-01"
[[d1_databases]]
binding = "DB"
database_name = "notary"
database_id = "00000000-0000-0000-0000-000000000000"
migrations_dir = "$HERE/migrations"
TOML
echo 'export default {fetch(){return new Response("ok")}}' > "$DIR/index.js"
cd "$DIR"
CI=1 "${WRANGLER[@]}" d1 migrations apply notary --local
CI=1 "${WRANGLER[@]}" d1 execute notary --local --file="$HERE/seeds/0001_defaults_from_spec_v1_2.sql"
CI=1 "${WRANGLER[@]}" d1 execute notary --local --command="SELECT (SELECT count(*) FROM sqlite_master WHERE type='table') t, (SELECT count(*) FROM sqlite_master WHERE type='trigger') tr"

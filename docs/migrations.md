# Migrations

D1 migrations live in `apps/api/migrations/` and run in filename order.

A migration file that has reached `main` is immutable. Do not change its bytes and do not delete it. Add the next number instead (`0008_….sql`, then `0009_….sql`). CI runs `scripts/check-migrations-immutable.sh`, which diffs `apps/api/migrations/` against `origin/main`.

The Backend Lead reviews every migration. See `CONTRIBUTING.md`.

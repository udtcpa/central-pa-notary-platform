# Contributing

Work on a feature branch and open a pull request into `main`. Do not push directly to `main`.

## Migrations

Never edit a migration file that is already on `main`. Every schema change is a new numbered file under `apps/api/migrations/`. CI compares that directory with `origin/main` and fails if an existing file was modified or deleted.

Seeds in `apps/api/seeds/` are not migrations. Schema changes still go through the Backend Lead (`@udtcpa`).

## Checks

```bash
pnpm install
pnpm lint
pnpm typecheck
python3 apps/api/tests/smoke_test.py
node --experimental-strip-types apps/api/tests/qr-redirect.test.ts
node --experimental-strip-types apps/api/tests/admin-auth.test.ts
bash scripts/check-migrations-immutable.sh
```

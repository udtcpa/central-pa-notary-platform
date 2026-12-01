# Central PA Notary LLC

Scheduling, dispatch, and client management. This repository is the monorepo skeleton: schema, API contract, and workspace tooling. Feature work branches from `main` after this lands.

## Layout

```
apps/api/        Cloudflare Workers API (Hono + D1). Owns migrations, seeds, OpenAPI, and smoke tests.
apps/web/        Booking site, customer portal, and admin UI. Two builds: dist/booking and dist/admin.
apps/android/    Android companion (placeholder).
packages/api-client/     Generated OpenAPI client, fixtures, and MSW handlers.
packages/ui/             Shared interface primitives.
packages/domain-ui/      Quotes, disclosures, signatures, and payment-method display.
packages/copy/           Customer wording and the confirmation lint.
packages/quote-engine/   Quote-engine contract only. The quote engineer implements it.
packages/print/          US Letter pdf-lib layouts for quotes, invoices, receipts, and QR signs.
docs/spec-v1.2.md
docs/quote-engine/RULES_SPEC.md
docs/backend/    SCHEMA.md, API_CONTRACT.md, OPEN_QUESTIONS.md
```

`apps/api/src/integrations/maps` and `apps/api/src/integrations/email` are stubs for the integrations lead.

## Branch and pull requests

Work happens on a feature branch. Open a pull request into `main`. Do not push directly to `main`.

Schema changes go through the Backend Lead (`@udtcpa`). `.github/CODEOWNERS` assigns `apps/api/migrations/` and `apps/api/seeds/` to them. Edit a migration or seed only with that review.

## Run locally

Requirements: Node 22, pnpm 10, Python 3 with PyYAML.

```bash
pnpm install
pnpm lint
pnpm typecheck
python3 apps/api/tests/smoke_test.py
bash apps/api/tests/d1_local_check.sh
pnpm openapi:lint
pnpm --filter @central-pa-notary/api dev
```

`pnpm dev` (via the api package) starts the Worker. `GET /api/health` checks the D1 binding. `wrangler.toml` uses placeholder database ids and sets `EMAIL_ENABLED` to `"false"`. There is no account id and no secret in the repo. `MAPS_SERVER_KEY` is a Worker secret, set outside git.

Apply the schema to the local D1 used by `wrangler dev` from `apps/api`:

```bash
pnpm --filter @central-pa-notary/api exec wrangler d1 migrations apply cpn-db --local
pnpm --filter @central-pa-notary/api exec wrangler d1 execute cpn-db --local --file=seeds/0001_defaults_from_spec_v1_2.sql
```

Regenerate the OpenAPI document after changing `apps/api/tools/gen_openapi.py`:

```bash
pnpm openapi:generate
```

## Rules already enforced in the database

- An appointment is never auto-confirmed. Only an authenticated owner or admin can confirm.
- Accepted quote versions are immutable. Route miles stored on that version freeze with it.
- Financial records are voided, not deleted.
- There is no notarial journal table.
- Email feature flags default off, and `EMAIL_ENABLED` defaults off. Resend is chosen; account setup and domain verification are still pending.
- Prices in the seed are the only prices. Do not add rates in code.

## Maps

There is no shared route cache. Google Maps Platform terms do not allow caching route distance or duration across requests. The computed result (miles, duration, computed_at, maps request id) is stored on the request and on the quote version it was computed for. `place_cache` may keep `place_id` indefinitely. Lat/lng expire within 30 days of fetch. That table has no distance or duration columns.

Seeded daily caps: routes 100, places autocomplete 300, places details 300. The Worker stops at about 80 routes a day. When a cap is reached, travel becomes pending review and is priced manually.

`getRoundTripMiles(originLocationId, destination)` is typed in `apps/api/src/integrations/maps/index.ts` and not implemented. It returns `{status:'ok', miles_x100}` or `{status:'pending_review', reason}`.

Public and portal responses never include dispatch-origin rows (`is_private = 1`), including the home-base origin at 2223 2nd Ave and the names `Origin: Home Base` and `Origin: Ultimate Detailing`. That street is also the public registered business address, so the public address row stays. Customers see the travel line item only.

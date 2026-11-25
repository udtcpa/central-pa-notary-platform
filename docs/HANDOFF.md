# Handoff

**Date:** Wednesday, November 25, 2026

**Owner:** Max, Central PA Notary LLC, Altoona, PA. GitHub `udtcpa`. Timezone `America/New_York`.

This file is the takeover source of truth for coordination. It records decisions and open work. It does not change product code.

## Source of truth

- **Spec v1.2:** [`docs/spec-v1.2.md`](spec-v1.2.md).
- **Backend docs:** [`docs/backend/`](backend/).
- **Quote rules:** [`docs/quote-engine/RULES_SPEC.md`](quote-engine/RULES_SPEC.md).
- **Migrations policy:** [`docs/migrations.md`](migrations.md). A migration that has reached `main` is immutable. Do not edit or delete its bytes. Add the next numbered file instead. `0001` through `0007` already exist under `apps/api/migrations/`. CI enforces this with `scripts/check-migrations-immutable.sh`.

**`main` at `9f194cc`** (`9f194cc4e987090c340192511ed8a6cd4d44276f`):

- Pull requests [#1](https://github.com/udtcpa/central-pa-notary-platform/pull/1) (scaffold) and [#2](https://github.com/udtcpa/central-pa-notary-platform/pull/2) (API contract gap fixes) merged on November 24, 2026, at about 8:20 PM ET (`2026-11-25T01:20:30Z` and `2026-11-25T01:20:31Z`).
- The PRs were stacked (#2 was based on #1's branch), so Max merged them in the GitHub UI. Both resolve to merge commit `9f194cc` on `main`.
- 224 smoke tests pass on that `main`.

## Stack and decisions

- **Web:** React in `apps/web`.
- **API:** Cloudflare Workers app `cpn-api` in `apps/api`, with D1 database `cpn-db`. Both are **new**. Never touch Max's other existing Workers or D1 databases. Max approved creating and deploying `cpn-api` and `cpn-db` on November 24 at 8:20 PM.
- **Admin auth:** Cloudflare Access with email one-time codes.
- **Bot protection:** Turnstile.
- **Email:** Resend. Ownership by Central PA Notary LLC is still to be confirmed by Max.
- **Android:** Kotlin in `apps/android`.

**Decision (Max, November 21):** Android dispatch alarm uses a Cloudflare Durable Object WebSocket (`AlarmHub`), not Firebase or FCM. No Firebase anywhere.

- **Server:** hibernation API, per-device hashed revocable tokens, no PII in events, ACK plus resend on reconnect, 30-second heartbeat, 90-second offline mark.
- **Android:** foreground service type `remoteMessaging` or `specialUse` (`dataSync` has a 6-hour daily cap on Android 15+). A battery-optimization exemption is required before enrollment. Include OnePlus auto-launch guidance. Max's devices are a Pixel 11 Pro XL and a OnePlus Nord N200 5G.

**Maps:** Google Maps is the current choice, but Google Cloud billing setup is failing (prepaid cards rejected; a bank account needs history). Max is considering Mapbox (Directions 100k free per month; temporary geocoding 100k free; permanent geocoding about $5 per 1k; Search Box 2,500 free sessions). Undecided. Keep maps code behind a maps provider interface.

## Work in flight

Cloud agents are already running. Adopt and watch them. Do not relaunch.

- Frontend 01 foundation: https://cursor.com/agents/bc-92193d11-2f0f-55c0-b66f-41a58cc3e7c6
- Frontend 02 booking portal: https://cursor.com/agents/bc-772e6818-932c-527c-b9a1-c3be9d0c5d77
- Frontend 03 admin: https://cursor.com/agents/bc-5fb91476-2d0a-5f98-b6a5-752b5f6b9bc3
- Android WebSocket alarm build in `apps/android`: https://cursor.com/agents/bc-89fff3cb-04f5-508e-8025-4f3d373f5e4b
- **Backend:** deploy `cpn-api` / `cpn-db` and the AlarmHub Durable Object pull request, plus QA fixes from the PR #2 review, were in progress with the backend assistant. Check open PRs and branches and finish that work if it is not done.
- **Quote engine** (`packages/quote-engine`) per [`docs/quote-engine/RULES_SPEC.md`](quote-engine/RULES_SPEC.md): a build was being launched. Check for an existing agent or pull request before starting one.

Snapshot while this note was written (November 25, 2026): no open pull requests. Remote branches besides `main` were the already-merged heads `cursor/initial-monorepo-9e1a` (PR #1) and `cursor/api-contract-gaps-9e1a` (PR #2). AlarmHub deploy and quote-engine work had not landed on a branch yet. Check again before starting either, because those agents may still push.

## QA

PR #2 QA passed. Review each new pull request against spec v1.2 section 23 (Acceptance Testing) and section 25 (Development Deliverables) before Max merges.

## Open owner items

These need Max:

- Admin email addresses for Cloudflare Access.
- Google Cloud billing is still failing, and the Mapbox switch is undecided.
- Payee handles for payments.
- Meetup pricing tier jump at 9.9 miles (confirm that the jump is intended).
- Counsel review items. Max is not an attorney. Flag legal and notary-compliance wording for counsel.
- Confirm the Resend account is owned by Central PA Notary LLC.
- Remove Firebase section (B) from the M0 setup checklist if any copy of that checklist is added to the repo. Do not add Firebase checklist content.

## Coordination

Max wants fast progress, minimal back-and-forth, and low token usage. Report only PR-ready work, deploy URLs, or real blockers. Batch owner questions. Never touch Max's other existing Workers or D1 databases.

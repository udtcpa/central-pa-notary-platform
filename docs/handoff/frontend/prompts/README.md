# Frontend cloud-agent prompts: Central PA Notary (`apps/web`)

Prepared Nov 21, 2026 by the Frontend Lead. Repo: https://github.com/udtcpa/central-pa-notary-platform. Each prompt is self-contained: paste one file as the whole task for one Cursor cloud coding agent. **Launch gates (no John gate):** `01` launches as soon as the Backend Lead's scaffold PR is merged into `main`; `02` and `03` launch once PR 1 **and** the "API contract: frontend gap fixes" PR are merged (G-19 `payee_handle` ideally included; the prompts degrade gracefully if not).

| Order | File | Branch | Depends on | Can run in parallel with |
|---|---|---|---|---|
| 1 | `01-foundation.md`: `apps/web` shell, host routing, `packages/ui`, `domain-ui`, `copy` (verbatim disclosures + wording lint), `api-client` (generated from `openapi.yaml`, MSW fixtures), `print` (US Letter pdf-lib layouts) | `feat/web-foundation` | scaffold PR merged (includes the payment-method seed and the attorney flag) | nothing (it is short; merge it first) |
| 2 | `02-booking-portal.md`: booking flow on `book.` + portal `/r/:requestId` | `feat/web-booking-portal` | PR 1 **and** the "API contract: frontend gap fixes" PR merged | PR 3 |
| 3 | `03-admin.md`: admin on `app.`, request detail `/requests/:request_id` (may split 3a/3b) | `feat/web-admin` | PR 1 **and** the "API contract: frontend gap fixes" PR merged | PR 2 |

**Why shared packages go first (not folded into the booking prompt):** booking, the portal and admin all consume the same api-client, QuoteLineItems/QuoteDiff, DisclaimerBlock, SignaturePad, copy lint and print layouts. If they were folded into PR 2, PR 3 would either wait for all of booking or duplicate the packages, which means merge conflicts and diverging disclaimer text. A small foundation PR unblocks two parallel agents.

**Routing/hosting:** `apps/web` produces two separate entries/builds. The `cpn-api` Worker serves the booking build on `book.` and the admin build only on `app.` (behind Cloudflare Access) via Static Assets. The Backend Lead owns that routing, and the prompts forbid touching it. `/requests/{request_id}` stays the admin request URL used by the Android deep link.

Contract mismatches and their resolutions are in `../contract-gaps.md` (all resolved Nov 21). Each prompt has a "Contract status" section.

**Payment methods at launch:** names only. Payee handles and instructions are pending from the owner and are admin-editable per method in Business Settings > Payment methods. Customers see a handle only when it is set, with no placeholders (needs G-19 `payee_handle`).
**Acknowledgment email:** stays off until POST Malone verifies the mail domain (DKIM/DMARC). The UI says "emailed" only on `queued`.

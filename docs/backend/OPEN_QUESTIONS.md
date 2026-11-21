# Open Questions — backend schema & API (draft v0.1)

Owner = who should decide. ★ = blocks launch or a migration change.

## Owner / counsel
| ID | Question | Current default in schema/API | Owner |
|---|---|---|---|
| Q-LEGAL-1 ★ | Counsel validation of the §6 statutory schedule and every additional charge (travel, UD coordination, printing, scanning, waiting, RON e-fee) before production (spec footer, §21). | Statutory schedule seeded **unlocked**, pricing v1 and agreement seeded **draft**; activation requires owner action and `acknowledge_legal_review`. | Owner + counsel |
| Q-LEGAL-2 ★ | **RESOLVED 2026-11-21:** owner confirmed the notary is not a PA-licensed attorney. The non-attorney disclaimer must show. | `notary_is_pa_attorney = 0`; disclaimer text seeded verbatim from §21 and shown. | Owner |
| Q-LEGAL-3 | Exact PennDOT disclosure wording (spec gives the rule, not text). | `penndot_disclosure_text = NULL`. | Owner + counsel |
| Q-LEGAL-4 | Final fee-agreement text (spec says “Proposed Agreement Language”). | §14 text seeded as draft `fee-agreement-v1.2-proposed`. | Owner + counsel |
| Q-PRICE-1 | Scanning $10 and waiting 10 min + $1/min are “Proposed” (§7.2, §7.4). RON e-fee default: spec states only the $20 maximum. | Seeded as configured values with `field_hints.is_proposed=true` (RON default = $20 max per §5.4 example; RULES_SPEC D-12/D-17). | Owner |
| Q-PRICE-2 | Statutory fee charged = maximum by default? Spec gives maxima only. | Engine charges the cap; reductions via override ≤ cap or E line (RULES_SPEC §11). | Owner + counsel |
| Q-LOC-1 ★ | **RESOLVED 2026-11-21:** owner set home base = 2223 2nd Ave, Altoona, PA 16602 (same street as the public registered address, different row). | Seeded as the private default dispatch origin (`is_private=1`, name `Origin: Home Base`). Never serialized to public/portal. | Owner |
| Q-FIN-1 | **RESOLVED 2026-11-21:** display-only methods, recorded manually, no processor integration, no card data. Invoice number format is still open (Q-FIN-2). | Seeded in order: Card via Stripe (`stripe_card`), Tap to Pay (`tap_to_pay`), Cash (`cash`), Zelle (`zelle`), Venmo (`venmo`), X Money (`x_money`), Cash App (`cash_app`), PayPal (`paypal`), Check (`check`). Each row is `{code, label, enabled, instructions: null, sort_order}`. Same CHECK enum on `payments.method_code` and `refunds.method_code`. No `other` code. | Owner |
| Q-FIN-2 | Invoice/receipt number format and starting number (continue an existing series?). | Integers from 1; prefixes in business settings (NULL); `number_sequences.start_value` editable until first issue. | Owner |
| Q-FIN-3 | Allow overpayment (balance < 0) or block at the API? Spec silent. | DB allows; API should warn/confirm. View reports `overpaid`. | Owner |
| Q-FIN-4 | “Adjustments” (§15.2) on an issued invoice: corrected invoice only, or also credit-memo records? | Correction = void + new invoice with `corrects_invoice_id`. No credit-memo table. | Owner |
| Q-FIN-5 | Travel/coordination fees when an appointment is incomplete or no-show (RULES_SPEC D-10). | Never auto-billed; admin decides per invoice line. | Owner + counsel |
| Q-EMAIL-1 | **Resend chosen; pending account setup and domain verification.** | All email flags remain **off** (and Worker `EMAIL_ENABLED` defaults off). Notifications are recorded with `suppressed_reason='feature_flag_off'` until both are turned on. | Owner |
| Q-DATA-1 | Data-retention periods (§18) for requests, messages, IP/UA on acceptances, audit log, alarm reports. | Nothing auto-purged except idempotency keys, rate buckets, expired sessions. | Owner + counsel |
| Q-IP-1 | Storing IP address + user agent on acceptances — confirm acceptable under data minimization. | Stored raw on `quote_acceptances` (evidence of e-acceptance); rate-limit keys are hashed. | Owner + counsel |

## Coordinator / team decisions
| ID | Question | Current default | Owner |
|---|---|---|---|
| Q-AUTH-1 | Admin roles: spec requires role-based permissions but names none. | `owner` (all), `admin` (operations + money, no pricing/users/settings writes), `readonly` (GET). | John |
| Q-PORTAL-1 | Portal link and session lifetimes; how a customer gets a new link when expired. | Link 30 days, session 12 h (proposal); admin re-issues via `/portal-link` or `/resend-acknowledgment`. | John + Frontend |
| Q-SEC-2 | Turnstile on portal accept (Frontend lists it) and on quote preview? | Required on public submit only; portal accept relies on session + rate limit. Easy to add. | John |
| Q-SCOPE-1 | Messaging is Phase 3 in Frontend’s map but §16 lists it and the merged scope includes “messages”. | Endpoints + tables exist; UI may defer. | John |
| Q-SCOPE-2 | Customer response to admin proposals in the portal (Frontend Q7). | `POST /api/portal/.../proposals/{id}/respond` exists; admin still confirms. | John |
| Q-SCOPE-3 | Reports/analytics endpoints (Phase 3). | Not in contract; views exist for balances. | John |
| Q-MAT-1 | Materiality rule: steering = increase OR any added/changed service/act/quantity/location/date/service type is material; decrease-only needs no re-acceptance. Counsel to confirm the decrease-only path (RULES_SPEC D-5 originally proposed “always require”). | Implemented as steered: `is_material` server-computed; decrease-only accepted on prior acceptance, customer notified. | John + counsel |
| Q-REV-1 | Revisions re-price with the superseded version’s settings unless admin picks current (D-4). | `pricing_basis` on `AdminQuoteEdit`, default `snapshot`. | John |
| Q-DB-2 | Trigger-written `appointment_status_history.id` is 26-char hex, not ULID. Acceptable, or have the Worker insert history rows itself? | Hex via trigger (guarantees history even if the Worker forgets). | Backend |
| Q-ALARM-1 | Numeric alarm defaults (repeat interval, max re-alerts, duration, snooze) — spec silent. | NULL = Android app default; Android team to propose. | Android + John |
| Q-ALARM-2 | Do ASAP-only devices still get a (silent) record for non-ASAP requests? | Yes: an `alarm_events` row with `suppressed_mode` so history is complete. | Android + John |
| Q-MAPS-1 | **RESOLVED 2026-11-21:** Google Maps Platform terms do not allow caching route distance or duration across requests. | No `route_cache`. The computed result (`miles_x100`, duration, `computed_at`, maps request id) is stored on the request and on the quote version it was computed for, so retries reuse it and an accepted quote keeps its miles. `place_cache` stores `place_id` (may be kept indefinitely) and lat/lng with `expires_at` no more than 30 days after fetch, and has no distance or duration columns. Caps: routes 100, places_autocomplete 300, places_details 300. The Worker stops at about 80 routes a day. Once a cap is reached, travel becomes pending review for manual pricing. | Integrations |
| Q-MAPS-2 | Counsel: is keeping round-trip miles (and duration) inside the accepted-quote snapshot, and on the request it was computed for, allowed under the Google Maps Platform Terms? A shared route cache is not used. | Miles stay on that request and that quote version only, so the accepted price does not change. Customers never see the origin or the miles; they see the travel line item. | Owner + counsel |
| Q-NOSHOW-1 | Can `no_show` / `declined` / `canceled` be reopened? | Terminal; create a new request. | John |
| Q-PDF-1 | Server-rendered PDFs (Frontend Q4). | Server-side (pdf-lib) at issue/send, stored in R2 with sha256 → immutable record. Frontend shares layout. | John + Frontend |

## Conflicts with Quote Engine RULES_SPEC (draft v3) — need alignment
| ID | Conflict | Schema/API now | Suggested resolution |
|---|---|---|---|
| Q-QE-1 ★ | `quantity_unit`: engine type lists `each, individual, signature, copy, page, page_copy, mile_x100, act, package, minute`; DB CHECK (per D-14 steering) is `each, mile_x100, minute, page, flat`. | DB enum as steered. | Either widen the DB CHECK to the engine list (+`flat`), or engine normalizes (`individual/signature/copy/act/package→each`, `page_copy→page`). Recommend **widening the DB CHECK** (no information loss) — one-line change in 0003/0004. |
| Q-QE-2 | `PricingSettingsVersion.discount_presets.applies_to_category` uses words (`statutory`…) in RULES_SPEC §3; DB uses letters `A–D` (steering (a)). | Letters. | Engine type → `'A'\|'B'\|'C'\|'D'\|null`. |
| Q-QE-3 | `VersionSnapshot.status` lacks `declined`; DB has `declined` (customer declines a revised version). | DB includes `declined`. | Add `declined` to engine type. |
| Q-QE-4 | Engine `QuoteLineItem.reason` vs DB: DB column is `reason` (required on E lines and no-charge acts). | Aligned to `reason`. | none |
| Q-QE-5 | Engine `quantity: number \| null`; DB allows NULL only when `is_pending=1`. | CHECK `(quantity IS NOT NULL OR is_pending=1)`. | Engine must not emit null quantity on known lines. |
| Q-QE-6 | Steering said `pricing_settings_versions` “statutory schedule version”; DB stores the FK `statutory_fee_schedule_id` on both pricing versions and `quote_versions` (redundant copy for audit). | Both. | none |

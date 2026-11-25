# Central PA Notary LLC: Quote Engine Rules Spec and Acceptance Test Table

| | |
|---|---|
| Status | DRAFT v3: D-2, D-5, D-7, D-11, D-12 and D-17 decided by John on 2026-11-21. Remaining items are open for John and the Notary Backend Lead. |
| Author | Quote & Compliance engineer (Grok Bot) |
| Date | 2026-11-21 (America/New_York) |
| Source of truth | Complete Developer Requirements v1.2 (`/home/box/shared/notary/central_pa_notary_requirements_v1.2.md`), mainly §5, §6, §7, §8, §9, §13, §21, §23 and §24. The Phase 1 Build Plan canvas is secondary. **Where the two disagree, the spec wins** (see §10). |
| Scope | Milestone M2 plus the Phase 2 items now in scope: the comprehensive manual quote editor, quote versioning and revised-quote acceptance (§24 Phase 2) |
| Target | TypeScript on Cloudflare Workers + D1. This file contains **types and function signatures only**, no implementation. |

> Legal note (spec §21 and plan risks): the statutory schedule and every additional charge must be validated by counsel before production. The software must not treat a configured fee as lawful just because it exists in settings.

---

## 0. Conventions (matched to the Backend Lead)

- **Money** is always INTEGER **cents**. Every money field ends in `_cents`. No floats anywhere in pricing.
- **IDs** are TEXT ULIDs with no prefix. The engine never makes IDs. It returns `line_key` strings, which are stable inside one result, and the API assigns `id` when it persists.
- **Timestamps** are ISO-8601 UTC TEXT. The engine takes no clock input and reads no clock.
- **Distance** is INTEGER **hundredths of a mile** (`*_miles_x100`, matching Backend migration 0001). Tier thresholds 3.3, 6.6 and 9.9 become 330, 660 and 990, so comparisons are exact integer comparisons.
- **Purity:** `computeQuote(input, pricingSettingsVersion) -> QuoteResult`. There is no I/O, no `Date.now()` and no randomness. The same input always gives the same output. The API persists the result. Maps calls happen outside the engine, and their output comes in as `RouteInput`.
- **Nothing is hardcoded.** Every rate comes from the `PricingSettingsVersion` snapshot. The numbers in this document (e.g. $45, $0.76, $20) are the **v1.2 default values** of that settings object. They are not constants in code.
- The server ignores any total the customer sends (§13.2: "Do not trust customer-supplied totals as authoritative"). The engine input type has no total field at all.

---

## 1. Line-item categories A to F (spec §13.1)

Spec §13.1 settles this question. **A–E are line-item categories, and F is the Estimated Total**, not a sixth kind of line item. Quote: *"F. Estimated Total — The total of all known applicable charges."* (This also matches plan M2, "categories A–F". The plan's draft data model lists only A–E for `quote_line_items.category`, and that is consistent, because F is never stored as a line.)

| Cat | Spec name (§13.1) | What goes in it | Sign |
|---|---|---|---|
| **A** | Statutory Notarial Fees | PA §6 acts: acknowledgment (first individual / each additional individual in the same certificate), oath or affirmation, verification, witnessing, certified copy, protest. Legally required no-charge acts appear at $0.00 with a reason. | ≥ 0, each line ≤ statutory cap |
| **B** | Additional Electronic Notarial Fees | RON additional electronic fee, up to $20.00 per qualifying act (§5.4, §6) | ≥ 0, ≤ cap per act |
| **C** | Travel & Appointment Coordination | Mobile base + mileage, public meetup tier fee, Ultimate Detailing coordination fee, waiting time (see D-9), other coordination services (§7.5, individually quoted) | ≥ 0 |
| **D** | Printing & Optional Services | Printing, scanning package, shipping (pending until there is a real carrier rate), RON platform charges when known (see D-8), other permitted services | ≥ 0 |
| **E** | Discounts & Adjustments | Every discount, reduction or waiver, "separately itemized when applied". Each line references the line it adjusts (`adjusts_line_key`). | ≤ 0 |
| **F** | Estimated Total | `total_cents` = A + B + C + D + E over **known** (non-pending) lines. Computed, never stored as a line item. When `is_provisional` is true, it must be shown as "known charges so far", never as a final total (§9.1). | computed |

**Pending items** keep their natural category (shipping → D, travel → C, unknown act → A) with `is_pending = true`, `amount_cents = null`, and an entry in `pending_components[]`. This replaces the earlier idea of using F for "pending/pass-through" items. The spec gives F to the total, so that idea is withdrawn (decision **D-1** below: Backend Lead to confirm `category CHECK (category IN ('A','B','C','D','E'))` and a nullable `amount_cents` for pending lines, or `amount_cents = 0` + `is_pending = 1`).

Display rule (§5, §6): statutory fees (A, plus B, which is also regulated) are always shown separately from the additional service charges (C, D).

---

## 2. Rule table (cross-checked against the spec)

All "default" values live in `PricingSettingsVersion`. The statutory caps live in a `StatutoryFeeSchedule` that the settings version references (§6: "Preserve the fee schedule version associated with each quote").

| # | Rule | Spec ref | Default | Formula (integer cents) |
|---|---|---|---|---|
| R1 | Mobile travel | §5.1 | base 4500, rate 76 ¢/mi | `base + mileageCents(round_trip_miles_x100)`. The rate applies to the **entire** round trip. A customer location always gets mobile pricing, "even when very close", and is never auto-converted to meetup. |
| R2 | Meetup tiers | §5.2 | 0–3.3 → 2000; >3.3–6.6 → 3000; >6.6–9.9 → 4000 | Compared on **round-trip driving distance** (spec table header "Round-Trip Driving Distance"), using actual driving distance, not straight-line. Ranges on `t = round_trip_miles_x100`: `t ≤ 330`, `330 < t ≤ 660`, `660 < t ≤ 990` |
| R3 | Meetup over 9.9 | §5.2 | 4500 + 76 ¢/mi | `t > 990`: `base + mileageCents(t)` on **all** round-trip miles, not only the miles above 9.9 |
| R4 | Route unavailable | §5.1, plan M4 | — | Travel line `is_pending`, pending component `travel_route_unavailable`, quote provisional. **Never invent mileage.** |
| R5 | Ultimate Detailing coordination | §5.3 | 2000 | Added automatically for the UD location. Can be reduced or waived per request through an E line. The global default changes only through a new settings version, so accepted quotes keep their snapshot. |
| R6 | Statutory schedule | §6 | caps below | Each A line ≤ cap. Admins may discount, waive or mark no-charge, but may **never** exceed the cap. Server-enforced. |
| R7 | RON electronic fee | §5.4, §6 | 2000 per qualifying act (default, proposed until owner confirms: D-17) | One e-fee per qualifying electronic notarial act, counted in the **same act units as the statutory A line** (D-7), never per document or per signer. B line = `qualifying_act_count × efee`. The admin may override the per-act amount with a reason, within the cap. `efee ≤ 2000` is enforced in settings validation and in overrides. |
| R8 | RON platform charges | §5.4 | — | If unknown: "display the known subtotal and clearly identify any additional amount as pending review." |
| R9 | Printing | §7.1 | 25 ¢ per page per copy | `Σ pages × copies × 25`. "No printing needed" means no line. |
| R10 | Scanning | §7.2 | 1000 per package ("Proposed Rate") | `packages × rate`. Admin can adjust. Completion is recorded elsewhere. |
| R11 | Shipping | §7.3 | none | Pending until an admin enters an actual carrier rate. Then a new version is created and sent as a revised quote. "Do not invent shipping prices." |
| R12 | Waiting time | §7.4 | 10 min included, 100 ¢/min ("Proposed Policy") | `max(0, minutes − included) × rate`, **only** when an admin records it and approves the charge ("individually reviewed"). Never auto-quoted. Waiting is trackable at $0. |
| R13 | Provisional | §6, §8, §9.1, §5.4, §7.3 | — | See §5 below |
| R14 | Versioning | §9.4, §13.4, §13.5 | — | See §6 below |

### Statutory fee schedule, v1.2 §6 (maximum fees; default charged rate = cap)

| Backend `act_code` | Spec wording | Cap (cents) | Unit |
|---|---|---|---|
| `acknowledgment_first_individual` | Acknowledgment, first individual in certificate | 500 | per certificate |
| `acknowledgment_additional_individual` | Each additional individual in same acknowledgment certificate | 200 | per additional individual |
| `oath_affirmation` | Administering oath or affirmation | 500 | per individual |
| `verification_on_oath` | Verification on oath or affirmation | 500 | per individual |
| `witness_signature` | Witnessing or attesting signature | 500 | per signature |
| `certified_copy` | Certifying or attesting copy or deposition | 500 | per copy |
| `protest_negotiable_instrument` | Protest of negotiable instrument | 300 | per page |
| (B) `electronic_notarial_additional` | Additional qualifying electronic notarial fee | 2000 | per act ("up to") |

The engine distinguishes documents, signers, acts, certificates, signatures, additional individuals, electronic acts and witnesses (§6). **It never assumes 1 document = 1 act** and never charges $5 per document without identified acts.

### Rounding (D-2 **DECIDED** (by John, 2026-11-21))

1. **Meters → hundredths of a mile, once.** Sum the two leg distances from the Routes API in integer meters (outbound origin→destination + return destination→origin; see D-3). Then round half-up to hundredths:
   `round_trip_miles_x100 = floor((2 × meters × 100000 + 1609344) / 3218688)` (1 hundredth-mile = 16.09344 m).
2. **The same rounded value** is used for the tier comparison, for the mileage charge, and for what the customer sees. That keeps the displayed miles and the charge consistent.
3. **Mileage cents:** `mileageCents(t, rate) = floor((t × rate_cents_per_mile + 50) / 100)`, which is round half-up to the cent. With the default 76 ¢/mi, `t × 76 mod 100` can never equal 50, so a remainder of exactly half a cent cannot happen. Half-up versus half-even only matters if the rate changes.
4. Approved as proposed: round once, half-up, to 0.01 mi; that value is used for both tier selection and the charge. Ceil and whole/tenth-mile billing were rejected. Boundary effect: 5,318 m = 3.3045 mi → 3.30 → $20.00, while 5,319 m = 3.3051 mi → 3.31 → $30.00.
5. *Changed from the first draft (tenths) to match the Backend's `_miles_x100` columns. None of the whole-tenth examples change.*
6. The $40.00 → $52.53 jump between 9.90 and 9.91 mi follows directly from the spec formula (§5.2). John is flagging it to the owner. The engine implements it as written.

---

## 3. Types (TypeScript, signatures only)

```ts
// ---------- primitives ----------
type Cents = number;          // integer
type MilesX100 = number;      // integer, 0.01 mi units (Backend *_miles_x100)
type Ulid = string;
type Category = 'A' | 'B' | 'C' | 'D' | 'E';   // F = total_cents, not a line category

type ServiceType = 'mobile' | 'public_meetup' | 'ultimate_detailing' | 'ron';   // = service_types.code

// ---------- settings snapshot (one row of pricing_settings_versions, resolved) ----------
// Mirrors statutory_fee_schedules + statutory_fee_items (Backend 0002). Values are MAXIMA.
type StatutoryActCode =
  | 'acknowledgment_first_individual' | 'acknowledgment_additional_individual'
  | 'oath_affirmation' | 'verification_on_oath' | 'witness_signature'
  | 'certified_copy' | 'protest_negotiable_instrument' | 'electronic_notarial_additional';
interface StatutoryFeeSchedule {
  id: Ulid;                                   // statutory_fee_schedules.id (must be locked)
  version_label: string;
  max_fee_cents: Record<StatutoryActCode, Cents>;
  // defaults per §6: 500, 200, 500, 500, 500, 500, 300, 2000
}

interface MeetupTier { tier_order: number; max_round_trip_miles_x100: MilesX100; fee_cents: Cents } // pricing_meetup_tiers; inclusive upper bound

// Mirrors pricing_settings_versions (+ children) in Backend 0002. Column names match exactly.
// Rate columns are nullable there: NULL = "not configured" -> the engine marks that component pending.
interface PricingSettingsVersion {
  id: Ulid;                                         // -> quote_versions.pricing_settings_version_id
  version_number: number;
  statutory_fee_schedule_id: Ulid;
  statutory_schedule: StatutoryFeeSchedule;         // resolved by the API before calling the engine
  // charged statutory amount defaults to max_fee_cents; reductions via override <= max or E lines
  mobile_base_travel_cents: Cents | null;           // 4500
  mileage_rate_cents_per_mile: Cents | null;        // 76, ALL round-trip miles
  meetup_tiers: MeetupTier[];                       // [{1,330,2000},{2,660,3000},{3,990,4000}]
  meetup_over_tiers_base_cents: Cents | null;       // 4500
  meetup_over_tiers_rate_cents_per_mile: Cents | null; // 76, applied to ALL round-trip miles
  ud_coordination_fee_cents: Cents | null;          // 2000
  printing_per_page_per_copy_cents: Cents | null;   // 25
  scanning_package_cents: Cents | null;             // 1000, proposed (D-12)
  waiting_included_minutes: number | null;          // 10, proposed (D-12)
  waiting_per_minute_cents: Cents | null;           // 100, proposed (D-12)
  ron_electronic_fee_per_act_cents: Cents | null;   // 2000 default, proposed (D-17); <= max_fee_cents.electronic_notarial_additional
  review_signer_threshold: number | null;           // 3  (flag when signers > 3)
  optional_services: { code: string; display_name: string;
                       unit: 'flat' | 'per_unit' | 'per_minute' | 'individually_quoted';
                       rate_cents: Cents | null }[];  // pricing_optional_services; shipping = individually_quoted
  discount_presets: { code: string; kind: 'fixed' | 'percent'; amount_cents: Cents | null;
                      percent_bps: number | null;
                      applies_to_category: 'statutory' | 'electronic' | 'travel_coordination' | 'printing_optional' | null }[];
  // D-12 / D-17: UI hints. The engine ignores these; they never change a price.
  field_hints: Partial<Record<PricingSettingField, PricingFieldHint>>;
}

type PricingSettingField =
  | 'mobile_base_travel_cents' | 'mileage_rate_cents_per_mile' | 'meetup_over_tiers_base_cents'
  | 'meetup_over_tiers_rate_cents_per_mile' | 'ud_coordination_fee_cents' | 'printing_per_page_per_copy_cents'
  | 'scanning_package_cents' | 'waiting_included_minutes' | 'waiting_per_minute_cents'
  | 'ron_electronic_fee_per_act_cents' | 'review_signer_threshold';

interface PricingFieldHint {
  is_proposed: boolean;           // true => settings UI shows the 'Proposed' label next to the field
  label?: string;                 // e.g. 'Proposed (spec v1.2 §7.2), pending owner confirmation'
  source_ref?: string;            // e.g. 'v1.2 §7.4'
}
// Seed defaults for the v1.2 draft settings row:
//   scanning_package_cents           { is_proposed: true, label: 'Proposed, pending owner confirmation', source_ref: 'v1.2 §7.2' }
//   waiting_included_minutes         { is_proposed: true, label: 'Proposed, pending owner confirmation', source_ref: 'v1.2 §7.4' }
//   waiting_per_minute_cents         { is_proposed: true, label: 'Proposed, pending owner confirmation', source_ref: 'v1.2 §7.4' }
//   ron_electronic_fee_per_act_cents { is_proposed: true, label: 'Default $20 (statutory max), pending owner confirmation', source_ref: 'v1.2 §5.4, §6' }
// The owner confirms a field by saving a NEW settings version with is_proposed=false. A frozen version is never edited.

// ---------- engine input ----------
type RouteInput =
  | { status: 'ok'; outbound_meters: number; return_meters: number }
  | { status: 'admin_corrected'; round_trip_miles_x100: MilesX100; reason: string }
  | { status: 'unavailable' };            // maps down, over quota, not integrated

type Qty = number | null;                 // null = unknown -> provisional, never guessed

type ActEntry =
  | { act_type: 'acknowledgment'; document_ref?: string; certificates: { individuals: Qty }[] | null;
      electronic?: boolean; no_charge_reason?: string }
  | { act_type: 'oath_affirmation' | 'verification_on_oath'; document_ref?: string; individuals: Qty;
      electronic?: boolean; no_charge_reason?: string }
  | { act_type: 'witness_signature'; document_ref?: string; signatures: Qty; electronic?: boolean; no_charge_reason?: string }
  | { act_type: 'certified_copy'; document_ref?: string; copies: Qty; electronic?: boolean; no_charge_reason?: string }
  | { act_type: 'protest_negotiable_instrument'; document_ref?: string; pages: Qty; electronic?: boolean; no_charge_reason?: string };

type ActsInput = { kind: 'known'; acts: ActEntry[] } | { kind: 'not_sure'; description?: string };

interface QuoteInput {
  service_type: ServiceType;
  route?: RouteInput;                     // required for mobile & meetup
  acts: ActsInput;
  documents_count: Qty;                   // informational; never priced directly
  signers_expected: Qty;
  attendees_expected?: Qty;
  printing?: { jobs: { pages: Qty; copies: Qty }[] } | null;   // null = "No printing needed"
  scanning_packages?: number;             // 0/undefined = not selected
  shipping?: { requested: true; destination: string; carrier?: string; service_level?: string;
               actual_rate_cents?: Cents /* admin-entered only */ } | null;
  ron?: { platform_charge: { status: 'none' } | { status: 'known'; amount_cents: Cents } | { status: 'unknown' } };
  waiting?: { minutes: number; admin_approved_charge: boolean; reason: string } | null; // admin-entered
  review_signals?: {                      // §8 triggers the intake can't compute
    described_as_group_signing?: boolean; document_requirements_unclear?: boolean;
    payer_unidentified?: boolean; signer_readiness_uncertain?: boolean;
    witness_arrangements_incomplete?: boolean;
  };
  admin?: AdminEdits;                     // manual quote editor (§13.4); absent for customer quotes
}

interface AdminEdits {
  rate_overrides?: { line_key: string; unit_rate_cents: Cents; reason: string }[];  // A lines <= max_fee_cents; B (e-fee) lines <= electronic_notarial_additional max (D-7)
  adjustments?: { adjusts_line_key: string; amount_cents: Cents /* < 0 */; kind: 'discount' | 'waiver' | 'reduction';
                  reason: string }[];
  added_services?: { code: string; description: string; category: 'C' | 'D'; quantity: number;
                     unit_rate_cents: Cents; reason: string }[];
  removed_line_keys?: { line_key: string; reason: string }[];
}

// ---------- engine output ----------
interface QuoteLineItem {          // -> quote_line_items (API adds id, quote_version_id)
  line_key: string;                // e.g. 'A:ack:doc1:cert1:first'
  sort_order: number;
  category: Category;
  code: string;                    // 'ack_first','ack_additional','mobile_base','mileage','meetup_tier','ud_coord','efee','printing','scanning','shipping','waiting','adjustment',...
  description: string;
  quantity: number | null;
  quantity_unit: 'each' | 'individual' | 'signature' | 'copy' | 'page' | 'page_copy' | 'mile_x100' | 'act' | 'package' | 'minute';
  unit_rate_cents: Cents | null;
  amount_cents: Cents | null;      // null iff is_pending
  is_pending: boolean;
  adjusts_line_key?: string;       // E lines only
  statutory_act_code?: StatutoryActCode; // A/B lines
  statutory_cap_cents?: Cents;     // A/B lines: max_fee_cents applied, for audit
  reason?: string;                 // admin edits, no-charge acts
}

interface Subtotals {              // -> quote_versions.subtotal_*_cents
  subtotal_statutory_cents: Cents;            // A
  subtotal_electronic_cents: Cents;           // B
  subtotal_travel_coordination_cents: Cents;  // C
  subtotal_optional_services_cents: Cents;    // D
  subtotal_discounts_cents: Cents;            // E (<= 0)
}

type PendingCode =
  | 'act_type_unknown' | 'act_quantity_unknown' | 'travel_route_unavailable'
  | 'ron_platform_charge_unknown' | 'ron_act_details_unknown'
  | 'shipping_rate_pending' | 'printing_quantity_unknown' | 'acts_not_reliably_calculable';

interface PendingComponent { code: PendingCode; category: Category; line_key?: string; message: string }

type ReviewFlag =
  | 'act_not_sure' | 'signers_over_threshold' | 'group_signing' | 'many_attendees'
  | 'document_requirements_unclear' | 'payer_unidentified' | 'signer_readiness_uncertain'
  | 'witness_arrangements_incomplete' | 'acts_not_reliably_calculable' | 'travel_pending_review';

interface QuoteResult {
  line_items: QuoteLineItem[];
  subtotals: Subtotals;
  total_cents: Cents;              // F: sum of known lines only
  is_provisional: boolean;         // true iff pending_components.length > 0 || group review flag set (see D-6)
  pending_components: PendingComponent[];
  review_flags: ReviewFlag[];
  assumptions: string[];           // human-readable, persisted to quote_versions.assumptions
  pricing_settings_version_id: Ulid;
  statutory_schedule_id: Ulid;
}

type EngineError =
  | { code: 'STATUTORY_CAP_EXCEEDED'; line_key: string; attempted_cents: Cents; cap_cents: Cents }
  | { code: 'ELECTRONIC_FEE_CAP_EXCEEDED'; attempted_cents: Cents; cap_cents: Cents }
  | { code: 'ADJUSTMENT_NOT_NEGATIVE' | 'ADJUSTMENT_EXCEEDS_LINE' | 'UNKNOWN_LINE_KEY'
          | 'REASON_REQUIRED' | 'ROUTE_REQUIRED' | 'INVALID_QUANTITY' | 'INVALID_SETTINGS'; detail: string };

type Result<T> = { ok: true; value: T } | { ok: false; errors: EngineError[] };
```

---

## 4. Pure function signatures

```ts
// Top level: what the API calls. Pure.
export function computeQuote(input: QuoteInput, settings: PricingSettingsVersion): Result<QuoteResult>;

// Settings validation, run on save of a new pricing_settings_versions row.
// Rejects ron_electronic_fee_per_act_cents > electronic_notarial_additional max,
// non-ascending meetup tiers, negative values.
export function validatePricingSettings(s: PricingSettingsVersion): Result<PricingSettingsVersion>;

// Distance
export function roundTripMilesX100FromMeters(outbound_m: number, return_m: number): MilesX100;
export function mileageCents(t: MilesX100, rate_cents_per_mile: Cents): Cents;  // floor((t*rate+50)/100)

// Category C
export function mobileTravelLines(route: RouteInput, s: PricingSettingsVersion): { lines: QuoteLineItem[]; pending: PendingComponent[] };
export function meetupTravelLines(route: RouteInput, s: PricingSettingsVersion): { lines: QuoteLineItem[]; pending: PendingComponent[] };
export function udCoordinationLine(s: PricingSettingsVersion): QuoteLineItem;
export function waitingTimeLine(w: NonNullable<QuoteInput['waiting']>, s: PricingSettingsVersion): QuoteLineItem | null;

// Category A / B
export function statutoryLines(acts: ActsInput, s: PricingSettingsVersion): { lines: QuoteLineItem[]; pending: PendingComponent[] };
export function electronicFeeLines(acts: ActsInput, s: PricingSettingsVersion): { lines: QuoteLineItem[]; pending: PendingComponent[] };
// D-7 (DECIDED): one e-fee per qualifying electronic notarial act, in the same act units as the statutory line:
//   acknowledgment -> 1 per certificate (additional individuals on that certificate do not add e-fees)
//   oath_affirmation / verification_on_oath -> 1 per individual
//   witness_signature -> 1 per signature
//   certified_copy -> 1 per copy
//   protest_negotiable_instrument -> 1 per protest (DECIDED by John 2026-11-21: one e-fee per protest, not per page; FLAG FOR COUNSEL REVIEW)
// Never per document, never per signer. null if the needed quantity is unknown (pending) or act.electronic !== true.
export function qualifyingElectronicActCount(act: ActEntry): number | null;

// Category D
export function printingLine(p: NonNullable<QuoteInput['printing']>, s: PricingSettingsVersion): { line: QuoteLineItem | null; pending: PendingComponent[] };
export function scanningLine(packages: number, s: PricingSettingsVersion): QuoteLineItem | null;
export function shippingLine(sh: NonNullable<QuoteInput['shipping']>): { line: QuoteLineItem; pending: PendingComponent[] };
export function ronPlatformLine(r: NonNullable<QuoteInput['ron']>): { line: QuoteLineItem | null; pending: PendingComponent[] };

// Manual editor (category E + overrides). Enforces caps; never lets a line go negative.
export function applyAdminEdits(lines: QuoteLineItem[], edits: AdminEdits, s: PricingSettingsVersion): Result<QuoteLineItem[]>;
export function enforceStatutoryCaps(lines: QuoteLineItem[], schedule: StatutoryFeeSchedule): EngineError[]; // net of E per A/B line

// Provisional + review
export function detectReviewFlags(input: QuoteInput, s: PricingSettingsVersion): ReviewFlag[];
export function summarize(lines: QuoteLineItem[]): { subtotals: Subtotals; total_cents: Cents };

// Versioning (§9.4, §13.5). Pure: takes the superseded snapshot, returns the new version payload.
export interface VersionSnapshot {      // a persisted quote_versions row + its lines
  id: Ulid; quote_id: Ulid; version_number: number;
  status: 'draft' | 'sent' | 'accepted' | 'superseded' | 'withdrawn';
  pricing_settings_version_id: Ulid; input: QuoteInput; result: QuoteResult;
}
export interface LineDiff { line_key: string; change: 'added' | 'removed' | 'changed';
  before?: Pick<QuoteLineItem, 'quantity' | 'unit_rate_cents' | 'amount_cents' | 'is_pending'>;
  after?: Pick<QuoteLineItem, 'quantity' | 'unit_rate_cents' | 'amount_cents' | 'is_pending'> }
// D-5 (DECIDED): classification of a post-acceptance revision.
//   'decrease_only' : revised_total_cents < previous_total_cents AND the only changes are
//                     (a) new or larger-magnitude E lines (reductions/waivers), and/or
//                     (b) lower unit_rate_cents/amount_cents on existing non-E lines,
//                     with NO change to service_type, location_ref, appointment_at, any quantity,
//                     any line added/removed (other than E lines), or any pending<->known status.
//   'material'      : anything else (any increase, equal total with line changes, scope/quantity,
//                     location, date/time or service change, a pending item becoming priced, e.g. shipping).
// Comparison base = the currently EFFECTIVE version (the latest accepted one), not an outstanding 'sent' version.
export type RevisionClass = 'decrease_only' | 'material';

export interface RevisionContext {          // non-price facts the engine needs to classify a revision
  location_ref: string | null;              // place id / normalized address key
  appointment_at: string | null;            // ISO-8601 UTC requested/proposed time
}

export interface RevisionPayload {
  quote_id: Ulid; version_number: number;            // latest + 1
  supersedes_version_id: Ulid;                       // the effective (accepted) version
  pricing_settings_version_id: Ulid;                 // default: same as superseded (D-4)
  result: QuoteResult;
  revision_reason: string;                           // required, non-empty
  previous_total_cents: Cents; revised_total_cents: Cents;
  diff: LineDiff[];
  revision_class: RevisionClass;
  requires_reacceptance: boolean;                    // material -> true; decrease_only -> false
  customer_notification_required: boolean;           // always true for post-acceptance revisions
  initial_status: 'sent' | 'accepted';               // material -> 'sent'; decrease_only -> 'accepted' (acceptance_basis below)
  acceptance_basis: 'own_acceptance_required' | 'prior_acceptance_decrease_only';
  relies_on_acceptance_id?: Ulid;                    // decrease_only: quote_acceptances.id of the superseded version
  supersede_previous_on: 'this_version_accepted' | 'this_version_issued';
}
export function classifyRevision(prev: VersionSnapshot, prevCtx: RevisionContext,
                                 next: QuoteResult, nextInput: QuoteInput, nextCtx: RevisionContext): RevisionClass;
export function reviseQuote(prev: VersionSnapshot, prevCtx: RevisionContext,
                            newInput: QuoteInput, newCtx: RevisionContext,
                            settings: PricingSettingsVersion, reason: string): Result<RevisionPayload>;
export function diffLines(before: QuoteLineItem[], after: QuoteLineItem[]): LineDiff[];

// Test 34: billing never derives statutory fees from the quote; only from performed acts.
export function billableStatutoryLines(performed: ActEntry[], s: PricingSettingsVersion,
                                       acceptedVersion: VersionSnapshot): Result<QuoteLineItem[]>;
```

### Engine rules (normative)

1. `service_type === 'mobile'` → always `mobileTravelLines`. Nothing in the engine maps mobile to meetup, whatever the distance (§5.1).
2. `public_meetup` → `meetupTravelLines`. Tiers are checked in ascending order with inclusive upper bounds. If the distance is above the last tier, the overflow formula applies to all miles.
3. `ultimate_detailing` → `udCoordinationLine` is always added (§5.3). Reduce or waive goes through an E adjustment that references `ud_coord`. No travel line.
4. `ron` → A + B lines, plus a platform line or a pending entry. No travel line.
5. Route `unavailable` → C travel line with `is_pending=true` + `travel_route_unavailable` + review flag `travel_pending_review`.
6. Any `Qty === null` that a priced line needs → that line is pending, and a `*_quantity_unknown` component is added. **No default quantity is ever substituted.**
7. `acts.kind === 'not_sure'` → one A placeholder line, pending, + `act_type_unknown` + review flag `act_not_sure` (§6).
8. Caps are checked on **net** amounts per A/B line: overrides must satisfy `unit_rate ≤ cap`, and E adjustments must be ≤ 0 and must not take a line below 0. A positive adjustment to an A/B line is an error.
9. All admin edits need a non-empty `reason` (§13.4 "Record reasons for changes").
10. A settings rate that is NULL ("not configured" in Backend 0002) makes that component pending. It is never treated as $0.
11. `total_cents = Σ amount_cents over non-pending lines`. `is_provisional = pending_components.length > 0 || hasGroupFlag` (D-6).

---

## 5. Provisional and review triggers

| Trigger (spec wording) | Spec | Effect |
|---|---|---|
| "If a customer is unsure which notarial act is required" / Not Sure | §6 | pending `act_type_unknown`, flag `act_not_sure`, provisional |
| "Customers must not be presented with a falsely precise final total when required quantities or charges are missing." / "Unknown service quantities produce provisional estimates" | §9.1, test 26 | pending `act_quantity_unknown` / `printing_quantity_unknown`, provisional |
| "If the mapping service is unavailable, clearly mark the travel portion as pending manual quotation" | §5.1, §24 | pending `travel_route_unavailable`, provisional |
| "When third-party platform charges or act details cannot be determined, display the known subtotal and clearly identify any additional amount as pending review." | §5.4 | pending `ron_platform_charge_unknown` / `ron_act_details_unknown`, provisional |
| "Shipping charges should remain pending until an actual carrier rate can be determined." | §7.3 | pending `shipping_rate_pending`, provisional |
| More than three signers; group signing; many attendees; document requirements unclear; payer unidentified; signer readiness uncertain; witness arrangements incomplete; number of acts cannot be reliably calculated | §8 | review flags (test 33). The quote still shows "an immediate preliminary quote for known charges". The engine sets `is_provisional=true` (plan rule; see D-6). "Do not invent charges for unknown acts." |

---

## 6. Versioning and acceptance (Backend Lead schema)

- `quotes.current_version_id` → the latest `quote_versions` row.
- `quote_versions`: `quote_id`, `version_number` (1, 2, …), `supersedes_version_id`, `pricing_settings_version_id`, `status ∈ {draft, sent, accepted, superseded, withdrawn}`, `subtotal_*_cents`, `total_cents`, `is_provisional`, `pending_components`, `assumptions`, `revision_reason`, `previous_total_cents`, `revised_total_cents`, `created_at`, `created_by`.
- A version's line items are persisted from `QuoteResult` exactly as computed. The engine never re-reads current settings for an existing version. **Global setting changes create a new `pricing_settings_versions` row and only affect quotes computed afterward** (§5.3, §13.3, tests 12/15).
- **Accepted versions are immutable** (DB triggers). A post-acceptance change always means `reviseQuote` → new version, `supersedes_version_id = prev.id`, a non-empty `revision_reason`, plus `previous_total_cents` and `revised_total_cents`, and a displayed `diff` (§9.4 "Display what changed").
- `quote_acceptances` (id, quote_version_id UNIQUE, agreement_version_id, agreement_text_hash, signer_name, accepted_at, ip_address, user_agent, portal_token_id). A revised version counts as accepted **only** when it has its own acceptance row. The earlier acceptance row is never touched (§9.4 "Preserve the previous agreement and acceptance records").
- Acceptance **never** confirms an appointment (§9.5, test 6). Request status after a revision: `Revised Quote Sent` → `Awaiting Customer Acceptance`, then `Quote Accepted` / `Awaiting Final Confirmation`. Only the admin moves it to `Confirmed`.
- Pre-acceptance: a `draft` version can be recomputed freely. A `sent` version that changes gets a new version, and the old `sent` version becomes `withdrawn`.

**Post-acceptance revisions (D-5 and D-11, DECIDED by John on 2026-11-21)**

| | Material revision | Decrease-only revision |
|---|---|---|
| Examples | Any increase; any scope/quantity, location, date/time or service change; shipping rate entered | Reduction or waiver only (E line, or a lower rate on an existing line), with nothing else changed |
| New version created & logged | Yes (`revision_reason`, previous/revised totals, diff) | **Yes**, the same way |
| `requires_reacceptance` | **true** | **false** |
| `customer_notification_required` | true (the revised quote is sent) | **true** (the customer is told about the lower price) |
| New version status on insert | `sent` | `accepted`, with `acceptance_basis = 'prior_acceptance_decrease_only'` and `relies_on_acceptance_id` = the earlier acceptance row. **No new `quote_acceptances` row is created.** |
| When v1 → `superseded` | Only when v2 gets its **own** `quote_acceptances` row, in the same transaction. Until then v1 stays the effective accepted agreement. If the customer declines, or the admin replaces it, v2 → `withdrawn` and v1 stays effective. | **When v2 is issued**: in the same transaction that inserts v2 and queues the customer notification. |
| Request status | `Revised Quote Sent` → `Awaiting Customer Acceptance` → `Quote Accepted` | Unchanged (stays at its current status, e.g. `Quote Accepted` / `Awaiting Final Confirmation`) |
| `quotes.current_version_id` | Points to v2 when it is inserted. The *effective* version for billing and confirmation is the latest **accepted** version. | Points to v2 (which is also effective) |

- Immutability (D-11): accepted versions and their lines are immutable. The only status transition the trigger may allow on an accepted row is `accepted → superseded`. `sent → accepted / withdrawn / superseded` are allowed. Earlier `quote_acceptances` rows are never updated or deleted.
- Chaining: a new revision is always classified against the effective version. Any outstanding `sent` version is withdrawn first. Two decrease-only revisions in a row are fine. A decrease-only change made while a material v2 is outstanding gets folded into a new material version, because the base is still v1.
- Acceptance never confirms an appointment, for either kind of revision.
- **Backend Lead action:** the decided rules conflict with the relayed rule "a revised version counts as accepted only with its own acceptance row". Decrease-only versions need `quote_versions.acceptance_basis` (+ `relies_on_acceptance_id`), or equivalent, and a notification record.

---

## 7. Acceptance test table: tests 20–27 and 32–34

The wording is quoted verbatim from spec §23. **All 11 mappings are now confirmed from the spec text**, so the earlier "inferred" labels are dropped. The input values (miles, counts) are illustrative scenarios chosen for these tests. They are not numbers from the spec, and every amount is derived from the v1.2 default rates. Default settings: `S1` = the v1.2 defaults. RON e-fee configured at the $20 maximum, as in the §5.4 example.

| Test | §23 wording (verbatim) | What the engine must show | Inputs | Expected line items | Expected total | Provisional / pending |
|---|---|---|---|---|---|---|
| **20** | "Mobile pricing uses $45 plus $0.76 per round-trip driving mile." | Base + rate × **whole** round trip | mobile; route ok, 20.0 rt mi; 1 acknowledgment certificate, 1 individual | A ack first indiv $5.00 · C mobile base $45.00 · C mileage 20.0 mi × $0.76 = $15.20 | **$65.20** | No |
| 20b | (same) | Close-by customer stays on mobile pricing (§5.1) | mobile; 2.0 rt mi; no acts priced (travel only shown) | C base $45.00 · C mileage 2.0 × $0.76 = $1.52 | **$46.52** (travel only; **not** $20 meetup) | No |
| **21** | "Public meetup rates use the correct 3.3, 6.6, and 9.9-mile thresholds." | Inclusive upper bounds on round-trip miles | public_meetup; rt = 3.30 / 3.31 / 6.60 / 6.61 / 9.90; 1 ack, 1 indiv | C $20 / $30 / $30 / $40 / $40 · A $5.00 | **$25.00 / $35.00 / $35.00 / $45.00 / $45.00** | No |
| **22** | "Public meetup trips over 9.9 miles charge $45 plus $0.76 for the full round trip." | Overflow on **all** miles | public_meetup; rt 10.0 and 14.2; 1 ack, 1 indiv | 10.0: C $45.00 + $7.60 · A $5.00. 14.2: C $45.00 + $10.79 (1420×76=107,920 → 1,079.2¢ → 1,079¢) · A $5.00 | **$57.60** / **$60.79** (wrong: 45 + 0.76×4.3 = $48.27 for travel) | No |
| **23** | "Printing uses pages multiplied by copies multiplied by $0.25." | `pages × copies × 25` | UD; 1 ack 1 indiv; printing 8 pages × 2 copies | A $5.00 · C UD $20.00 · D printing 16 page-copies × $0.25 = $4.00 | **$29.00** (8×1 → D $2.00, total $27.00) | No |
| **24** | "Pennsylvania statutory fees correctly handle acknowledgments involving additional individuals." | $5 first + $2 each additional **in the same certificate** | UD; 1 document, 1 ack certificate, 3 individuals | A ack first $5.00 · A ack additional 2 × $2.00 = $4.00 · C UD $20.00 | **$29.00** (A = $9.00) | No |
| 24b | (same) | Separate certificates are each "first individual" | UD; 1 document, 2 ack certificates × 1 individual | A $5.00 + $5.00 · C $20.00 | **$30.00** (A = $10.00) | No |
| **25** | "Server-side validation prevents statutory fee overcharging." | Caps enforced on server for overrides, adjustments and settings | (a) admin override ack-first unit rate → 600; (b) → 300; (c) e-fee override → 2500 (and → 1500, accepted: B $15.00); (d) settings save with e-fee 2100; (e) +$1 adjustment on an A line; (f) client POSTs total $1.00 | (a) **rejected** `STATUTORY_CAP_EXCEEDED` (600 > 500), version unchanged; (b) accepted, A ack $3.00; (c) rejected `ELECTRONIC_FEE_CAP_EXCEEDED`; (d) `INVALID_SETTINGS`; (e) `ADJUSTMENT_NOT_NEGATIVE`; (f) total ignored, server recomputes | n/a | No |
| **26** | "Unknown service quantities produce provisional estimates rather than invented totals." | Unknown quantity → pending, no guessed total | mobile; 20.0 rt mi; acknowledgment selected, individuals = unknown | A ack: **pending** · C base $45.00 · C mileage $15.20 | **$60.20 known charges** (shown as "known so far", not final) | **Yes**: `act_quantity_unknown` |
| **27** | "RON quotations handle multiple signers, acts, and certificates." | Not 1 signer = 1 document = 1 act. A and B per act. | RON; 2 signers; doc 1: 1 ack certificate with 2 individuals; doc 2: verification on oath, 2 individuals; e-fee all electronic; platform charge `none` | A ack first $5.00 · A ack add'l $2.00 · A verification 2 × $5.00 = $10.00 · B e-fee 3 acts × $20.00 = $60.00 (same act units as the A lines: 1 per ack certificate + 1 per verification individual; **D-7 decided**) | **$77.00** (A $17.00, B $60.00) | No |
| 27b | (same) | Platform charge unknown | RON; 1 signer; 1 ack; platform `unknown` | A $5.00 · B $20.00 · D platform: **pending** | **$25.00 known** | **Yes**: `ron_platform_charge_unknown` |
| **32** | "Material quote changes generate a new version and require appropriate customer acceptance." | New immutable version, reason, totals, diff, own acceptance | v1 (accepted): UD, 1 ack 1 indiv = $25.00. Admin learns the certificate has 3 individuals; reason "3 signers on one acknowledgment" | v2: A ack first $5.00 · A ack add'l 2 × $2.00 · C UD $20.00. `version_number=2`, `supersedes_version_id=v1`, `previous_total_cents=2500`, `revised_total_cents=2900`, diff: `+ack_additional`. `revision_class='material'`, `requires_reacceptance=true`, `customer_notification_required=true`. v1 + its acceptance row untouched; v1 stays effective until v2's **own** `quote_acceptances` row exists, then v1 → `superseded`. The appointment is still not confirmed. | **$29.00** | No (needs re-acceptance) |
| 32b | (same) | Decrease-only revision (D-5) | v1 (accepted): UD, 1 ack 1 indiv = $25.00. Admin waives the UD fee; reason "customer already at shop for detailing" | v2: A $5.00 · C UD $20.00 · E waiver −$20.00. `previous_total_cents=2500`, `revised_total_cents=500`, `revision_class='decrease_only'`, `requires_reacceptance=false`, `customer_notification_required=true`, v2 inserted as `accepted` with `acceptance_basis='prior_acceptance_decrease_only'`; v1 → `superseded` in the same transaction; no new acceptance row | **$5.00** | No |
| 32c | (same) | A decrease combined with a location change is material | v1 (accepted): public_meetup 3.30 mi + 1 ack = $25.00. Admin moves the meeting to a place 2.00 mi round trip (still $20 tier) **and** waives $5.00 of travel | v2: A $5.00 · C meetup $20.00 · E −$5.00 = $20.00. Total went down, but the location changed → `material`, `requires_reacceptance=true`, v2 `sent`, v1 stays effective until v2 is accepted | **$20.00** | No (needs re-acceptance) |
| **33** | "Group signings can be flagged for additional review." | §8 triggers → review flag, preliminary known quote still shown | mobile; 20.0 rt mi; 5 signers, 5 separate ack certificates × 1 indiv | A 5 × $5.00 = $25.00 · C $45.00 + $15.20 | **$85.20** | Flags `signers_over_threshold` (5 > 3); provisional per plan (D-6) |
| 33b | (same) | Described as group signing, acts unknown | public_meetup; 3.0 rt mi; `described_as_group_signing`, acts `not_sure` | C meetup $20.00 · A pending | **$20.00 known** | **Yes**: `act_type_unknown`; flags `group_signing`, `act_not_sure` |
| **34** | "Unperformed notarial acts are not automatically billed as completed." | Billing uses performed acts only, never the quote's A lines | Accepted v1: UD, 3 ack certificates × 1 indiv = A $15.00 + C $20.00 = $35.00. Performed: 2 acks (case a); none / appointment Incomplete (case b) | `billableStatutoryLines` → (a) A 2 × $5.00 = **$10.00**; (b) **$0.00** statutory. The non-statutory UD fee is returned for admin review, not auto-billed (§5.3: must not be collected for services not "performed or otherwise properly chargeable"; **D-10**) | statutory billable $10.00 / $0.00 | n/a (completion step, Phase 2 invoicing) |

Related tests covered by the examples below: 3, 4, 11, 12, 13, 14, 15 (M2/M5 list).

---

## 8. Additional worked examples (arithmetic double-checked)

All examples use `S1` defaults unless noted. Each one was checked with an independent integer script.

### 8.1 Mobile travel
| Case | Round trip | Mileage | Travel (C) |
|---|---|---|---|
| M1 | 20.0 mi (2000) | 2000 × 76 / 100 = 1,520¢ | 4,500 + 1,520 = **$60.20** |
| M2 | 20.3 mi (2030) | 2030 × 76 = 154,280 → 1,542.8¢ → 1,543¢ | **$60.43** |
| M3 | legs 16,093 m + 16,254 m = 32,347 m = 20.0995 mi → 20.10 (2010) | 2010 × 76 = 152,760 → 1,527.6¢ → 1,528¢ | **$60.28** |
| M4 | 37.4 mi (3740) | 3740 × 76 = 284,240 → 2,842.4¢ → 2,842¢ | **$73.42** |
| M5 | 2.0 mi (200; customer's home, very close) | 152¢ | **$46.52** (never auto-converted to meetup $20) |
| M6 | routes unavailable | — | C travel **pending**; with 1 ack: known total **$5.00**, provisional `travel_route_unavailable` |

### 8.2 Meetup tier boundaries (round-trip miles, stored ×100, inclusive upper bounds)
| Round trip | Tier | Travel (C) |
|---|---|---|
| 0.8 mi | 0–3.3 | $20.00 |
| **3.3** mi (exactly) | 0–3.3 | **$20.00** |
| 3.31 mi (just over, smallest step) | >3.3–6.6 | $30.00 |
| 3.4 mi | >3.3–6.6 | $30.00 |
| **6.6** mi (exactly) | >3.3–6.6 | **$30.00** |
| 6.61 mi (just over) | >6.6–9.9 | $40.00 |
| 6.7 mi | >6.6–9.9 | $40.00 |
| **9.9** mi (exactly) | >6.6–9.9 | **$40.00** |
| 9.91 mi (just over) | >9.9 | $45.00 + 991 × 76 / 100 = 753.16¢ → 753¢ → **$52.53** |
| 10.0 mi | >9.9 | $45.00 + 1000 × 76 / 100 = $7.60 → **$52.60** |
| 14.2 mi | >9.9 | $45.00 + $10.79 → **$55.79** |
| raw 5,318 m (3.3045 mi) | rounds to 3.30 | $20.00 |
| raw 5,319 m (3.3051 mi) | rounds to 3.31 | $30.00 |
| raw 15,940 m (9.9047 mi) | rounds to 9.90 | $40.00 |
| raw 15,941 m (9.9053 mi) | rounds to 9.91 | $52.53 |

Note the cliff from $40.00 at 9.90 mi to $52.53 at 9.91 mi. This follows directly from the spec formula, so it is not a bug. D-2 is decided; John is flagging the jump to the owner.

### 8.3 Ultimate Detailing coordination fee
| Case | Lines | Total |
|---|---|---|
| UD1 default (test 11) | A ack $5.00 · C UD $20.00 | **$25.00** |
| UD2 reduced to $10 (tests 13/14) | A $5.00 · C UD $20.00 · E reduction −$10.00 (adjusts `ud_coord`, reason) | **$15.00** |
| UD3 waived (test 13) | A $5.00 · C UD $20.00 · E waiver −$20.00 | **$5.00** |
| UD4 global change after acceptance (tests 12/15) | v1 accepted under S1 (UD $20) = $25.00. Admin saves S2 with UD $25.00. **v1 still shows $25.00**: stored lines, `pricing_settings_version_id = S1`. A new UD quote with 1 ack under S2: A $5.00 + C $25.00 | v1 **$25.00** unchanged; new **$30.00** |
| UD5 with printing 8×2 | A $5.00 · C $20.00 · D $4.00 | **$29.00** |
| UD6 reduce to $10 **after** acceptance (D-5) | v1 accepted $25.00 → v2: A $5.00 · C $20.00 · E −$10.00. Decrease-only: no re-acceptance, customer notified, v1 superseded when v2 is issued | **$15.00** |
| UD7 add printing 8×1 after acceptance | v1 $25.00 → v2 adds D $2.00 → material (increase + added service), re-acceptance required | **$27.00** |

### 8.4 Statutory and RON
| Case | Lines | Total |
|---|---|---|
| S1 acknowledgment, 3 individuals, one certificate | $5.00 + $2.00 + $2.00 | **$9.00** |
| S2 acknowledgment, 2 certificates × 1 individual | $5.00 + $5.00 | **$10.00** |
| S3 oath to 2 individuals + witnessing 3 signatures | 2 × $5.00 + 3 × $5.00 | **$25.00** |
| S4 protest, 4 pages | 4 × $3.00 | **$12.00** |
| S5 legally required no-charge act | A line $0.00 with `no_charge_reason` | $0.00 |
| R1 RON 1 ack, 1 signer (§5.4 example) | A $5.00 + B $20.00 | **$25.00** |
| R2 RON e-fee configured lower, e.g. $15.00 | A $5.00 + B $15.00 | $20.00 |
| R3 RON ack certificate with 3 individuals (D-7: 1 act) | A $5.00 + $2.00 + $2.00 · B 1 × $20.00 | **$29.00** |
| R4 RON witnessing, 3 signatures (D-7: 3 acts) | A 3 × $5.00 · B 3 × $20.00 | **$75.00** |
| R5 RON 2 documents, 1 signer, 1 ack certificate each (D-7: 2 acts, counted per act; it matches the document count only by coincidence) | A 2 × $5.00 · B 2 × $20.00 | **$50.00** |
| R6 R1 with the admin overriding the e-fee to $10.00 (reason recorded) | A $5.00 · B $10.00 | **$15.00** |
| R7 R1 with the admin overriding the e-fee to $25.00 | rejected `ELECTRONIC_FEE_CAP_EXCEEDED` (2500 > 2000) | n/a |

### 8.5 Printing
| Case | Calc | D |
|---|---|---|
| P1 8 pages × 2 copies | 8 × 2 × 25 = 400¢ | **$4.00** |
| P2 8 pages × 1 copy | 8 × 1 × 25 = 200¢ | **$2.00** |
| P3 "No printing needed" | — | no line |
| P4 printing selected, page count unknown | — | D pending, `printing_quantity_unknown`, provisional |

### 8.6 Provisional cases
| Case | Inputs | Lines | Known total | Pending |
|---|---|---|---|---|
| N1 Not Sure act | UD; acts `not_sure` | A pending · C UD $20.00 | **$20.00** | `act_type_unknown`; flag `act_not_sure` |
| N2 Shipping, no rate | mobile 20.0 mi; 1 ack; shipping requested | A $5.00 · C $45.00 + $15.20 · D shipping pending | **$65.20** | `shipping_rate_pending` |
| N2→v2 | Admin enters actual carrier rate `X` cents (from the carrier, never guessed) | as N2 + D shipping X | **$65.20 + X** | none; new version, needs acceptance |
| N3 Routes down | mobile; 1 ack | A $5.00 · C travel pending | **$5.00** | `travel_route_unavailable` |

### 8.7 Cap enforcement (test 25)
| Attempt | Result |
|---|---|
| Override ack additional individual to $3.00 | `STATUTORY_CAP_EXCEEDED` (300 > 200). Nothing persisted. |
| Override witnessing to $5.00 | OK (= cap) |
| Override oath to $4.00 with reason "discount" | OK (A $4.00). Alternatively, an E −$1.00 line. Both stay ≤ cap. |
| Settings save `ron_electronic_fee_per_act_cents = 2500` | `INVALID_SETTINGS` / `ELECTRONIC_FEE_CAP_EXCEEDED` |
| E adjustment −$6.00 on a $5.00 A line | `ADJUSTMENT_EXCEEDS_LINE` (a line cannot go below $0) |

### 8.8 Waiting time (admin-recorded only)
| Case | Calc | C |
|---|---|---|
| 25 min recorded, charge approved | (25 − 10) × 100 = 1,500¢ | $15.00 |
| 8 min recorded | max(0, 8 − 10) = 0 | no charge (tracked) |
| 25 min recorded, not approved | — | no line; waiting tracked at $0 |

---

## 9. Open decisions and assumptions

| # | Decision / assumption | Proposed default / decision | Owner / status |
|---|---|---|---|
| D-1 | Category F = Estimated Total per §13.1, not a line category. Pending items keep their natural category with `is_pending`. Should `amount_cents` for pending lines be NULL or 0 + flag? | CHECK A–E; `amount_cents` NULL when pending | Backend Lead |
| D-2 | Mileage rounding: sum the round-trip legs in meters → round **once, half-up, to 0.01 mi** (Backend `_miles_x100`) → use that value for both tier selection and the charge; cents half-up. The $40.00 → $52.53 jump at 9.90/9.91 mi follows from the spec. | Approved as proposed. John is flagging the jump to the owner. | **DECIDED** (by John, 2026-11-21) |
| D-3 | Round trip = outbound route + return route (two Routes API legs) vs 2 × one-way. | Two legs (actual driving) | John / Integrations |
| D-4 | A revision re-prices with the **superseded version's** settings unless the admin explicitly chooses current settings. | Keep old snapshot | John |
| D-5 | Which revisions need renewed acceptance? | A revision that **only lowers the price** (reduction or waiver) skips re-acceptance, but is still logged as a new version and the customer is notified. **Any increase, or any scope, location, date or service change, requires re-acceptance.** See `RevisionPayload.requires_reacceptance` / `customer_notification_required` and the §6 table. | **DECIDED** (by John, 2026-11-21) |
| D-6 | §8 says group triggers "flag" the quote. The plan also makes them provisional. | Flag + provisional | John |
| D-7 | RON e-fee counting | **One e-fee per qualifying electronic notarial act, using the same act units as the statutory line**, not per document or signer: per ack certificate, per individual for oath/verification, per signature for witnessing, per copy for certified copy. The admin can override within the $20 cap. *Residual note for John:* for protests, the statutory unit is the page (a fee measure), so the spec counts one act per protest, not per page. Confirm. | **DECIDED** (by John, 2026-11-21) Protest: **one e-fee per protest, not per page** (decided by John 2026-11-21, conservative reading because the e-fee is per act). **Flagged for counsel review.** |
| D-8 | RON platform charges go in category D (an optional/pass-through service), not B (regulated). | D | John |
| D-9 | Waiting time goes in category C (appointment coordination). Whole minutes, floor. Admin-only. | C, floor minutes | John |
| D-10 | Coordination/travel fees when an appointment is incomplete: the engine returns them for admin decision and never auto-bills. | admin decides | John + counsel |
| D-11 | Immutability and supersede timing | The trigger allows only `accepted → superseded` on accepted rows. **Material:** v1 is superseded when v2 gets its own acceptance row (a declined v2 → `withdrawn`, v1 stays effective). **Decrease-only:** v2 is inserted as `accepted` (basis `prior_acceptance_decrease_only`, `relies_on_acceptance_id`), and v1 is superseded in the same transaction when v2 is issued. The Backend Lead needs to add `acceptance_basis` / `relies_on_acceptance_id` (or equivalent). | **DECIDED** (by John, 2026-11-21); Backend Lead to implement |
| D-12 | Scanning and waiting defaults | $10.00 per scanning package and $1.00/min after 10 included minutes stay as **configurable defaults**, labeled **'proposed'** in the settings UI until the owner confirms (`field_hints[...].is_proposed = true`). | **DECIDED** (by John, 2026-11-21); owner to confirm |
| D-13 | Mileage rate stored as integer cents per mile. A sub-cent rate (e.g. $0.755) can't be represented. | integer ¢/mi | John |
| D-14 | Quantity for mileage lines is stored in `mile_x100` units, so `amount ≠ quantity × unit_rate`. Needs `quantity_unit` (or a REAL quantity) in `quote_line_items`. | add `quantity_unit` | Backend Lead |
| D-15 | Adjustment references use `line_key` within one version. Persist `adjusts_line_key` (or map to `adjusts_line_item_id` after insert). | `adjusts_line_key` TEXT | Backend Lead |
| D-16 | Subtotal column names proposed: `subtotal_statutory_cents`, `subtotal_electronic_cents`, `subtotal_travel_coordination_cents`, `subtotal_optional_services_cents`, `subtotal_discounts_cents`. | as listed | Backend Lead |
| D-18 | Rounding of percent discount presets (`percent_bps`) to whole cents. | floor to the cent, never below $0 per line | John |
| D-17 | RON e-fee default | **$20.00 (2000 cents) per qualifying act, configurable**, pending owner confirmation (`is_proposed = true`). | **DECIDED** (by John, 2026-11-21); owner to confirm |

---

## 10. Spec vs plan discrepancies (spec wins)

1. **Category F.** The plan's data model lists categories A–E for line items. Spec §13.1 defines F as "Estimated Total". There is no conflict once F is treated as the total row. My earlier proposal to make F "pending/pass-through" is withdrawn.
2. **Meetup distance basis.** The plan says "Use actual driving distance, not straight-line", without saying one-way or round-trip. Spec §5.2's table header is **"Round-Trip Driving Distance"**. Tiers are therefore compared on round-trip miles.
3. **Printing example.** The plan says "Example in the tests: 8 pages × 2 copies = $4.00". §23 test 23 contains no numeric example, only "pages multiplied by copies multiplied by $0.25". The 8×2 / 8×1 cases here are illustrative.
4. **Group triggers.** The plan lists §8 triggers as making a quote provisional. The spec says "Automatically flag" and gives "an immediate preliminary quote for known charges". This is kept as flag + provisional (D-6).
5. **Test mapping.** All tests 20–27 and 32–34 are now confirmed verbatim from §23. Test 34 is a completion/billing rule (§8 "Never charge statutory notarial fees for acts that were not performed") rather than a quote-time rule. Plan M7 lists it with the admin tools.
6. All rates checked (mobile $45 + $0.76, meetup tiers, $20 UD, the §6 schedule, $20 e-fee max, $0.25 printing, $10 scanning, 10 min + $1/min waiting, shipping pending). **No numeric discrepancies** between the plan and spec §5–7.

---

## 11. Backend name check (against `/workspace/notary-backend/`, read 2026-11-21 ~1:40 AM ET)

Present at check time: `migrations/0001_core_customers_auth.sql` and `migrations/0002_services_pricing.sql`. `seeds/` and `tests/` were empty. **No SCHEMA.md, no openapi.yaml, and no quote tables yet** (`quotes`, `quote_versions`, `quote_line_items` and `quote_acceptances` were not in any migration). This spec has been aligned to 0001/0002:

| Topic | Backend | This spec (now) | Status |
|---|---|---|---|
| Distance unit | `*_miles_x100` (hundredths) | was tenths; **changed to `_miles_x100`** | aligned |
| Settings columns | `mobile_base_travel_cents`, `mileage_rate_cents_per_mile`, `meetup_over_tiers_base_cents`, `meetup_over_tiers_rate_cents_per_mile`, `ud_coordination_fee_cents`, `printing_per_page_per_copy_cents`, `scanning_package_cents`, `waiting_included_minutes`, `waiting_per_minute_cents`, `ron_electronic_fee_per_act_cents`, `review_signer_threshold`, `statutory_fee_schedule_id` | same names (first draft used different ones) | aligned |
| Meetup tiers | `pricing_meetup_tiers(tier_order, max_round_trip_miles_x100, fee_cents)` | same | aligned |
| Service codes | `mobile`, `public_meetup`, `ultimate_detailing`, `ron` | was `meetup`; **changed to `public_meetup`** | aligned |
| Statutory act codes | `acknowledgment_first_individual`, `acknowledgment_additional_individual`, `oath_affirmation`, `verification_on_oath`, `witness_signature`, `certified_copy`, `protest_negotiable_instrument`, `electronic_notarial_additional` (rows with `max_fee_cents`) | `StatutoryActCode` uses these. The `ActEntry.act_type` input uses `acknowledgment` (one entry → first + additional lines) plus the other codes. | aligned |
| Statutory charged rate | only maxima exist; no separate charged-rate column | first draft had `statutory_rates`; **dropped**. Charge defaults to max; reductions via override ≤ max or an E line. | aligned |
| NULL rate = not configured | engine marks component pending | added as engine rule 10 | aligned |
| **Category naming** | `pricing_discount_presets.applies_to_category IN ('statutory','electronic','travel_coordination','printing_optional')` (words) | line items use letters `'A'..'E'` (§13.1) | **MISMATCH**: pick one. Suggest letters on `quote_line_items.category` with a fixed map A=statutory, B=electronic, C=travel_coordination, D=printing_optional, E=discount, or use the words everywhere. |
| Percent discounts | `kind fixed/percent`, `percent_bps` | needs a cent-rounding rule | **OPEN**: D-18 |
| Optional services | `pricing_optional_services(code, unit, rate_cents)`, `individually_quoted` ⇒ NULL rate | shipping = `individually_quoted` → pending | aligned |
| RON platform | `ron_platform_fee_note` TEXT only | input `ron.platform_charge` status; amount entered per quote | aligned (no settings rate) |
| `quote_line_items` e-fee CHECK | 0002 comment says e-fee ≤ max is also enforced by a `quote_line_items` CHECK | table not present yet | **verify** when the quote migration lands |
| Quote tables | not yet in migrations | names from the relayed conventions (§6) | **pending**: re-check D-1, D-11, D-14, D-15, D-16 and storage of `pending_components` / `review_flags` / `assumptions` (JSON TEXT?) |
| `OPEN_QUESTIONS.md` | referenced by 0001 (Q-AUTH-1) | not present in the folder | n/a |
| Proposed-field hints (D-12/D-17) | no column in `pricing_settings_versions` | `field_hints` (`is_proposed`, `label`) | **NEW**: needs a column (e.g. `field_hints_json` TEXT) or a child table; must be included in the frozen-version trigger |
| Decrease-only acceptance basis (D-5/D-11) | quote tables not yet present | `acceptance_basis`, `relies_on_acceptance_id`, customer-notification record | **NEW**: Backend Lead to add |

/**
 * Quote engine contract. Types and pure-function signatures only.
 * The quote engineer owns the implementation. Maps I/O stays outside this package;
 * route output arrives as RouteInput.
 * Source: docs/quote-engine/RULES_SPEC.md §3–§4.
 */

export type Cents = number;
export type MilesX100 = number;
export type Ulid = string;
export type Category = 'A' | 'B' | 'C' | 'D' | 'E';

export type ServiceType = 'mobile' | 'public_meetup' | 'ultimate_detailing' | 'ron';

export type StatutoryActCode =
  | 'acknowledgment_first_individual'
  | 'acknowledgment_additional_individual'
  | 'oath_affirmation'
  | 'verification_on_oath'
  | 'witness_signature'
  | 'certified_copy'
  | 'protest_negotiable_instrument'
  | 'electronic_notarial_additional';

export interface StatutoryFeeSchedule {
  id: Ulid;
  version_label: string;
  max_fee_cents: Record<StatutoryActCode, Cents>;
}

export interface MeetupTier {
  tier_order: number;
  max_round_trip_miles_x100: MilesX100;
  fee_cents: Cents;
}

export type PricingSettingField =
  | 'mobile_base_travel_cents'
  | 'mileage_rate_cents_per_mile'
  | 'meetup_over_tiers_base_cents'
  | 'meetup_over_tiers_rate_cents_per_mile'
  | 'ud_coordination_fee_cents'
  | 'printing_per_page_per_copy_cents'
  | 'scanning_package_cents'
  | 'waiting_included_minutes'
  | 'waiting_per_minute_cents'
  | 'ron_electronic_fee_per_act_cents'
  | 'review_signer_threshold';

export interface PricingFieldHint {
  is_proposed: boolean;
  label?: string;
  source_ref?: string;
}

export interface PricingSettingsVersion {
  id: Ulid;
  version_number: number;
  statutory_fee_schedule_id: Ulid;
  statutory_schedule: StatutoryFeeSchedule;
  mobile_base_travel_cents: Cents | null;
  mileage_rate_cents_per_mile: Cents | null;
  meetup_tiers: MeetupTier[];
  meetup_over_tiers_base_cents: Cents | null;
  meetup_over_tiers_rate_cents_per_mile: Cents | null;
  ud_coordination_fee_cents: Cents | null;
  printing_per_page_per_copy_cents: Cents | null;
  scanning_package_cents: Cents | null;
  waiting_included_minutes: number | null;
  waiting_per_minute_cents: Cents | null;
  ron_electronic_fee_per_act_cents: Cents | null;
  review_signer_threshold: number | null;
  optional_services: {
    code: string;
    display_name: string;
    unit: 'flat' | 'per_unit' | 'per_minute' | 'individually_quoted';
    rate_cents: Cents | null;
  }[];
  discount_presets: {
    code: string;
    kind: 'fixed' | 'percent';
    amount_cents: Cents | null;
    percent_bps: number | null;
    applies_to_category:
      'statutory' | 'electronic' | 'travel_coordination' | 'printing_optional' | null;
  }[];
  field_hints: Partial<Record<PricingSettingField, PricingFieldHint>>;
}

export type RouteInput =
  | { status: 'ok'; outbound_meters: number; return_meters: number }
  | { status: 'admin_corrected'; round_trip_miles_x100: MilesX100; reason: string }
  | { status: 'unavailable' };

export type Qty = number | null;

export type ActEntry =
  | {
      act_type: 'acknowledgment';
      document_ref?: string;
      certificates: { individuals: Qty }[] | null;
      electronic?: boolean;
      no_charge_reason?: string;
    }
  | {
      act_type: 'oath_affirmation' | 'verification_on_oath';
      document_ref?: string;
      individuals: Qty;
      electronic?: boolean;
      no_charge_reason?: string;
    }
  | {
      act_type: 'witness_signature';
      document_ref?: string;
      signatures: Qty;
      electronic?: boolean;
      no_charge_reason?: string;
    }
  | {
      act_type: 'certified_copy';
      document_ref?: string;
      copies: Qty;
      electronic?: boolean;
      no_charge_reason?: string;
    }
  | {
      act_type: 'protest_negotiable_instrument';
      document_ref?: string;
      pages: Qty;
      electronic?: boolean;
      no_charge_reason?: string;
    };

export type ActsInput =
  { kind: 'known'; acts: ActEntry[] } | { kind: 'not_sure'; description?: string };

export interface AdminEdits {
  rate_overrides?: { line_key: string; unit_rate_cents: Cents; reason: string }[];
  adjustments?: {
    adjusts_line_key: string;
    amount_cents: Cents;
    kind: 'discount' | 'waiver' | 'reduction';
    reason: string;
  }[];
  added_services?: {
    code: string;
    description: string;
    category: 'C' | 'D';
    quantity: number;
    unit_rate_cents: Cents;
    reason: string;
  }[];
  removed_line_keys?: { line_key: string; reason: string }[];
}

export interface QuoteInput {
  service_type: ServiceType;
  route?: RouteInput;
  acts: ActsInput;
  documents_count: Qty;
  signers_expected: Qty;
  attendees_expected?: Qty;
  printing?: { jobs: { pages: Qty; copies: Qty }[] } | null;
  scanning_packages?: number;
  shipping?: {
    requested: true;
    destination: string;
    carrier?: string;
    service_level?: string;
    actual_rate_cents?: Cents;
  } | null;
  ron?: {
    platform_charge:
      { status: 'none' } | { status: 'known'; amount_cents: Cents } | { status: 'unknown' };
  };
  waiting?: { minutes: number; admin_approved_charge: boolean; reason: string } | null;
  review_signals?: {
    described_as_group_signing?: boolean;
    document_requirements_unclear?: boolean;
    payer_unidentified?: boolean;
    signer_readiness_uncertain?: boolean;
    witness_arrangements_incomplete?: boolean;
  };
  admin?: AdminEdits;
}

export interface QuoteLineItem {
  line_key: string;
  sort_order: number;
  category: Category;
  code: string;
  description: string;
  quantity: number | null;
  quantity_unit:
    | 'each'
    | 'individual'
    | 'signature'
    | 'copy'
    | 'page'
    | 'page_copy'
    | 'mile_x100'
    | 'act'
    | 'package'
    | 'minute';
  unit_rate_cents: Cents | null;
  amount_cents: Cents | null;
  is_pending: boolean;
  adjusts_line_key?: string;
  statutory_act_code?: StatutoryActCode;
  statutory_cap_cents?: Cents;
  reason?: string;
}

export interface Subtotals {
  subtotal_statutory_cents: Cents;
  subtotal_electronic_cents: Cents;
  subtotal_travel_coordination_cents: Cents;
  subtotal_optional_services_cents: Cents;
  subtotal_discounts_cents: Cents;
}

export type PendingCode =
  | 'act_type_unknown'
  | 'act_quantity_unknown'
  | 'travel_route_unavailable'
  | 'ron_platform_charge_unknown'
  | 'ron_act_details_unknown'
  | 'shipping_rate_pending'
  | 'printing_quantity_unknown'
  | 'acts_not_reliably_calculable';

export interface PendingComponent {
  code: PendingCode;
  category: Category;
  line_key?: string;
  message: string;
}

export type ReviewFlag =
  | 'act_not_sure'
  | 'signers_over_threshold'
  | 'group_signing'
  | 'many_attendees'
  | 'document_requirements_unclear'
  | 'payer_unidentified'
  | 'signer_readiness_uncertain'
  | 'witness_arrangements_incomplete'
  | 'acts_not_reliably_calculable'
  | 'travel_pending_review';

export interface QuoteResult {
  line_items: QuoteLineItem[];
  subtotals: Subtotals;
  total_cents: Cents;
  is_provisional: boolean;
  pending_components: PendingComponent[];
  review_flags: ReviewFlag[];
  assumptions: string[];
  pricing_settings_version_id: Ulid;
  statutory_schedule_id: Ulid;
}

export type EngineError =
  | { code: 'STATUTORY_CAP_EXCEEDED'; line_key: string; attempted_cents: Cents; cap_cents: Cents }
  | { code: 'ELECTRONIC_FEE_CAP_EXCEEDED'; attempted_cents: Cents; cap_cents: Cents }
  | {
      code:
        | 'ADJUSTMENT_NOT_NEGATIVE'
        | 'ADJUSTMENT_EXCEEDS_LINE'
        | 'UNKNOWN_LINE_KEY'
        | 'REASON_REQUIRED'
        | 'ROUTE_REQUIRED'
        | 'INVALID_QUANTITY'
        | 'INVALID_SETTINGS';
      detail: string;
    };

export type Result<T> = { ok: true; value: T } | { ok: false; errors: EngineError[] };

export declare function computeQuote(
  input: QuoteInput,
  settings: PricingSettingsVersion,
): Result<QuoteResult>;

export declare function validatePricingSettings(
  s: PricingSettingsVersion,
): Result<PricingSettingsVersion>;

export declare function roundTripMilesX100FromMeters(
  outbound_m: number,
  return_m: number,
): MilesX100;

export declare function mileageCents(t: MilesX100, rate_cents_per_mile: Cents): Cents;

export declare function mobileTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] };

export declare function meetupTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] };

export declare function udCoordinationLine(s: PricingSettingsVersion): QuoteLineItem;

export declare function waitingTimeLine(
  w: NonNullable<QuoteInput['waiting']>,
  s: PricingSettingsVersion,
): QuoteLineItem | null;

export declare function statutoryLines(
  acts: ActsInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] };

export declare function electronicFeeLines(
  acts: ActsInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] };

export declare function qualifyingElectronicActCount(act: ActEntry): number | null;

export declare function printingLine(
  p: NonNullable<QuoteInput['printing']>,
  s: PricingSettingsVersion,
): { line: QuoteLineItem | null; pending: PendingComponent[] };

export declare function scanningLine(
  packages: number,
  s: PricingSettingsVersion,
): QuoteLineItem | null;

export declare function shippingLine(sh: NonNullable<QuoteInput['shipping']>): {
  line: QuoteLineItem;
  pending: PendingComponent[];
};

export declare function ronPlatformLine(r: NonNullable<QuoteInput['ron']>): {
  line: QuoteLineItem | null;
  pending: PendingComponent[];
};

export declare function applyAdminEdits(
  lines: QuoteLineItem[],
  edits: AdminEdits,
  s: PricingSettingsVersion,
): Result<QuoteLineItem[]>;

export declare function enforceStatutoryCaps(
  lines: QuoteLineItem[],
  schedule: StatutoryFeeSchedule,
): EngineError[];

export declare function detectReviewFlags(
  input: QuoteInput,
  s: PricingSettingsVersion,
): ReviewFlag[];

export declare function summarize(lines: QuoteLineItem[]): {
  subtotals: Subtotals;
  total_cents: Cents;
};

export interface VersionSnapshot {
  id: Ulid;
  quote_id: Ulid;
  version_number: number;
  status: 'draft' | 'sent' | 'accepted' | 'superseded' | 'withdrawn';
  pricing_settings_version_id: Ulid;
  input: QuoteInput;
  result: QuoteResult;
}

export interface LineDiff {
  line_key: string;
  change: 'added' | 'removed' | 'changed';
  before?: Pick<QuoteLineItem, 'quantity' | 'unit_rate_cents' | 'amount_cents' | 'is_pending'>;
  after?: Pick<QuoteLineItem, 'quantity' | 'unit_rate_cents' | 'amount_cents' | 'is_pending'>;
}

export type RevisionClass = 'decrease_only' | 'material';

export interface RevisionContext {
  location_ref: string | null;
  appointment_at: string | null;
}

export interface RevisionPayload {
  quote_id: Ulid;
  version_number: number;
  supersedes_version_id: Ulid;
  pricing_settings_version_id: Ulid;
  result: QuoteResult;
  revision_reason: string;
  previous_total_cents: Cents;
  revised_total_cents: Cents;
  diff: LineDiff[];
  revision_class: RevisionClass;
  requires_reacceptance: boolean;
  customer_notification_required: boolean;
  initial_status: 'sent' | 'accepted';
  acceptance_basis: 'own_acceptance_required' | 'prior_acceptance_decrease_only';
  relies_on_acceptance_id?: Ulid;
  supersede_previous_on: 'this_version_accepted' | 'this_version_issued';
}

export declare function classifyRevision(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  next: QuoteResult,
  nextInput: QuoteInput,
  nextCtx: RevisionContext,
): RevisionClass;

export declare function reviseQuote(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  newInput: QuoteInput,
  newCtx: RevisionContext,
  settings: PricingSettingsVersion,
  reason: string,
): Result<RevisionPayload>;

export declare function diffLines(before: QuoteLineItem[], after: QuoteLineItem[]): LineDiff[];

export declare function billableStatutoryLines(
  performed: ActEntry[],
  s: PricingSettingsVersion,
  acceptedVersion: VersionSnapshot,
): Result<QuoteLineItem[]>;

/**
 * Quote-engine types. Money is integer cents. Distance is integer hundredths of a mile.
 * The engine never reads a clock, a random source, or the network.
 *
 * A few names follow the D1 schema rather than RULES_SPEC wording. Those are listed in the
 * package README: acceptance basis values, statutory_fee_schedule_id, is_material, declined,
 * discount category letters, flat quantity unit, and rate_not_configured.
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

export interface OptionalServiceRate {
  code: string;
  display_name: string;
  unit: 'flat' | 'per_unit' | 'per_minute' | 'individually_quoted';
  rate_cents: Cents | null;
}

export interface DiscountPreset {
  code: string;
  kind: 'fixed' | 'percent';
  amount_cents: Cents | null;
  percent_bps: number | null;
  /** Schema letters. NULL applies to the whole quote. RULES_SPEC used words. */
  applies_to_category: 'A' | 'B' | 'C' | 'D' | null;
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
  optional_services: OptionalServiceRate[];
  discount_presets: DiscountPreset[];
  /** Ignored when pricing. A true is_proposed flag never changes a cent. */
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
    /** Negative cents. Zero and positive values are rejected. */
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
    /** Admin-entered carrier rate only. Omitted means the rate is still unknown. */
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

export type QuantityUnit =
  | 'each'
  | 'individual'
  | 'signature'
  | 'copy'
  | 'page'
  | 'page_copy'
  | 'mile_x100'
  | 'act'
  | 'package'
  | 'minute'
  | 'flat';

export interface QuoteLineItem {
  line_key: string;
  sort_order: number;
  category: Category;
  code: string;
  description: string;
  quantity: number | null;
  quantity_unit: QuantityUnit;
  unit_rate_cents: Cents | null;
  /** Null if and only if is_pending is true. */
  amount_cents: Cents | null;
  is_pending: boolean;
  /** Copied onto quote_line_items.pending_reason. Set only on pending lines. */
  pending_reason?: string;
  adjusts_line_key?: string;
  statutory_act_code?: StatutoryActCode;
  statutory_cap_cents?: Cents;
  /** Legally required no-charge statutory act. Schema requires a reason and a $0 amount. */
  is_no_charge: boolean;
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
  | 'acts_not_reliably_calculable'
  /** Settings rate is NULL. RULES_SPEC rule 10. Not a separate code in the draft union. */
  | 'rate_not_configured';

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
  /** Category F. Sum of known lines only. Never a stored line. */
  total_cents: Cents;
  is_provisional: boolean;
  pending_components: PendingComponent[];
  review_flags: ReviewFlag[];
  assumptions: string[];
  pricing_settings_version_id: Ulid;
  /** Schema column. RULES_SPEC called this statutory_schedule_id. */
  statutory_fee_schedule_id: Ulid;
}

export type EngineError =
  | {
      code: 'STATUTORY_CAP_EXCEEDED';
      line_key: string;
      attempted_cents: Cents;
      cap_cents: Cents;
    }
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

export interface VersionSnapshot {
  id: Ulid;
  quote_id: Ulid;
  version_number: number;
  /** Schema also has declined. */
  status: 'draft' | 'sent' | 'accepted' | 'declined' | 'superseded' | 'withdrawn';
  pricing_settings_version_id: Ulid;
  input: QuoteInput;
  result: QuoteResult;
  /**
   * quote_acceptances.id this version rests on: its own row, or the prior acceptance a
   * decrease-only version relied on. The engine has no database, so the API supplies it.
   */
  acceptance_id?: Ulid;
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
  /** Schema column. True when revision_class is material. */
  is_material: boolean;
  requires_reacceptance: boolean;
  customer_notification_required: boolean;
  /**
   * Status after the API's acceptance batch. The database inserts every version as draft
   * first; this is the status that batch ends on.
   */
  initial_status: 'sent' | 'accepted';
  /**
   * Schema values. Null on a material revision while it is still `sent` (the basis becomes
   * own_acceptance only when that version gets its own acceptance row). Decrease-only is
   * decrease_only_prior_acceptance. RULES_SPEC used own_acceptance_required and
   * prior_acceptance_decrease_only.
   */
  acceptance_basis: 'own_acceptance' | 'decrease_only_prior_acceptance' | null;
  relies_on_acceptance_id?: Ulid;
  supersede_previous_on: 'this_version_accepted' | 'this_version_issued';
}

/** Stored on quote_versions.engine_version by the API. Not a price. */
export const QUOTE_ENGINE_VERSION = '1';

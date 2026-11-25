-- 0002_services_pricing.sql
-- Service types, versioned pricing settings (rate card), versioned PA statutory fee schedule,
-- optional-service rates, discount presets, agreement versions.
-- Spec refs: §4.1 Step 1, §5 (all), §6, §7, §13.3, §14, §21.
-- NO PRICES ARE INSERTED HERE. Defaults quoted in spec v1.2 live in seeds/ as DRAFT rows
-- that the owner must review and activate (spec footer: fees must be validated before production).

-- D1 enforces foreign keys by default (no PRAGMA needed; PRAGMA foreign_keys is not used in D1 migrations).

-- ---------------------------------------------------------------------------
-- Service types (§4.1 Step 1, §2.1). Codes are fixed enums the quote engine switches on;
-- display names/descriptions are editable.
-- ---------------------------------------------------------------------------
CREATE TABLE service_types (
  code               TEXT PRIMARY KEY CHECK (code IN ('mobile','public_meetup','ultimate_detailing','ron')),
  display_name       TEXT NOT NULL,
  public_description TEXT,
  is_primary         INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),  -- §2.1 Mobile is primary advertised
  sort_order         INTEGER NOT NULL DEFAULT 0,
  is_active          INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  location_id        TEXT REFERENCES locations(id),   -- set for ultimate_detailing (special_meeting location)
  updated_at         TEXT NOT NULL
);
CREATE UNIQUE INDEX service_types_one_primary ON service_types(is_primary) WHERE is_primary = 1;

-- ---------------------------------------------------------------------------
-- PA statutory fee schedule (§6). Versioned; immutable once locked.
-- Values are MAXIMA. Server enforces quote/invoice statutory unit rates <= max (§6 Legal Safeguards).
-- ---------------------------------------------------------------------------
CREATE TABLE statutory_fee_schedules (
  id               TEXT PRIMARY KEY,
  version_label    TEXT NOT NULL UNIQUE,
  source_citation  TEXT NOT NULL,     -- e.g. '57 Pa.C.S. § 329.1; 4 Pa. Code § 167.3 (per spec v1.2 §6)'
  effective_from   TEXT NOT NULL,
  locked_at        TEXT,              -- NULL = draft (editable); set = immutable
  created_at       TEXT NOT NULL,
  created_by       TEXT REFERENCES admin_users(id),
  notes            TEXT
);
CREATE TRIGGER statutory_fee_schedules_locked_update BEFORE UPDATE ON statutory_fee_schedules
WHEN OLD.locked_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'statutory_fee_schedules: locked schedule is immutable'); END;
CREATE TRIGGER statutory_fee_schedules_locked_delete BEFORE DELETE ON statutory_fee_schedules
WHEN OLD.locked_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'statutory_fee_schedules: locked schedule cannot be deleted'); END;

CREATE TABLE statutory_fee_items (
  id                 TEXT PRIMARY KEY,
  schedule_id        TEXT NOT NULL REFERENCES statutory_fee_schedules(id),
  act_code           TEXT NOT NULL CHECK (act_code IN (
                        'acknowledgment_first_individual',
                        'acknowledgment_additional_individual',
                        'oath_affirmation',
                        'verification_on_oath',
                        'witness_signature',
                        'certified_copy',
                        'protest_negotiable_instrument',
                        'electronic_notarial_additional')),
  description        TEXT NOT NULL,
  unit               TEXT NOT NULL CHECK (unit IN ('per_certificate','per_additional_individual','per_individual','per_signature','per_copy','per_page','per_act')),
  max_fee_cents      INTEGER NOT NULL CHECK (max_fee_cents >= 0),
  UNIQUE (schedule_id, act_code)
);
CREATE TRIGGER statutory_fee_items_locked_ins BEFORE INSERT ON statutory_fee_items
WHEN (SELECT locked_at FROM statutory_fee_schedules WHERE id = NEW.schedule_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'statutory_fee_items: schedule is locked'); END;
CREATE TRIGGER statutory_fee_items_locked_upd BEFORE UPDATE ON statutory_fee_items
WHEN (SELECT locked_at FROM statutory_fee_schedules WHERE id = OLD.schedule_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'statutory_fee_items: schedule is locked'); END;
CREATE TRIGGER statutory_fee_items_locked_del BEFORE DELETE ON statutory_fee_items
WHEN (SELECT locked_at FROM statutory_fee_schedules WHERE id = OLD.schedule_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'statutory_fee_items: schedule is locked'); END;

-- ---------------------------------------------------------------------------
-- pricing_settings_versions (§5, §7, §13.3). Rate card + pointer to statutory schedule.
-- status: draft (editable) -> active (frozen) -> retired (frozen). At most one active.
-- Global changes create a NEW version and only affect new quotes (§5.3, §13.3, test 15).
-- Rate columns are nullable: NULL means "not configured" -> engine marks component pending.
-- ---------------------------------------------------------------------------
CREATE TABLE pricing_settings_versions (
  id                                TEXT PRIMARY KEY,
  version_number                    INTEGER NOT NULL UNIQUE CHECK (version_number >= 1),
  status                            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  statutory_fee_schedule_id         TEXT NOT NULL REFERENCES statutory_fee_schedules(id),
  -- C. Travel & coordination
  mobile_base_travel_cents          INTEGER CHECK (mobile_base_travel_cents >= 0),
  mileage_rate_cents_per_mile       INTEGER CHECK (mileage_rate_cents_per_mile >= 0),   -- applied to ALL round-trip miles
  meetup_over_tiers_base_cents      INTEGER CHECK (meetup_over_tiers_base_cents >= 0),  -- base above last tier (§5.2 "> 9.9 mi")
  meetup_over_tiers_rate_cents_per_mile INTEGER CHECK (meetup_over_tiers_rate_cents_per_mile >= 0),
  ud_coordination_fee_cents         INTEGER CHECK (ud_coordination_fee_cents >= 0),     -- §5.3 never hardcoded
  -- D. Printing & optional
  printing_per_page_per_copy_cents  INTEGER CHECK (printing_per_page_per_copy_cents >= 0),
  scanning_package_cents            INTEGER CHECK (scanning_package_cents >= 0),
  waiting_included_minutes          INTEGER CHECK (waiting_included_minutes >= 0),
  waiting_per_minute_cents          INTEGER CHECK (waiting_per_minute_cents >= 0),
  -- B. Electronic notarial (RON) — configured amount must be <= schedule's electronic_notarial_additional max (engine + trigger quote_line_items_cap_B in 0003)
  ron_electronic_fee_per_act_cents  INTEGER CHECK (ron_electronic_fee_per_act_cents >= 0),
  ron_platform_fee_note             TEXT,
  -- Review triggers (§8) kept configurable
  review_signer_threshold           INTEGER CHECK (review_signer_threshold >= 0),       -- spec: "more than three"
  -- UI hints: JSON object field_name -> {"is_proposed": bool, "label": str}. Spec v1.2 marks scanning ($10)
  -- and waiting time (10 min + $1/min) as "Proposed"; RON e-fee default is not stated (only the $20 max).
  field_hints                       TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_hints) AND json_type(field_hints) = 'object'),
  notes                             TEXT,
  effective_from                    TEXT,
  created_at                        TEXT NOT NULL,
  created_by                        TEXT REFERENCES admin_users(id),
  activated_at                      TEXT,
  activated_by                      TEXT REFERENCES admin_users(id),
  retired_at                        TEXT,
  CHECK (status = 'draft' OR activated_at IS NOT NULL)
);
CREATE UNIQUE INDEX pricing_settings_one_active ON pricing_settings_versions(status) WHERE status = 'active';

-- Frozen once non-draft: only allowed change is active -> retired (+retired_at).
CREATE TRIGGER pricing_settings_versions_frozen BEFORE UPDATE ON pricing_settings_versions
WHEN OLD.status <> 'draft' AND NOT (
      OLD.status = 'active' AND NEW.status = 'retired'
  AND NEW.id = OLD.id AND NEW.version_number = OLD.version_number
  AND NEW.statutory_fee_schedule_id = OLD.statutory_fee_schedule_id
  AND NEW.mobile_base_travel_cents IS OLD.mobile_base_travel_cents
  AND NEW.mileage_rate_cents_per_mile IS OLD.mileage_rate_cents_per_mile
  AND NEW.meetup_over_tiers_base_cents IS OLD.meetup_over_tiers_base_cents
  AND NEW.meetup_over_tiers_rate_cents_per_mile IS OLD.meetup_over_tiers_rate_cents_per_mile
  AND NEW.ud_coordination_fee_cents IS OLD.ud_coordination_fee_cents
  AND NEW.printing_per_page_per_copy_cents IS OLD.printing_per_page_per_copy_cents
  AND NEW.scanning_package_cents IS OLD.scanning_package_cents
  AND NEW.waiting_included_minutes IS OLD.waiting_included_minutes
  AND NEW.waiting_per_minute_cents IS OLD.waiting_per_minute_cents
  AND NEW.ron_electronic_fee_per_act_cents IS OLD.ron_electronic_fee_per_act_cents
  AND NEW.review_signer_threshold IS OLD.review_signer_threshold
  AND NEW.field_hints IS OLD.field_hints
  AND NEW.activated_at IS OLD.activated_at)
BEGIN SELECT RAISE(ABORT, 'pricing_settings_versions: non-draft version is immutable; create a new version'); END;
-- RON e-fee cannot exceed the statutory electronic maximum of the referenced schedule.
CREATE TRIGGER pricing_settings_versions_efee_cap_ins BEFORE INSERT ON pricing_settings_versions
WHEN NEW.ron_electronic_fee_per_act_cents IS NOT NULL AND NEW.ron_electronic_fee_per_act_cents >
     COALESCE((SELECT max_fee_cents FROM statutory_fee_items WHERE schedule_id = NEW.statutory_fee_schedule_id AND act_code = 'electronic_notarial_additional'), 0)
BEGIN SELECT RAISE(ABORT, 'pricing_settings_versions: RON e-fee exceeds statutory electronic maximum'); END;
CREATE TRIGGER pricing_settings_versions_efee_cap_upd BEFORE UPDATE ON pricing_settings_versions
WHEN NEW.ron_electronic_fee_per_act_cents IS NOT NULL AND NEW.ron_electronic_fee_per_act_cents >
     COALESCE((SELECT max_fee_cents FROM statutory_fee_items WHERE schedule_id = NEW.statutory_fee_schedule_id AND act_code = 'electronic_notarial_additional'), 0)
BEGIN SELECT RAISE(ABORT, 'pricing_settings_versions: RON e-fee exceeds statutory electronic maximum'); END;
CREATE TRIGGER pricing_settings_versions_no_delete BEFORE DELETE ON pricing_settings_versions
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing_settings_versions: non-draft version cannot be deleted'); END;
-- Activating requires a locked statutory schedule.
CREATE TRIGGER pricing_settings_versions_activate_requires_locked_schedule BEFORE UPDATE OF status ON pricing_settings_versions
WHEN NEW.status = 'active' AND (SELECT locked_at FROM statutory_fee_schedules WHERE id = NEW.statutory_fee_schedule_id) IS NULL
BEGIN SELECT RAISE(ABORT, 'pricing_settings_versions: statutory schedule must be locked before activation'); END;

-- Public meetup distance tiers (§5.2). Upper bound inclusive in hundredths of a mile:
-- 0–3.3 -> max 330, over 3.3–6.6 -> max 660, over 6.6–9.9 -> max 990. Above the last tier the
-- version's meetup_over_tiers_* formula applies to ALL round-trip miles.
CREATE TABLE pricing_meetup_tiers (
  id                           TEXT PRIMARY KEY,
  pricing_settings_version_id  TEXT NOT NULL REFERENCES pricing_settings_versions(id),
  tier_order                   INTEGER NOT NULL CHECK (tier_order >= 1),
  max_round_trip_miles_x100    INTEGER NOT NULL CHECK (max_round_trip_miles_x100 > 0),
  fee_cents                    INTEGER NOT NULL CHECK (fee_cents >= 0),
  UNIQUE (pricing_settings_version_id, tier_order),
  UNIQUE (pricing_settings_version_id, max_round_trip_miles_x100)
);

-- Optional/admin service rates (§7.2, §7.3, §7.5, §13.3 "optional service rates").
-- rate_cents NULL => always pending / individually quoted (e.g. shipping §7.3).
CREATE TABLE pricing_optional_services (
  id                           TEXT PRIMARY KEY,
  pricing_settings_version_id  TEXT NOT NULL REFERENCES pricing_settings_versions(id),
  code                         TEXT NOT NULL,
  display_name                 TEXT NOT NULL,
  unit                         TEXT NOT NULL CHECK (unit IN ('flat','per_unit','per_minute','individually_quoted')),
  rate_cents                   INTEGER CHECK (rate_cents >= 0),
  customer_selectable          INTEGER NOT NULL DEFAULT 1 CHECK (customer_selectable IN (0,1)),
  sort_order                   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (pricing_settings_version_id, code),
  CHECK (unit <> 'individually_quoted' OR rate_cents IS NULL)
);

-- Discount presets (§13.3 "Discounts", §13.1 E). Admin may also apply ad-hoc adjustments on a quote.
CREATE TABLE pricing_discount_presets (
  id                           TEXT PRIMARY KEY,
  pricing_settings_version_id  TEXT NOT NULL REFERENCES pricing_settings_versions(id),
  code                         TEXT NOT NULL,
  display_name                 TEXT NOT NULL,
  kind                         TEXT NOT NULL CHECK (kind IN ('fixed','percent')),
  amount_cents                 INTEGER CHECK (amount_cents >= 0),
  percent_bps                  INTEGER CHECK (percent_bps BETWEEN 0 AND 10000),
  applies_to_category          TEXT CHECK (applies_to_category IN ('A','B','C','D')),  -- §13.1 letters: A statutory, B electronic, C travel/coordination, D printing/optional; NULL = whole quote
  UNIQUE (pricing_settings_version_id, code),
  CHECK ((kind = 'fixed' AND amount_cents IS NOT NULL AND percent_bps IS NULL) OR (kind = 'percent' AND percent_bps IS NOT NULL AND amount_cents IS NULL))
);

-- Children of a frozen pricing version are frozen too.
CREATE TRIGGER pricing_meetup_tiers_frozen_ins BEFORE INSERT ON pricing_meetup_tiers
WHEN (SELECT status FROM pricing_settings_versions WHERE id = NEW.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_meetup_tiers_frozen_upd BEFORE UPDATE ON pricing_meetup_tiers
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_meetup_tiers_frozen_del BEFORE DELETE ON pricing_meetup_tiers
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_optional_services_frozen_ins BEFORE INSERT ON pricing_optional_services
WHEN (SELECT status FROM pricing_settings_versions WHERE id = NEW.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_optional_services_frozen_upd BEFORE UPDATE ON pricing_optional_services
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_optional_services_frozen_del BEFORE DELETE ON pricing_optional_services
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_discount_presets_frozen_ins BEFORE INSERT ON pricing_discount_presets
WHEN (SELECT status FROM pricing_settings_versions WHERE id = NEW.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_discount_presets_frozen_upd BEFORE UPDATE ON pricing_discount_presets
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;
CREATE TRIGGER pricing_discount_presets_frozen_del BEFORE DELETE ON pricing_discount_presets
WHEN (SELECT status FROM pricing_settings_versions WHERE id = OLD.pricing_settings_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'pricing version is frozen'); END;

-- ---------------------------------------------------------------------------
-- Agreement versions (§14). Text is immutable once non-draft; body_sha256 (hex SHA-256 of
-- UTF-8 body_text) is what quote_acceptances.agreement_text_hash must match.
-- ---------------------------------------------------------------------------
CREATE TABLE agreement_versions (
  id            TEXT PRIMARY KEY,
  version_label TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL DEFAULT 'fee_agreement' CHECK (kind IN ('fee_agreement')),
  body_text     TEXT NOT NULL,
  body_sha256   TEXT NOT NULL CHECK (length(body_sha256) = 64),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  created_at    TEXT NOT NULL,
  created_by    TEXT REFERENCES admin_users(id),
  activated_at  TEXT,
  activated_by  TEXT REFERENCES admin_users(id),
  retired_at    TEXT
);
CREATE UNIQUE INDEX agreement_versions_one_active ON agreement_versions(kind) WHERE status = 'active';
CREATE TRIGGER agreement_versions_frozen BEFORE UPDATE ON agreement_versions
WHEN OLD.status <> 'draft' AND (NEW.body_text IS NOT OLD.body_text OR NEW.body_sha256 IS NOT OLD.body_sha256
     OR NEW.version_label IS NOT OLD.version_label OR NOT (OLD.status = 'active' AND NEW.status = 'retired'))
BEGIN SELECT RAISE(ABORT, 'agreement_versions: non-draft agreement text is immutable'); END;
CREATE TRIGGER agreement_versions_no_delete BEFORE DELETE ON agreement_versions
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'agreement_versions: non-draft agreement cannot be deleted'); END;

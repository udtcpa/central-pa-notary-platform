-- 0003_appointments_quotes_agreements.sql
-- Appointment requests (+ status machine), parties, checklist, outcomes, proposals, change requests,
-- availability/calendar, shipments, quotes, quote_versions, quote_line_items, quote_acceptances.
-- Spec refs: §4, §5, §7.3, §7.4, §8, §9 (all), §10.2–10.5, §11, §13, §14, §22, §23 tests 5–7, 15–16, 28–34.
-- HARD RULES ENCODED HERE:
--   * No path to status 'confirmed' except an UPDATE carrying an active admin user in confirmed_by,
--     status_actor_type='admin', and an ACCEPTED quote version (trigger appointment_requests_confirm_guard).
--   * Accepted/superseded quote versions + their line items are immutable (triggers).
--   * Completing an appointment writes NO notarial journal entry and records no claim that a notarial act
--     occurred (§22). appointment_outcomes holds logistics only (times, waiting, services completed).

-- D1 enforces foreign keys by default (no PRAGMA needed; PRAGMA foreign_keys is not used in D1 migrations).

-- ---------------------------------------------------------------------------
-- Request status machine (§9.6). Allowed edges + which actor may take them.
-- 'device' is never an allowed actor: acknowledging an Android alarm cannot change status (§12.1).
-- 'customer' can only move to quote_accepted (by accepting a revised quote) — never to confirmed.
-- ---------------------------------------------------------------------------
CREATE TABLE appointment_status_transitions (
  from_status  TEXT NOT NULL,
  to_status    TEXT NOT NULL,
  actor_type   TEXT NOT NULL CHECK (actor_type IN ('admin','customer','system')),
  PRIMARY KEY (from_status, to_status, actor_type),
  CHECK (to_status <> 'confirmed' OR actor_type = 'admin')
);
INSERT INTO appointment_status_transitions (from_status, to_status, actor_type) VALUES
  ('new_request','awaiting_admin_review','system'),
  ('new_request','awaiting_admin_review','admin'),
  ('new_request','more_info_needed','admin'),
  ('new_request','quote_revision_required','admin'),
  ('new_request','revised_quote_sent','admin'),
  ('new_request','awaiting_final_confirmation','admin'),
  ('new_request','confirmed','admin'),
  ('new_request','declined','admin'),
  ('new_request','canceled','admin'),
  ('awaiting_admin_review','more_info_needed','admin'),
  ('awaiting_admin_review','quote_revision_required','admin'),
  ('awaiting_admin_review','revised_quote_sent','admin'),
  ('awaiting_admin_review','awaiting_final_confirmation','admin'),
  ('awaiting_admin_review','confirmed','admin'),
  ('awaiting_admin_review','declined','admin'),
  ('awaiting_admin_review','canceled','admin'),
  ('more_info_needed','awaiting_admin_review','admin'),
  ('more_info_needed','awaiting_admin_review','system'),
  ('more_info_needed','quote_revision_required','admin'),
  ('more_info_needed','revised_quote_sent','admin'),
  ('more_info_needed','declined','admin'),
  ('more_info_needed','canceled','admin'),
  ('quote_revision_required','revised_quote_sent','admin'),
  ('quote_revision_required','awaiting_admin_review','admin'),
  ('quote_revision_required','awaiting_final_confirmation','admin'),
  ('quote_revision_required','declined','admin'),
  ('quote_revision_required','canceled','admin'),
  ('revised_quote_sent','awaiting_customer_acceptance','system'),
  ('revised_quote_sent','awaiting_customer_acceptance','admin'),
  ('revised_quote_sent','quote_accepted','customer'),
  ('revised_quote_sent','quote_revision_required','admin'),
  ('revised_quote_sent','quote_revision_required','customer'),   -- customer declines revised quote
  ('revised_quote_sent','declined','admin'),
  ('revised_quote_sent','canceled','admin'),
  ('awaiting_customer_acceptance','quote_accepted','customer'),
  ('awaiting_customer_acceptance','quote_revision_required','admin'),
  ('awaiting_customer_acceptance','quote_revision_required','customer'),
  ('awaiting_customer_acceptance','more_info_needed','admin'),
  ('awaiting_customer_acceptance','declined','admin'),
  ('awaiting_customer_acceptance','canceled','admin'),
  ('quote_accepted','awaiting_final_confirmation','system'),
  ('quote_accepted','awaiting_final_confirmation','admin'),
  ('quote_accepted','awaiting_admin_review','admin'),
  ('quote_accepted','confirmed','admin'),
  ('quote_accepted','quote_revision_required','admin'),
  ('quote_accepted','declined','admin'),
  ('quote_accepted','canceled','admin'),
  ('awaiting_final_confirmation','confirmed','admin'),
  ('awaiting_final_confirmation','quote_revision_required','admin'),
  ('awaiting_final_confirmation','more_info_needed','admin'),
  ('awaiting_final_confirmation','declined','admin'),
  ('awaiting_final_confirmation','canceled','admin'),
  ('confirmed','in_progress','admin'),
  ('confirmed','completed','admin'),
  ('confirmed','incomplete','admin'),
  ('confirmed','quote_revision_required','admin'),
  ('confirmed','canceled','admin'),
  ('confirmed','no_show','admin'),
  ('in_progress','completed','admin'),
  ('in_progress','incomplete','admin'),
  ('in_progress','canceled','admin'),
  ('incomplete','quote_revision_required','admin'),   -- reschedule path: revise / re-confirm
  ('incomplete','awaiting_final_confirmation','admin'),
  ('incomplete','canceled','admin');

-- ---------------------------------------------------------------------------
-- Appointment requests (§4.1–4.3, §5, §7, §8, §9.2, §10.2–10.4).
-- id (ULID) is THE request id used in APIs and deep links: https://app.centralpanotary.com/requests/{id}
-- request_number is a human-friendly sequential reference (format prefix in business settings).
-- ---------------------------------------------------------------------------
CREATE TABLE appointment_requests (
  id                          TEXT PRIMARY KEY,
  request_number              INTEGER NOT NULL UNIQUE CHECK (request_number >= 1),
  customer_id                 TEXT NOT NULL REFERENCES customers(id),
  requester_role              TEXT NOT NULL CHECK (requester_role IN ('signer','organizer','business_representative','other_authorized')),
  service_type_code           TEXT NOT NULL REFERENCES service_types(code),
  source                      TEXT NOT NULL CHECK (source IN ('web','qr','admin_entered')),
  qr_code_id                  TEXT REFERENCES qr_codes(id),
  timing_type                 TEXT NOT NULL CHECK (timing_type IN ('asap','already_here','later_today','future')),
  requested_start_at          TEXT,          -- requested, NOT confirmed availability (§4.1 Step 2)
  requested_window_end_at     TEXT,
  requested_time_note         TEXT,
  urgency                     TEXT NOT NULL CHECK (urgency IN ('asap','same_day','future')),
  -- Location (§5). Customer-facing fields only; private routing below.
  location_kind               TEXT NOT NULL CHECK (location_kind IN ('customer_location','public_place','special_meeting','remote')),
  location_subtype            TEXT CHECK (location_subtype IN ('residence','workplace','hospital','nursing_home','hotel','business','other')),
  location_id                 TEXT REFERENCES locations(id),      -- special_meeting (Ultimate Detailing)
  location_name               TEXT,
  location_address            TEXT,
  location_google_place_id    TEXT,
  location_lat                REAL,
  location_lng                REAL,
  location_access_notes       TEXT,         -- building access / parking (§4.3)
  location_approved_at        TEXT,         -- admin approves final meetup location (§5.2)
  location_approved_by        TEXT REFERENCES admin_users(id),
  -- Intake (§4.2, §4.3, §8). NULL = not asked / unknown; *_unsure = customer chose "Not Sure".
  document_description        TEXT,
  expected_signer_count       INTEGER CHECK (expected_signer_count >= 0),
  signer_count_unsure         INTEGER NOT NULL DEFAULT 0 CHECK (signer_count_unsure IN (0,1)),
  document_count              INTEGER CHECK (document_count >= 0),
  notarial_act_count          INTEGER CHECK (notarial_act_count >= 0),
  act_type_unsure             INTEGER NOT NULL DEFAULT 0 CHECK (act_type_unsure IN (0,1)),
  signature_count             INTEGER CHECK (signature_count >= 0),
  certificate_count           INTEGER CHECK (certificate_count >= 0),
  additional_ack_individuals  INTEGER CHECK (additional_ack_individuals >= 0),
  expected_attendee_count     INTEGER CHECK (expected_attendee_count >= 0),
  is_group_signing            INTEGER NOT NULL DEFAULT 0 CHECK (is_group_signing IN (0,1)),
  witness_needed              TEXT CHECK (witness_needed IN ('yes','no','not_sure')),
  witness_arrangements        TEXT CHECK (witness_arrangements IN ('customer_provides','needs_arranging','incomplete','not_applicable')),
  signer_readiness            TEXT CHECK (signer_readiness IN ('ready','not_ready','not_sure')),
  payer_identified            INTEGER CHECK (payer_identified IN (0,1)),
  printing_requested          INTEGER NOT NULL DEFAULT 0 CHECK (printing_requested IN (0,1)),
  scanning_requested          INTEGER NOT NULL DEFAULT 0 CHECK (scanning_requested IN (0,1)),
  shipping_requested          INTEGER NOT NULL DEFAULT 0 CHECK (shipping_requested IN (0,1)),
  special_instructions        TEXT,
  intake_json                 TEXT NOT NULL CHECK (json_valid(intake_json)),  -- full engine input snapshot (acts list, printing jobs, RON details)
  review_flags                TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(review_flags) AND json_type(review_flags) = 'array'), -- §8 triggers
  needs_review                INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0,1)),
  -- PRIVATE routing / feasibility (§5.1, §10.4, §18) — never in public/portal responses.
  -- Google Maps Platform terms forbid a shared cache of route distance or duration.
  -- The result is stored on THIS request (and copied onto the quote version) so a retry
  -- reuses it and an accepted quote keeps its miles. Customers see only the travel line item.
  departure_location_id       TEXT REFERENCES locations(id),
  departure_temp_address      TEXT,
  route_round_trip_miles_x100 INTEGER CHECK (route_round_trip_miles_x100 >= 0),
  route_one_way_duration_seconds INTEGER CHECK (route_one_way_duration_seconds >= 0),
  route_computed_at           TEXT,
  route_maps_request_id       TEXT,
  route_source                TEXT CHECK (route_source IN ('google_routes','admin_manual','unavailable')),
  expected_duration_minutes   INTEGER CHECK (expected_duration_minutes >= 0),
  travel_buffer_minutes       INTEGER CHECK (travel_buffer_minutes >= 0),
  -- Status
  status                      TEXT NOT NULL DEFAULT 'new_request' CHECK (status IN (
                                 'new_request','awaiting_admin_review','more_info_needed','quote_accepted',
                                 'quote_revision_required','revised_quote_sent','awaiting_customer_acceptance',
                                 'awaiting_final_confirmation','confirmed','in_progress','completed','incomplete',
                                 'declined','canceled','no_show')),
  status_changed_at           TEXT NOT NULL,
  status_actor_type           TEXT NOT NULL CHECK (status_actor_type IN ('admin','customer','system')),
  status_actor_id             TEXT,
  status_reason               TEXT,
  -- Confirmation (§9.5). Only set by an authenticated admin action.
  confirmed_start_at          TEXT,
  confirmed_end_at            TEXT,
  confirmed_location_text     TEXT,
  confirmed_instructions      TEXT,       -- customer-facing (RON instructions etc.)
  confirmed_quote_version_id  TEXT REFERENCES quote_versions(id),
  confirmed_by                TEXT REFERENCES admin_users(id),
  confirmed_at                TEXT,
  conflict_override_reason    TEXT,       -- §11: overlapping confirmed appointments only with explicit admin resolution
  -- Submission integrity
  submission_idempotency_key  TEXT UNIQUE,
  turnstile_verified_at       TEXT,
  created_at                  TEXT NOT NULL,
  updated_at                  TEXT NOT NULL,
  CHECK (status_actor_type <> 'admin' OR status_actor_id IS NOT NULL),
  CHECK (confirmed_end_at IS NULL OR confirmed_end_at > confirmed_start_at),
  CHECK (location_kind <> 'special_meeting' OR location_id IS NOT NULL),
  CHECK (timing_type <> 'future' OR requested_start_at IS NOT NULL)
);
CREATE INDEX appointment_requests_status ON appointment_requests(status, created_at);
CREATE INDEX appointment_requests_customer ON appointment_requests(customer_id, created_at);
CREATE INDEX appointment_requests_confirmed_time ON appointment_requests(confirmed_start_at) WHERE confirmed_start_at IS NOT NULL;
CREATE INDEX appointment_requests_urgency ON appointment_requests(urgency, status);

-- Never insert directly into a post-review state; submission lands in new_request (or admin-entered awaiting review).
CREATE TRIGGER appointment_requests_insert_guard BEFORE INSERT ON appointment_requests
WHEN NEW.status NOT IN ('new_request','awaiting_admin_review') OR NEW.confirmed_at IS NOT NULL OR NEW.confirmed_by IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'appointment_requests: new requests must start in new_request/awaiting_admin_review and cannot be pre-confirmed'); END;

-- Status changes must follow the transition table for the given actor.
CREATE TRIGGER appointment_requests_transition_guard BEFORE UPDATE OF status ON appointment_requests
WHEN NEW.status <> OLD.status AND NOT EXISTS (
  SELECT 1 FROM appointment_status_transitions t
  WHERE t.from_status = OLD.status AND t.to_status = NEW.status AND t.actor_type = NEW.status_actor_type)
BEGIN SELECT RAISE(ABORT, 'appointment_requests: illegal status transition for this actor'); END;

-- Confirmation guard: active admin, times, accepted quote version, no pending sent revision, no unresolved overlap.
CREATE TRIGGER appointment_requests_confirm_guard BEFORE UPDATE OF status ON appointment_requests
WHEN NEW.status = 'confirmed' AND OLD.status <> 'confirmed' AND (
     NEW.status_actor_type <> 'admin'
  OR NEW.confirmed_by IS NULL OR NEW.confirmed_at IS NULL OR NEW.confirmed_start_at IS NULL
  OR NEW.confirmed_by IS NOT NEW.status_actor_id
  OR NOT EXISTS (SELECT 1 FROM admin_users u WHERE u.id = NEW.confirmed_by AND u.is_active = 1 AND u.role IN ('owner','admin'))
  OR NEW.confirmed_quote_version_id IS NULL
  OR NOT EXISTS (SELECT 1 FROM quote_versions v JOIN quotes q ON q.id = v.quote_id
                 WHERE v.id = NEW.confirmed_quote_version_id AND q.request_id = NEW.id AND v.status = 'accepted')
  OR EXISTS (SELECT 1 FROM quote_versions v JOIN quotes q ON q.id = v.quote_id
             WHERE q.request_id = NEW.id AND v.status = 'sent'))
BEGIN SELECT RAISE(ABORT, 'appointment_requests: confirmation requires an active owner/admin, a confirmed time, and an accepted current quote version with no unaccepted revision outstanding'); END;

CREATE TRIGGER appointment_requests_overlap_guard BEFORE UPDATE OF status ON appointment_requests
WHEN NEW.status = 'confirmed' AND OLD.status <> 'confirmed' AND NEW.conflict_override_reason IS NULL AND EXISTS (
  SELECT 1 FROM appointment_requests o
  WHERE o.id <> NEW.id AND o.status IN ('confirmed','in_progress')
    AND o.confirmed_start_at < COALESCE(NEW.confirmed_end_at, NEW.confirmed_start_at)
    AND COALESCE(o.confirmed_end_at, o.confirmed_start_at) > NEW.confirmed_start_at)
BEGIN SELECT RAISE(ABORT, 'appointment_requests: overlaps a confirmed appointment; set conflict_override_reason to resolve explicitly'); END;

CREATE TRIGGER appointment_requests_no_delete BEFORE DELETE ON appointment_requests
BEGIN SELECT RAISE(ABORT, 'appointment_requests: cancel/decline instead of delete'); END;

-- Append-only status history, written automatically (§9.6).
CREATE TABLE appointment_status_history (
  id            TEXT PRIMARY KEY,
  request_id    TEXT NOT NULL REFERENCES appointment_requests(id),
  from_status   TEXT,
  to_status     TEXT NOT NULL,
  actor_type    TEXT NOT NULL,
  actor_id      TEXT,
  reason        TEXT,
  changed_at    TEXT NOT NULL
);
CREATE INDEX appointment_status_history_request ON appointment_status_history(request_id, changed_at);
CREATE TRIGGER appointment_status_history_no_update BEFORE UPDATE ON appointment_status_history
BEGIN SELECT RAISE(ABORT, 'appointment_status_history is append-only'); END;
CREATE TRIGGER appointment_status_history_no_delete BEFORE DELETE ON appointment_status_history
BEGIN SELECT RAISE(ABORT, 'appointment_status_history is append-only'); END;
CREATE TRIGGER appointment_requests_history_insert AFTER INSERT ON appointment_requests
BEGIN
  INSERT INTO appointment_status_history (id, request_id, from_status, to_status, actor_type, actor_id, reason, changed_at)
  VALUES (lower(hex(randomblob(13))), NEW.id, NULL, NEW.status, NEW.status_actor_type, NEW.status_actor_id, NEW.status_reason, NEW.status_changed_at);
END;
CREATE TRIGGER appointment_requests_history_update AFTER UPDATE OF status ON appointment_requests
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO appointment_status_history (id, request_id, from_status, to_status, actor_type, actor_id, reason, changed_at)
  VALUES (lower(hex(randomblob(13))), NEW.id, OLD.status, NEW.status, NEW.status_actor_type, NEW.status_actor_id, NEW.status_reason, NEW.status_changed_at);
END;
-- NOTE: trigger-generated history ids are 26-char hex (not ULID) because SQLite cannot mint ULIDs;
-- ordering uses changed_at. (OPEN_QUESTIONS Q-DB-2)

-- Parties (§8): requester, payer, organizer, signers, witnesses, attendees.
CREATE TABLE appointment_parties (
  id           TEXT PRIMARY KEY,
  request_id   TEXT NOT NULL REFERENCES appointment_requests(id),
  role         TEXT NOT NULL CHECK (role IN ('requester','payer','organizer','signer','witness','attendee')),
  customer_id  TEXT REFERENCES customers(id),
  full_name    TEXT,
  email        TEXT,
  phone        TEXT,
  notes        TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX appointment_parties_request ON appointment_parties(request_id, role);

-- Group appointment checklist (§8). Internal only.
CREATE TABLE appointment_checklists (
  request_id                 TEXT PRIMARY KEY REFERENCES appointment_requests(id),
  confirmed_signer_count     INTEGER CHECK (confirmed_signer_count >= 0),
  total_documents            INTEGER CHECK (total_documents >= 0),
  notarization_count         INTEGER CHECK (notarization_count >= 0),
  witness_requirements_done  INTEGER NOT NULL DEFAULT 0 CHECK (witness_requirements_done IN (0,1)),
  signer_id_readiness_done   INTEGER NOT NULL DEFAULT 0 CHECK (signer_id_readiness_done IN (0,1)),
  expected_duration_minutes  INTEGER CHECK (expected_duration_minutes >= 0),
  logistics_done             INTEGER NOT NULL DEFAULT 0 CHECK (logistics_done IN (0,1)),
  paying_party_done          INTEGER NOT NULL DEFAULT 0 CHECK (paying_party_done IN (0,1)),
  accepted_quote_done        INTEGER NOT NULL DEFAULT 0 CHECK (accepted_quote_done IN (0,1)),
  updated_at                 TEXT NOT NULL,
  updated_by                 TEXT REFERENCES admin_users(id)
);

-- Appointment outcome / logistics (§7.4 waiting time, §7.2 service completed, §8 incomplete, §22).
-- THIS IS NOT A NOTARIAL JOURNAL. It deliberately has no act/signer-ID/journal columns and nothing here
-- asserts that a notarial act occurred. The separate journal app remains the record of notarial acts.
CREATE TABLE appointment_outcomes (
  request_id              TEXT PRIMARY KEY REFERENCES appointment_requests(id),
  arrived_at              TEXT,
  waiting_started_at      TEXT,
  signers_ready_at        TEXT,
  appointment_started_at  TEXT,
  ended_at                TEXT,
  waiting_minutes         INTEGER CHECK (waiting_minutes >= 0),
  delay_reason            TEXT,
  waiting_fee_applied     INTEGER NOT NULL DEFAULT 0 CHECK (waiting_fee_applied IN (0,1)),
  printing_completed      INTEGER CHECK (printing_completed IN (0,1)),
  scanning_completed      INTEGER CHECK (scanning_completed IN (0,1)),
  shipping_completed      INTEGER CHECK (shipping_completed IN (0,1)),
  incomplete_reason       TEXT,
  outcome_notes_internal  TEXT,
  updated_at              TEXT NOT NULL,
  updated_by              TEXT REFERENCES admin_users(id)
);

-- Admin proposals: alternate time/location (§4.1 Step 8, §10.5).
CREATE TABLE appointment_proposals (
  id                    TEXT PRIMARY KEY,
  request_id            TEXT NOT NULL REFERENCES appointment_requests(id),
  kind                  TEXT NOT NULL CHECK (kind IN ('time','location','time_and_location')),
  proposed_start_at     TEXT,
  proposed_end_at       TEXT,
  proposed_location_text TEXT,
  proposed_location_place_id TEXT,
  message               TEXT,
  status                TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','accepted','declined','withdrawn','superseded')),
  created_at            TEXT NOT NULL,
  created_by            TEXT NOT NULL REFERENCES admin_users(id),
  responded_at          TEXT,
  response_portal_token_id TEXT REFERENCES portal_tokens(id)
);
CREATE INDEX appointment_proposals_request ON appointment_proposals(request_id, created_at);

-- Customer change requests: reschedule/cancel (§3.1, §3.3). Admin acts on them; they never change status themselves.
CREATE TABLE customer_change_requests (
  id               TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL REFERENCES appointment_requests(id),
  kind             TEXT NOT NULL CHECK (kind IN ('reschedule','cancel','other')),
  details          TEXT NOT NULL,
  preferred_start_at TEXT,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','declined')),
  created_at       TEXT NOT NULL,
  portal_token_id  TEXT REFERENCES portal_tokens(id),
  idempotency_key  TEXT UNIQUE,
  resolved_at      TEXT,
  resolved_by      TEXT REFERENCES admin_users(id),
  resolution_note  TEXT
);

-- Shipments (§7.3).
CREATE TABLE shipments (
  id               TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL REFERENCES appointment_requests(id),
  destination      TEXT NOT NULL,
  carrier          TEXT,
  service_level    TEXT,
  instructions     TEXT,
  tracking_number  TEXT,
  carrier_cost_cents INTEGER CHECK (carrier_cost_cents >= 0),
  shipped_at       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX shipments_request ON shipments(request_id);

-- ---------------------------------------------------------------------------
-- Availability (§11). Mode log (current = latest) + calendar blocks.
-- Modes never block intake; Busy Detailing still accepts requests and alarms per settings.
-- ---------------------------------------------------------------------------
CREATE TABLE availability_mode_events (
  id          TEXT PRIMARY KEY,
  mode        TEXT NOT NULL CHECK (mode IN ('available','busy','busy_detailing','reviewing_requests','unavailable','custom')),
  custom_label TEXT,
  starts_at   TEXT NOT NULL,
  ends_at     TEXT,
  note        TEXT,
  set_by      TEXT NOT NULL REFERENCES admin_users(id),
  created_at  TEXT NOT NULL,
  CHECK (mode <> 'custom' OR custom_label IS NOT NULL)
);
CREATE INDEX availability_mode_events_time ON availability_mode_events(starts_at);

CREATE TABLE calendar_blocks (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('available','unavailable','busy','travel_buffer','hold','note')),
  starts_at    TEXT NOT NULL,
  ends_at      TEXT NOT NULL,
  title        TEXT,
  notes        TEXT,
  request_id   TEXT REFERENCES appointment_requests(id),
  created_by   TEXT NOT NULL REFERENCES admin_users(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  canceled_at  TEXT,
  CHECK (ends_at > starts_at)
);
CREATE INDEX calendar_blocks_time ON calendar_blocks(starts_at, ends_at);

-- ---------------------------------------------------------------------------
-- QUOTES (§9, §13). Category codes are spec §13.1 letters:
--   A Statutory Notarial Fees      -> subtotal_statutory_cents
--   B Additional Electronic Fees   -> subtotal_electronic_cents
--   C Travel & Coordination        -> subtotal_travel_coordination_cents
--   D Printing & Optional Services -> subtotal_optional_services_cents
--   E Discounts & Adjustments      -> subtotal_discounts_cents (<= 0)
--   F Estimated Total              -> total_cents (never a stored line)
-- ---------------------------------------------------------------------------
CREATE TABLE quotes (
  id                 TEXT PRIMARY KEY,
  request_id         TEXT NOT NULL UNIQUE REFERENCES appointment_requests(id),
  current_version_id TEXT REFERENCES quote_versions(id),   -- latest version (any status)
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE TRIGGER quotes_no_delete BEFORE DELETE ON quotes
BEGIN SELECT RAISE(ABORT, 'quotes: cannot delete'); END;

-- quote_versions.status:
--   draft      admin editing (lines mutable)
--   sent       presented to customer, awaiting own acceptance (frozen)
--   accepted   acceptance_basis = own_acceptance (has quote_acceptances row) OR
--              decrease_only_prior_acceptance (is_material=0, relies on prior acceptance)
--   declined   customer declined (frozen). Prior accepted version stays accepted.
--   withdrawn  admin withdrew a draft/sent version (frozen)
--   superseded was accepted; a later version became accepted (only allowed mutation of an accepted row)
CREATE TABLE quote_versions (
  id                                  TEXT PRIMARY KEY,
  quote_id                            TEXT NOT NULL REFERENCES quotes(id),
  version_number                      INTEGER NOT NULL CHECK (version_number >= 1),
  status                              TEXT NOT NULL CHECK (status IN ('draft','sent','accepted','declined','withdrawn','superseded')),
  supersedes_version_id               TEXT REFERENCES quote_versions(id),
  superseded_by_version_id            TEXT REFERENCES quote_versions(id),
  superseded_at                       TEXT,
  pricing_settings_version_id         TEXT NOT NULL REFERENCES pricing_settings_versions(id),
  statutory_fee_schedule_id           TEXT NOT NULL REFERENCES statutory_fee_schedules(id),
  engine_version                      TEXT NOT NULL,
  inputs_json                         TEXT NOT NULL CHECK (json_valid(inputs_json)),
  subtotal_statutory_cents            INTEGER NOT NULL CHECK (subtotal_statutory_cents >= 0),
  subtotal_electronic_cents           INTEGER NOT NULL CHECK (subtotal_electronic_cents >= 0),
  subtotal_travel_coordination_cents  INTEGER NOT NULL CHECK (subtotal_travel_coordination_cents >= 0),
  subtotal_optional_services_cents    INTEGER NOT NULL CHECK (subtotal_optional_services_cents >= 0),
  subtotal_discounts_cents            INTEGER NOT NULL CHECK (subtotal_discounts_cents <= 0),
  total_cents                         INTEGER NOT NULL CHECK (total_cents >= 0),
  is_provisional                      INTEGER NOT NULL CHECK (is_provisional IN (0,1)),
  pending_components                  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pending_components) AND json_type(pending_components) = 'array'),
  review_flags                        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(review_flags) AND json_type(review_flags) = 'array'),
  assumptions                         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(assumptions) AND json_type(assumptions) = 'array'),
  diff_json                           TEXT CHECK (diff_json IS NULL OR json_valid(diff_json)),   -- §9.4 "display what changed", server-computed
  revision_reason                     TEXT,
  previous_total_cents                INTEGER CHECK (previous_total_cents >= 0),
  revised_total_cents                 INTEGER CHECK (revised_total_cents >= 0),
  is_material                         INTEGER NOT NULL CHECK (is_material IN (0,1)),  -- server-computed by diffing versions
  acceptance_basis                    TEXT CHECK (acceptance_basis IN ('own_acceptance','decrease_only_prior_acceptance')),
  relies_on_acceptance_id             TEXT REFERENCES quote_acceptances(id),
  snapshot_sha256                     TEXT CHECK (snapshot_sha256 IS NULL OR length(snapshot_sha256) = 64), -- canonical JSON of version+lines, set before send
  -- Route result for THIS version only (not a shared cache). Frozen with the version so an
  -- accepted quote keeps the miles it was priced with. Never serialized to public/portal.
  route_round_trip_miles_x100         INTEGER CHECK (route_round_trip_miles_x100 IS NULL OR route_round_trip_miles_x100 >= 0),
  route_one_way_duration_seconds      INTEGER CHECK (route_one_way_duration_seconds IS NULL OR route_one_way_duration_seconds >= 0),
  route_computed_at                   TEXT,
  route_maps_request_id               TEXT,
  customer_notified_at                TEXT,
  created_at                          TEXT NOT NULL,
  created_by_type                     TEXT NOT NULL CHECK (created_by_type IN ('engine','admin')),
  created_by_user_id                  TEXT REFERENCES admin_users(id),
  sent_at                             TEXT,
  accepted_at                         TEXT,
  declined_at                         TEXT,
  withdrawn_at                        TEXT,
  UNIQUE (quote_id, version_number),
  CHECK (total_cents = subtotal_statutory_cents + subtotal_electronic_cents + subtotal_travel_coordination_cents + subtotal_optional_services_cents + subtotal_discounts_cents),
  CHECK (created_by_type <> 'admin' OR created_by_user_id IS NOT NULL),
  -- v1 vs revisions (§9.4, §13.5)
  CHECK ((version_number = 1 AND supersedes_version_id IS NULL) OR
         (version_number > 1 AND supersedes_version_id IS NOT NULL AND revision_reason IS NOT NULL AND length(trim(revision_reason)) > 0
          AND previous_total_cents IS NOT NULL AND revised_total_cents = total_cents)),
  CHECK (version_number > 1 OR is_material = 1),
  -- Non-material = decrease-only: the admin cannot mark an increase non-material.
  CHECK (is_material = 1 OR (previous_total_cents IS NOT NULL AND total_cents <= previous_total_cents)),
  -- Acceptance basis consistency
  CHECK ((status IN ('accepted','superseded')) = (acceptance_basis IS NOT NULL)),
  CHECK (acceptance_basis IS NOT 'own_acceptance' OR relies_on_acceptance_id IS NULL),
  CHECK (acceptance_basis IS NOT 'decrease_only_prior_acceptance' OR (relies_on_acceptance_id IS NOT NULL AND is_material = 0)),
  CHECK (status <> 'superseded' OR (superseded_by_version_id IS NOT NULL AND superseded_at IS NOT NULL)),
  CHECK (status = 'superseded' OR (superseded_by_version_id IS NULL AND superseded_at IS NULL)),
  CHECK (status = 'draft' OR snapshot_sha256 IS NOT NULL)
);
CREATE INDEX quote_versions_quote ON quote_versions(quote_id, version_number);
CREATE UNIQUE INDEX quote_versions_one_accepted ON quote_versions(quote_id) WHERE status = 'accepted';
CREATE UNIQUE INDEX quote_versions_one_open ON quote_versions(quote_id) WHERE status IN ('draft','sent');

-- Insert guard: every version is inserted as draft; lines are added; then UPDATE to sent (sets snapshot_sha256),
-- then acceptance. At public submission all of this happens in ONE D1 batch (see SCHEMA.md "Write recipes").
CREATE TRIGGER quote_versions_insert_guard BEFORE INSERT ON quote_versions
WHEN NEW.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'quote_versions: insert as draft; send and acceptance are separate steps'); END;

-- Content columns frozen once a version leaves draft.
CREATE TRIGGER quote_versions_content_frozen BEFORE UPDATE ON quote_versions
WHEN OLD.status <> 'draft' AND (
     NEW.quote_id IS NOT OLD.quote_id OR NEW.version_number IS NOT OLD.version_number
  OR NEW.supersedes_version_id IS NOT OLD.supersedes_version_id
  OR NEW.pricing_settings_version_id IS NOT OLD.pricing_settings_version_id
  OR NEW.statutory_fee_schedule_id IS NOT OLD.statutory_fee_schedule_id
  OR NEW.engine_version IS NOT OLD.engine_version OR NEW.inputs_json IS NOT OLD.inputs_json
  OR NEW.subtotal_statutory_cents IS NOT OLD.subtotal_statutory_cents
  OR NEW.subtotal_electronic_cents IS NOT OLD.subtotal_electronic_cents
  OR NEW.subtotal_travel_coordination_cents IS NOT OLD.subtotal_travel_coordination_cents
  OR NEW.subtotal_optional_services_cents IS NOT OLD.subtotal_optional_services_cents
  OR NEW.subtotal_discounts_cents IS NOT OLD.subtotal_discounts_cents
  OR NEW.total_cents IS NOT OLD.total_cents OR NEW.is_provisional IS NOT OLD.is_provisional
  OR NEW.pending_components IS NOT OLD.pending_components OR NEW.review_flags IS NOT OLD.review_flags
  OR NEW.assumptions IS NOT OLD.assumptions OR NEW.diff_json IS NOT OLD.diff_json
  OR NEW.revision_reason IS NOT OLD.revision_reason
  OR NEW.previous_total_cents IS NOT OLD.previous_total_cents OR NEW.revised_total_cents IS NOT OLD.revised_total_cents
  OR NEW.is_material IS NOT OLD.is_material OR NEW.snapshot_sha256 IS NOT OLD.snapshot_sha256
  OR NEW.route_round_trip_miles_x100 IS NOT OLD.route_round_trip_miles_x100
  OR NEW.route_one_way_duration_seconds IS NOT OLD.route_one_way_duration_seconds
  OR NEW.route_computed_at IS NOT OLD.route_computed_at
  OR NEW.route_maps_request_id IS NOT OLD.route_maps_request_id
  OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by_type IS NOT OLD.created_by_type
  OR NEW.created_by_user_id IS NOT OLD.created_by_user_id)
BEGIN SELECT RAISE(ABORT, 'quote_versions: content is immutable once the version has been sent'); END;

-- Status machine for quote versions.
CREATE TRIGGER quote_versions_status_guard BEFORE UPDATE ON quote_versions
WHEN NOT (
     (OLD.status = NEW.status AND OLD.status IN ('draft','sent'))
  OR (OLD.status = 'draft' AND NEW.status IN ('sent','withdrawn'))
  OR (OLD.status = 'draft' AND NEW.status = 'accepted' AND NEW.acceptance_basis = 'decrease_only_prior_acceptance')
  OR (OLD.status = 'sent'  AND NEW.status IN ('declined','withdrawn'))
  OR (OLD.status = 'sent'  AND NEW.status = 'accepted' AND NEW.acceptance_basis = 'own_acceptance')
  OR (OLD.status = 'accepted' AND NEW.status = 'superseded')
  OR (OLD.status IN ('accepted','superseded') AND NEW.status = OLD.status
      AND OLD.customer_notified_at IS NULL AND NEW.customer_notified_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'quote_versions: illegal status change (accepted/superseded/declined/withdrawn versions are immutable)'); END;

-- Accepted/superseded rows: the ONLY permitted updates are
--   (1) accepted -> superseded setting superseded_at + superseded_by_version_id, all else unchanged;
--   (2) setting customer_notified_at once.
CREATE TRIGGER quote_versions_accepted_immutable BEFORE UPDATE ON quote_versions
WHEN OLD.status IN ('accepted','superseded') AND (
     NEW.acceptance_basis IS NOT OLD.acceptance_basis
  OR NEW.relies_on_acceptance_id IS NOT OLD.relies_on_acceptance_id
  OR NEW.accepted_at IS NOT OLD.accepted_at OR NEW.sent_at IS NOT OLD.sent_at
  OR NEW.declined_at IS NOT OLD.declined_at OR NEW.withdrawn_at IS NOT OLD.withdrawn_at
  OR (OLD.status = 'superseded' AND (NEW.superseded_at IS NOT OLD.superseded_at OR NEW.superseded_by_version_id IS NOT OLD.superseded_by_version_id))
  OR (NEW.customer_notified_at IS NOT OLD.customer_notified_at AND OLD.customer_notified_at IS NOT NULL)
  OR (NEW.status = 'superseded' AND OLD.status = 'accepted' AND NEW.customer_notified_at IS NOT OLD.customer_notified_at))
BEGIN SELECT RAISE(ABORT, 'quote_versions: accepted version is immutable (only accepted->superseded or customer_notified_at once)'); END;

-- Declined/withdrawn are terminal and frozen.
CREATE TRIGGER quote_versions_terminal_frozen BEFORE UPDATE ON quote_versions
WHEN OLD.status IN ('declined','withdrawn')
BEGIN SELECT RAISE(ABORT, 'quote_versions: declined/withdrawn version is immutable'); END;

-- Own acceptance requires the quote_acceptances row to exist first (same batch, inserted before this UPDATE).
CREATE TRIGGER quote_versions_own_acceptance_requires_row BEFORE UPDATE OF status ON quote_versions
WHEN NEW.status = 'accepted' AND OLD.status <> 'accepted' AND NEW.acceptance_basis = 'own_acceptance'
     AND NOT EXISTS (SELECT 1 FROM quote_acceptances a WHERE a.quote_version_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'quote_versions: own_acceptance requires a quote_acceptances row for this version'); END;

-- Decrease-only acceptance: prior version must be currently accepted, total must not increase, and
-- relies_on_acceptance_id must be the acceptance the prior version rests on (its own, or the one it relied on).
CREATE TRIGGER quote_versions_decrease_only_guard BEFORE UPDATE OF status ON quote_versions
WHEN NEW.status = 'accepted' AND OLD.status = 'draft' AND NEW.acceptance_basis = 'decrease_only_prior_acceptance' AND NOT EXISTS (
  SELECT 1 FROM quote_versions p
  WHERE p.id = NEW.supersedes_version_id AND p.quote_id = NEW.quote_id
    AND (p.status = 'accepted' OR (p.status = 'superseded' AND p.superseded_by_version_id = NEW.id))
    AND NEW.total_cents <= p.total_cents AND NEW.previous_total_cents = p.total_cents
    AND NEW.relies_on_acceptance_id = COALESCE(p.relies_on_acceptance_id, (SELECT a.id FROM quote_acceptances a WHERE a.quote_version_id = p.id)))
BEGIN SELECT RAISE(ABORT, 'quote_versions: decrease-only revision must supersede the accepted version, not increase the total, and rely on its acceptance'); END;

-- Superseding: must point to the next version of the same quote that either already has its own acceptance
-- row or is a non-material (decrease-only) draft being accepted in the same batch.
-- Batch order (one-accepted-per-quote unique index forces it):
--   material:      INSERT quote_acceptances(v2) -> UPDATE v1 superseded -> UPDATE v2 accepted(own_acceptance)
--   decrease-only: UPDATE v1 superseded -> UPDATE v2 draft->accepted(decrease_only_prior_acceptance) -> INSERT notifications
CREATE TRIGGER quote_versions_supersede_guard BEFORE UPDATE OF status ON quote_versions
WHEN NEW.status = 'superseded' AND OLD.status = 'accepted' AND NOT EXISTS (
  SELECT 1 FROM quote_versions n
  WHERE n.id = NEW.superseded_by_version_id AND n.quote_id = OLD.quote_id AND n.version_number > OLD.version_number
    AND n.supersedes_version_id = OLD.id
    AND (EXISTS (SELECT 1 FROM quote_acceptances a WHERE a.quote_version_id = n.id)
         OR (n.status = 'draft' AND n.is_material = 0)))
BEGIN SELECT RAISE(ABORT, 'quote_versions: can only be superseded by a later version that has its own acceptance or is a decrease-only revision'); END;

CREATE TRIGGER quote_versions_no_delete BEFORE DELETE ON quote_versions
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'quote_versions: only draft versions can be deleted'); END;

-- ---------------------------------------------------------------------------
-- quote_line_items. Persisted exactly as the engine computed (amount need not equal qty x rate).
-- Pending lines: is_pending=1, amount_cents NULL, excluded from total (D-1).
-- ---------------------------------------------------------------------------
CREATE TABLE quote_line_items (
  id                  TEXT PRIMARY KEY,
  quote_version_id    TEXT NOT NULL REFERENCES quote_versions(id),
  line_key            TEXT NOT NULL,
  category            TEXT NOT NULL CHECK (category IN ('A','B','C','D','E')),
  code                TEXT NOT NULL,              -- e.g. 'mobile_travel','meetup_tier','ud_coordination','printing','acknowledgment_first_individual'
  description         TEXT NOT NULL,
  quantity            INTEGER CHECK (quantity >= 0),      -- NULL only when pending (unknown quantity, never guessed)
  quantity_unit       TEXT NOT NULL CHECK (quantity_unit IN ('each','individual','signature','copy','page','page_copy','mile_x100','act','package','minute','flat')),
  unit_rate_cents     INTEGER CHECK (unit_rate_cents >= 0),
  amount_cents        INTEGER,
  is_pending          INTEGER NOT NULL DEFAULT 0 CHECK (is_pending IN (0,1)),
  pending_reason      TEXT,
  statutory_cap_cents INTEGER CHECK (statutory_cap_cents >= 0),  -- A/B: max_fee_cents applied (audit snapshot)
  statutory_act_code  TEXT CHECK (statutory_act_code IN ('acknowledgment_first_individual','acknowledgment_additional_individual','oath_affirmation','verification_on_oath','witness_signature','certified_copy','protest_negotiable_instrument','electronic_notarial_additional')),
  is_no_charge        INTEGER NOT NULL DEFAULT 0 CHECK (is_no_charge IN (0,1)),   -- legally required no-charge act (§6)
  adjusts_line_key    TEXT,
  reason              TEXT,                         -- required for E lines and no-charge acts; admin edit reasons
  is_customer_visible INTEGER NOT NULL DEFAULT 1 CHECK (is_customer_visible IN (0,1)),
  sort_order          INTEGER NOT NULL DEFAULT 0,
  UNIQUE (quote_version_id, line_key),
  CHECK ((is_pending = 1 AND amount_cents IS NULL) OR (is_pending = 0 AND amount_cents IS NOT NULL)),
  CHECK (category = 'E' OR amount_cents IS NULL OR amount_cents >= 0),
  CHECK (category <> 'E' OR amount_cents IS NULL OR amount_cents <= 0),
  CHECK (category <> 'E' OR reason IS NOT NULL),
  CHECK (is_no_charge = 0 OR reason IS NOT NULL),
  CHECK (quantity IS NOT NULL OR is_pending = 1),
  CHECK (category NOT IN ('A','B') OR statutory_act_code IS NOT NULL),
  CHECK (category <> 'B' OR statutory_act_code = 'electronic_notarial_additional'),
  CHECK (category <> 'A' OR statutory_act_code <> 'electronic_notarial_additional'),
  CHECK (is_no_charge = 0 OR (amount_cents = 0 AND category = 'A')),
  CHECK (adjusts_line_key IS NULL OR adjusts_line_key <> line_key)
);
CREATE INDEX quote_line_items_version ON quote_line_items(quote_version_id, sort_order);

-- Lines mutable only while parent version is draft.
CREATE TRIGGER quote_line_items_frozen_ins BEFORE INSERT ON quote_line_items
WHEN (SELECT status FROM quote_versions WHERE id = NEW.quote_version_id) IS NOT 'draft'
BEGIN SELECT RAISE(ABORT, 'quote_line_items: version is frozen (lines can only be added while draft)'); END;
CREATE TRIGGER quote_line_items_frozen_upd BEFORE UPDATE ON quote_line_items
WHEN (SELECT status FROM quote_versions WHERE id = OLD.quote_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'quote_line_items: version is frozen (accepted/superseded/sent versions are immutable)'); END;
CREATE TRIGGER quote_line_items_frozen_del BEFORE DELETE ON quote_line_items
WHEN (SELECT status FROM quote_versions WHERE id = OLD.quote_version_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'quote_line_items: version is frozen (accepted/superseded/sent versions are immutable)'); END;

-- Statutory caps (§6 Legal Safeguards; tests 24–25) enforced against the version's statutory schedule.
-- A and B lines: unit_rate_cents <= max and amount_cents <= quantity * max.
CREATE TRIGGER quote_line_items_statutory_cap_ins BEFORE INSERT ON quote_line_items
WHEN NEW.category IN ('A','B') AND NEW.is_pending = 0 AND (
  (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code) IS NULL
  OR COALESCE(NEW.unit_rate_cents, 0) > (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code)
  OR NEW.amount_cents > NEW.quantity * (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code))
BEGIN SELECT RAISE(ABORT, 'quote_line_items: statutory/electronic fee exceeds the statutory maximum'); END;
CREATE TRIGGER quote_line_items_statutory_cap_upd BEFORE UPDATE ON quote_line_items
WHEN NEW.category IN ('A','B') AND NEW.is_pending = 0 AND (
  (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code) IS NULL
  OR COALESCE(NEW.unit_rate_cents, 0) > (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code)
  OR NEW.amount_cents > NEW.quantity * (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN quote_versions v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.quote_version_id AND i.act_code = NEW.statutory_act_code))
BEGIN SELECT RAISE(ABORT, 'quote_line_items: statutory/electronic fee exceeds the statutory maximum'); END;

-- ---------------------------------------------------------------------------
-- quote_acceptances (§9.2, §14). Fully immutable. One per version. A revised version is accepted only with
-- its own row (or via the decrease-only basis on quote_versions). Prior rows are never touched (§9.4).
-- ---------------------------------------------------------------------------
CREATE TABLE quote_acceptances (
  id                     TEXT PRIMARY KEY,
  quote_version_id       TEXT NOT NULL UNIQUE REFERENCES quote_versions(id),
  request_id             TEXT NOT NULL REFERENCES appointment_requests(id),
  agreement_version_id   TEXT NOT NULL REFERENCES agreement_versions(id),
  agreement_text_hash    TEXT NOT NULL CHECK (length(agreement_text_hash) = 64),
  quote_snapshot_sha256  TEXT NOT NULL CHECK (length(quote_snapshot_sha256) = 64),
  accepted_total_cents   INTEGER NOT NULL CHECK (accepted_total_cents >= 0),
  accepted_is_provisional INTEGER NOT NULL CHECK (accepted_is_provisional IN (0,1)),
  checkbox_confirmed     INTEGER NOT NULL CHECK (checkbox_confirmed = 1),
  signer_name            TEXT NOT NULL,
  signature_type         TEXT NOT NULL CHECK (signature_type IN ('typed','drawn')),
  signature_document_id  TEXT REFERENCES documents(id),      -- drawn signature PNG in R2
  accepted_at            TEXT NOT NULL,
  ip_address             TEXT,
  user_agent             TEXT,
  portal_token_id        TEXT REFERENCES portal_tokens(id),   -- NULL for the initial acceptance at submission
  channel                TEXT NOT NULL CHECK (channel IN ('booking_form','portal')),
  CHECK (signature_type <> 'drawn' OR signature_document_id IS NOT NULL),
  CHECK (channel <> 'portal' OR portal_token_id IS NOT NULL)
);
CREATE INDEX quote_acceptances_request ON quote_acceptances(request_id);
CREATE TRIGGER quote_acceptances_no_update BEFORE UPDATE ON quote_acceptances
BEGIN SELECT RAISE(ABORT, 'quote_acceptances are immutable'); END;
CREATE TRIGGER quote_acceptances_no_delete BEFORE DELETE ON quote_acceptances
BEGIN SELECT RAISE(ABORT, 'quote_acceptances are immutable'); END;
CREATE TRIGGER quote_acceptances_insert_guard BEFORE INSERT ON quote_acceptances
WHEN NOT EXISTS (SELECT 1 FROM quote_versions v JOIN quotes q ON q.id = v.quote_id
                 WHERE v.id = NEW.quote_version_id AND v.status = 'sent' AND q.request_id = NEW.request_id
                   AND v.total_cents = NEW.accepted_total_cents AND v.is_provisional = NEW.accepted_is_provisional
                   AND v.snapshot_sha256 = NEW.quote_snapshot_sha256)
  OR NOT EXISTS (SELECT 1 FROM agreement_versions g WHERE g.id = NEW.agreement_version_id AND g.status = 'active'
                   AND g.body_sha256 = NEW.agreement_text_hash)
BEGIN SELECT RAISE(ABORT, 'quote_acceptances: version must be sent (unaccepted) and match snapshot/total; agreement must be the active version with matching hash'); END;

-- Convenience view: the accepted version per request (what confirmation/invoicing use).
CREATE VIEW v_request_accepted_quote AS
SELECT q.request_id, v.id AS quote_version_id, v.version_number, v.total_cents, v.is_provisional,
       v.acceptance_basis,
       COALESCE(a.id, v.relies_on_acceptance_id) AS effective_acceptance_id
FROM quotes q
JOIN quote_versions v ON v.quote_id = q.id AND v.status = 'accepted'
LEFT JOIN quote_acceptances a ON a.quote_version_id = v.id;

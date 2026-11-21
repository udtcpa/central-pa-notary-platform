-- 0005_audit_notifications_devices_portal.sql
-- Audit log, customer portal tokens, messaging, outbound notifications, Android devices & alarms,
-- idempotency keys, rate-limit fallback, Google Maps usage guard + place cache, backups.
-- Spec refs: §3.3, §9.2, §9.6, §12 (all), §16, §18, §20 (Maps billing protection), §23 tests 35–40, 44–48.

-- D1 enforces foreign keys by default (no PRAGMA needed; PRAGMA foreign_keys is not used in D1 migrations).

-- ---------------------------------------------------------------------------
-- Append-only audit log (§9.6 "All changes must be timestamped and recorded", §18).
-- Optional tamper-evidence: entry_hash = sha256(prev_hash || canonical_json(row)); computed by Worker.
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id            TEXT PRIMARY KEY,
  occurred_at   TEXT NOT NULL,
  actor_type    TEXT NOT NULL CHECK (actor_type IN ('admin','customer','system','device','engine')),
  actor_id      TEXT,                 -- admin_users.id | portal_tokens.id | devices.id | NULL for system
  action        TEXT NOT NULL,        -- e.g. 'request.status_changed', 'quote_version.created', 'invoice.issued'
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  request_id    TEXT,                 -- denormalized for per-request history (§10.3)
  before_json   TEXT CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json    TEXT CHECK (after_json IS NULL OR json_valid(after_json)),
  reason        TEXT,
  ip_address    TEXT,
  user_agent    TEXT,
  cf_ray        TEXT,
  prev_hash     TEXT,
  entry_hash    TEXT
);
CREATE INDEX audit_log_entity ON audit_log(entity_type, entity_id, occurred_at);
CREATE INDEX audit_log_request ON audit_log(request_id, occurred_at);
CREATE INDEX audit_log_time ON audit_log(occurred_at);
CREATE INDEX audit_log_actor ON audit_log(actor_type, actor_id, occurred_at);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- ---------------------------------------------------------------------------
-- Customer portal tokens (§3.3 expiring links, §18). Raw token (>=32 random bytes, base64url) is only
-- ever in the emailed/displayed link; DB stores SHA-256 hex. One request per token (no cross-customer access, test 44).
-- Link token is exchanged at POST /api/portal/session for a short-lived HttpOnly session cookie.
-- ---------------------------------------------------------------------------
CREATE TABLE portal_tokens (
  id              TEXT PRIMARY KEY,
  request_id      TEXT NOT NULL REFERENCES appointment_requests(id),
  customer_id     TEXT NOT NULL REFERENCES customers(id),
  token_sha256    TEXT NOT NULL UNIQUE CHECK (length(token_sha256) = 64),
  kind            TEXT NOT NULL CHECK (kind IN ('link','session')),
  parent_token_id TEXT REFERENCES portal_tokens(id),   -- session -> link it was exchanged from
  created_at      TEXT NOT NULL,
  created_by_type TEXT NOT NULL CHECK (created_by_type IN ('system','admin')),
  created_by_id   TEXT,
  expires_at      TEXT NOT NULL,
  revoked_at      TEXT,
  revoked_reason  TEXT,
  last_used_at    TEXT,
  use_count       INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  CHECK (expires_at > created_at),
  CHECK (kind = 'link' OR parent_token_id IS NOT NULL)
);
CREATE INDEX portal_tokens_request ON portal_tokens(request_id);

-- ---------------------------------------------------------------------------
-- Messages (§16). One conversation per request. Append-only (no edits/deletes).
-- Internal notes are a separate table (0001) and are never returned to the portal.
-- ---------------------------------------------------------------------------
CREATE TABLE messages (
  id                   TEXT PRIMARY KEY,
  request_id           TEXT NOT NULL REFERENCES appointment_requests(id),
  sender_type          TEXT NOT NULL CHECK (sender_type IN ('customer','admin','system')),
  sender_admin_id      TEXT REFERENCES admin_users(id),
  sender_portal_token_id TEXT REFERENCES portal_tokens(id),
  kind                 TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('general','info_request','proposal','revised_quote','agreement_link','confirmation','payment_link','invoice','receipt','completion','change_request')),
  body                 TEXT NOT NULL,
  related_entity_type  TEXT,
  related_entity_id    TEXT,
  created_at           TEXT NOT NULL,
  idempotency_key      TEXT UNIQUE,
  CHECK (sender_type <> 'admin' OR sender_admin_id IS NOT NULL)
);
CREATE INDEX messages_request ON messages(request_id, created_at);
CREATE TRIGGER messages_no_update BEFORE UPDATE ON messages
BEGIN SELECT RAISE(ABORT, 'messages are append-only'); END;
CREATE TRIGGER messages_no_delete BEFORE DELETE ON messages
BEGIN SELECT RAISE(ABORT, 'messages are append-only'); END;

-- Read receipts kept separately so messages stay append-only.
CREATE TABLE message_reads (
  message_id   TEXT NOT NULL REFERENCES messages(id),
  reader_type  TEXT NOT NULL CHECK (reader_type IN ('customer','admin')),
  read_at      TEXT NOT NULL,
  PRIMARY KEY (message_id, reader_type)
);

-- ---------------------------------------------------------------------------
-- Outbound notifications queue (§9.2 notify admin, §16 email without exposing private details).
-- dedupe_key prevents duplicate sends on retries.
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id               TEXT PRIMARY KEY,
  channel          TEXT NOT NULL CHECK (channel IN ('email')),
  recipient_type   TEXT NOT NULL CHECK (recipient_type IN ('customer','admin')),
  recipient_address TEXT NOT NULL,
  event_type       TEXT NOT NULL CHECK (event_type IN (
                      'request_acknowledgment','admin_new_request','quote_revised_material','quote_revised_decrease',
                      'more_info_needed','proposal','confirmation','declined','canceled','new_message',
                      'invoice_issued','receipt_issued','portal_link')),
  template         TEXT NOT NULL,
  provider         TEXT CHECK (provider IN ('resend')),   -- Resend chosen; pending account setup and domain verification (Q-EMAIL-1). Email flags stay off.
  request_id       TEXT REFERENCES appointment_requests(id),
  quote_version_id TEXT REFERENCES quote_versions(id),
  portal_token_id  TEXT REFERENCES portal_tokens(id),      -- link included in the email, if any (raw token never stored)
  payload_json     TEXT NOT NULL CHECK (json_valid(payload_json)),
  status           TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','suppressed')),
  suppressed_reason TEXT CHECK (suppressed_reason IN ('feature_flag_off','no_consent','duplicate','admin')),
  attempts         INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       TEXT,
  provider_message_id TEXT,
  dedupe_key       TEXT NOT NULL UNIQUE,
  created_at       TEXT NOT NULL,
  sent_at          TEXT
);
CREATE INDEX notifications_status ON notifications(status, created_at);
CREATE INDEX notifications_request ON notifications(request_id, created_at);
CREATE INDEX notifications_quote_version ON notifications(quote_version_id);
CREATE TRIGGER notifications_quote_revised_decrease_requires_version BEFORE INSERT ON notifications
WHEN NEW.event_type IN ('quote_revised_decrease','quote_revised_material') AND NEW.quote_version_id IS NULL
BEGIN SELECT RAISE(ABORT, 'notifications: quote revision notifications require quote_version_id'); END;

-- Feature flags (e.g. customer acknowledgment email via Resend, OFF until owner approves).
CREATE TABLE feature_flags (
  key          TEXT PRIMARY KEY,
  enabled      INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  description  TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  updated_by   TEXT REFERENCES admin_users(id)
);
INSERT INTO feature_flags (key, enabled, description, updated_at) VALUES
  ('email_customer_acknowledgment', 0, 'Send request-acknowledgment email with portal link via Resend. Resend is chosen; pending account setup and domain verification. When off, notification rows are recorded with status=suppressed, suppressed_reason=feature_flag_off. Also requires Worker var EMAIL_ENABLED=true.', '2026-11-21T06:00:00.000Z'),
  ('email_customer_updates', 0, 'Send customer emails for revised quotes, confirmations, invoices, receipts, new messages (§16). Off until Resend account setup and domain verification are done.', '2026-11-21T06:00:00.000Z'),
  ('email_admin_new_request', 0, 'Email the administrator on new requests (in addition to Android alarm). Off by default.', '2026-11-21T06:00:00.000Z');

-- ---------------------------------------------------------------------------
-- Android devices (§12, §18 authorized registration + revocation, tests 35–40).
-- Enrollment: an admin (behind Cloudflare Access) mints a one-time code; the app exchanges it at
-- POST /api/device/enroll for a long-lived device credential (stored hashed). Revocation is immediate.
-- ---------------------------------------------------------------------------
CREATE TABLE device_enrollment_codes (
  id                  TEXT PRIMARY KEY,
  code_sha256         TEXT NOT NULL UNIQUE CHECK (length(code_sha256) = 64),
  label               TEXT,
  created_by_user_id  TEXT NOT NULL REFERENCES admin_users(id),
  created_at          TEXT NOT NULL,
  expires_at          TEXT NOT NULL,
  used_at             TEXT,
  used_by_device_id   TEXT REFERENCES devices(id),
  CHECK (expires_at > created_at),
  CHECK ((used_at IS NULL) = (used_by_device_id IS NULL))
);
-- One-time use: once used, the row is frozen.
CREATE TRIGGER device_enrollment_codes_single_use BEFORE UPDATE ON device_enrollment_codes
WHEN OLD.used_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'device_enrollment_codes: code already used'); END;

CREATE TABLE devices (
  id                   TEXT PRIMARY KEY,
  label                TEXT NOT NULL,
  platform             TEXT NOT NULL DEFAULT 'android' CHECK (platform IN ('android')),
  admin_user_id        TEXT NOT NULL REFERENCES admin_users(id),     -- whose alarms this device receives
  enrolled_by_user_id  TEXT NOT NULL REFERENCES admin_users(id),     -- copied from device_enrollment_codes.created_by_user_id
  enrollment_code_id   TEXT NOT NULL UNIQUE REFERENCES device_enrollment_codes(id),
  credential_sha256    TEXT NOT NULL UNIQUE CHECK (length(credential_sha256) = 64),
  fcm_token            TEXT UNIQUE,
  fcm_token_updated_at TEXT,
  app_version          TEXT,
  os_version           TEXT,
  model                TEXT,
  enrolled_at          TEXT NOT NULL,
  last_seen_at         TEXT,
  revoked_at           TEXT,
  revoked_by_user_id   TEXT REFERENCES admin_users(id),
  revoked_reason       TEXT,
  CHECK ((revoked_at IS NULL) = (revoked_by_user_id IS NULL))
);
CREATE INDEX devices_active ON devices(revoked_at);
-- Revocation is one-way.
CREATE TRIGGER devices_revocation_one_way BEFORE UPDATE OF revoked_at ON devices
WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at
BEGIN SELECT RAISE(ABORT, 'devices: revocation cannot be undone; enroll again'); END;
CREATE TRIGGER devices_no_delete BEFORE DELETE ON devices
BEGIN SELECT RAISE(ABORT, 'devices: revoke instead of delete'); END;

-- Alarm settings (§12.2). device_id NULL = global default; a device row overrides.
-- Numeric defaults are NOT specified by the spec -> NULL means "use app default" (OPEN_QUESTIONS Q-ALARM-1).
CREATE TABLE alarm_settings (
  id                      TEXT PRIMARY KEY,
  device_id               TEXT UNIQUE REFERENCES devices(id),
  enabled                 INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  mode                    TEXT NOT NULL DEFAULT 'all' CHECK (mode IN ('all','asap_only')),
  quiet_mode              INTEGER NOT NULL DEFAULT 0 CHECK (quiet_mode IN (0,1)),
  ringtone_uri            TEXT,
  vibration               INTEGER NOT NULL DEFAULT 1 CHECK (vibration IN (0,1)),
  repeat_enabled          INTEGER NOT NULL DEFAULT 1 CHECK (repeat_enabled IN (0,1)),
  repeat_interval_seconds INTEGER CHECK (repeat_interval_seconds > 0),
  max_realerts            INTEGER CHECK (max_realerts >= 0),
  alarm_duration_seconds  INTEGER CHECK (alarm_duration_seconds > 0),
  snooze_minutes          INTEGER CHECK (snooze_minutes > 0),
  updated_at              TEXT NOT NULL,
  updated_by_user_id      TEXT REFERENCES admin_users(id)
);
CREATE UNIQUE INDEX alarm_settings_one_global ON alarm_settings((device_id IS NULL)) WHERE device_id IS NULL;

-- ---------------------------------------------------------------------------
-- Alarm events (§12.1, §12.3 Duplicate Protection, tests 35–38, 40).
-- One row per (request, device, type, attempt). Server-generated
--   idempotency_key = '{request_id}:{device_id}:{type}:{attempt}'
-- FCM retries of the same send reuse the same row/key. Each re-alert is a NEW row, type 'realert', attempt+1.
-- 'test' alarms have no request; their key uses the literal 'test' + test id in place of request_id.
-- status_rank: server keeps the highest; ties keep the first (enforced by trigger below):
--   sent=0, delivered=1, rang=2, suppressed_mode=2, suppressed_disabled=2, stale=2,
--   snoozed=3, timed_out=4, acknowledged=5, opened=6
-- Every device report is ALSO appended to alarm_event_reports regardless of whether it changed status.
-- NOTHING here can change appointment_requests.status: acknowledge/open never confirms (§12.1, test 36).
-- ---------------------------------------------------------------------------
CREATE TABLE alarm_events (
  id                 TEXT PRIMARY KEY,
  request_id         TEXT REFERENCES appointment_requests(id),
  device_id          TEXT NOT NULL REFERENCES devices(id),
  type               TEXT NOT NULL CHECK (type IN ('new_request','realert','test')),
  attempt            INTEGER NOT NULL CHECK (attempt >= 1),
  idempotency_key    TEXT NOT NULL UNIQUE,
  priority           TEXT NOT NULL CHECK (priority IN ('asap','normal')),
  status             TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','delivered','rang','suppressed_mode','suppressed_disabled','stale','snoozed','timed_out','acknowledged','opened')),
  status_rank        INTEGER NOT NULL DEFAULT 0,
  fcm_message_id     TEXT,
  fcm_error          TEXT,
  created_at         TEXT NOT NULL,
  sent_at            TEXT,
  delivered_at       TEXT,
  rang_at            TEXT,
  snoozed_until      TEXT,
  acknowledged_at    TEXT,
  opened_at          TEXT,
  timed_out_at       TEXT,
  suppressed_at      TEXT,
  suppressed_reason  TEXT CHECK (suppressed_reason IN ('mode','disabled')),
  stale_at           TEXT,
  CHECK (type = 'test' OR request_id IS NOT NULL),              -- each alarm tied to an existing request (§12.3)
  CHECK (type <> 'test' OR request_id IS NULL),
  CHECK (type <> 'new_request' OR attempt = 1),
  CHECK (type <> 'realert' OR attempt >= 2),
  CHECK (type = 'test' OR idempotency_key = request_id || ':' || device_id || ':' || type || ':' || attempt),
  CHECK (status_rank = CASE status
           WHEN 'sent' THEN 0 WHEN 'delivered' THEN 1
           WHEN 'rang' THEN 2 WHEN 'suppressed_mode' THEN 2 WHEN 'suppressed_disabled' THEN 2 WHEN 'stale' THEN 2
           WHEN 'snoozed' THEN 3 WHEN 'timed_out' THEN 4 WHEN 'acknowledged' THEN 5 WHEN 'opened' THEN 6 END),
  CHECK ((suppressed_reason IS NULL) = (suppressed_at IS NULL))
);
CREATE UNIQUE INDEX alarm_events_unique_attempt ON alarm_events(request_id, device_id, type, attempt) WHERE request_id IS NOT NULL;
CREATE INDEX alarm_events_device_status ON alarm_events(device_id, status_rank, created_at);
CREATE INDEX alarm_events_request ON alarm_events(request_id);
-- Keep-highest rule: a status change to an equal-or-lower rank is silently ignored (idempotent, out-of-order safe).
CREATE TRIGGER alarm_events_keep_highest_status BEFORE UPDATE OF status, status_rank ON alarm_events
WHEN NEW.status_rank <= OLD.status_rank AND NEW.status IS NOT OLD.status
BEGIN SELECT RAISE(IGNORE); END;
-- Identity columns never change.
CREATE TRIGGER alarm_events_identity_immutable BEFORE UPDATE ON alarm_events
WHEN NEW.request_id IS NOT OLD.request_id OR NEW.device_id IS NOT OLD.device_id OR NEW.type IS NOT OLD.type
  OR NEW.attempt IS NOT OLD.attempt OR NEW.idempotency_key IS NOT OLD.idempotency_key
BEGIN SELECT RAISE(ABORT, 'alarm_events: identity columns are immutable'); END;
CREATE TRIGGER alarm_events_no_delete BEFORE DELETE ON alarm_events
BEGIN SELECT RAISE(ABORT, 'alarm_events: history is retained (notification history §12.2)'); END;

-- Every raw device report (append-only), whether or not it advanced alarm_events.status.
CREATE TABLE alarm_event_reports (
  id                  TEXT PRIMARY KEY,
  alarm_event_id      TEXT NOT NULL REFERENCES alarm_events(id),
  device_id           TEXT NOT NULL REFERENCES devices(id),
  reported_status     TEXT NOT NULL CHECK (reported_status IN ('delivered','rang','suppressed_mode','suppressed_disabled','stale','snoozed','timed_out','acknowledged','opened')),
  device_occurred_at  TEXT NOT NULL,     -- device clock
  received_at         TEXT NOT NULL,     -- server clock
  snoozed_until       TEXT,
  applied             INTEGER NOT NULL CHECK (applied IN (0,1)),  -- 1 if it raised status_rank
  client_report_id    TEXT,              -- device-generated ULID; dedupes offline replay
  details_json        TEXT CHECK (details_json IS NULL OR json_valid(details_json)),
  UNIQUE (device_id, client_report_id)
);
CREATE INDEX alarm_event_reports_event ON alarm_event_reports(alarm_event_id, received_at);
CREATE TRIGGER alarm_event_reports_no_update BEFORE UPDATE ON alarm_event_reports
BEGIN SELECT RAISE(ABORT, 'alarm_event_reports is append-only'); END;
CREATE TRIGGER alarm_event_reports_no_delete BEFORE DELETE ON alarm_event_reports
BEGIN SELECT RAISE(ABORT, 'alarm_event_reports is append-only'); END;

-- ---------------------------------------------------------------------------
-- Idempotency keys for submit + money endpoints (Idempotency-Key header).
-- Same (scope,key) + same request_sha256 => replay stored response; different hash => 409.
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys (
  scope            TEXT NOT NULL,     -- e.g. 'public.request_submit', 'admin.payment_create'
  key              TEXT NOT NULL CHECK (length(key) BETWEEN 16 AND 128),
  request_sha256   TEXT NOT NULL CHECK (length(request_sha256) = 64),
  status           TEXT NOT NULL CHECK (status IN ('in_progress','completed')),
  response_status  INTEGER,
  response_json    TEXT CHECK (response_json IS NULL OR json_valid(response_json)),
  resource_type    TEXT,
  resource_id      TEXT,
  created_at       TEXT NOT NULL,
  expires_at       TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);
CREATE INDEX idempotency_keys_expiry ON idempotency_keys(expires_at);

-- Fallback rate-limit buckets (primary: Workers Rate Limiting binding). Keys are hashed (no raw IPs).
CREATE TABLE rate_limit_buckets (
  bucket_key    TEXT NOT NULL,        -- sha256(route || ip/token)
  window_start  TEXT NOT NULL,
  count         INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (bucket_key, window_start)
);

-- ---------------------------------------------------------------------------
-- Google Maps billing protection (§20) and Maps Platform terms (Q-MAPS-1).
-- Route distance and duration are NOT cached across requests: there is no route_cache.
-- The computed result (miles_x100, duration, computed_at, maps request id) is stored on
-- the appointment request and the quote version it was computed for.
-- place_id may be kept indefinitely. lat/lng must expire no more than 30 days after fetch.
-- This table has no distance or duration columns.
-- maps_usage_daily.usage_date = 'template' holds the configured caps (not a calendar day).
-- Seeded caps: routes 100, places_autocomplete 300, places_details 300.
-- The Worker stops Routes calls at about 80/day. At a cap, travel is pending review.
-- ---------------------------------------------------------------------------
CREATE TABLE maps_usage_daily (
  usage_date    TEXT NOT NULL,        -- YYYY-MM-DD (America/New_York), or 'template' for the configured cap
  api           TEXT NOT NULL CHECK (api IN ('places_autocomplete','places_details','routes')),
  call_count    INTEGER NOT NULL DEFAULT 0 CHECK (call_count >= 0),
  daily_cap     INTEGER NOT NULL CHECK (daily_cap >= 0),   -- when reached, travel is pending review (manual pricing)
  PRIMARY KEY (usage_date, api)
);
CREATE TABLE place_cache (
  place_id    TEXT PRIMARY KEY,     -- Google place id; may be kept indefinitely
  lat         REAL,
  lng         REAL,
  fetched_at  TEXT NOT NULL,
  expires_at  TEXT,                 -- required when lat/lng are present; <= 30 days after fetched_at
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK (lat IS NULL OR expires_at IS NOT NULL),
  CHECK (expires_at IS NULL OR (
    julianday(expires_at) > julianday(fetched_at)
    AND julianday(expires_at) - julianday(fetched_at) <= 30
  ))
);

-- QR codes for signs (§5.3 stable URL, printable sign; frontend /qr-signs).
CREATE TABLE qr_codes (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,     -- used in stable URL https://book.centralpanotary.com/q/{code}
  location_id   TEXT NOT NULL REFERENCES locations(id),
  service_type_code TEXT NOT NULL REFERENCES service_types(code),
  label         TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT NOT NULL,
  created_by    TEXT NOT NULL REFERENCES admin_users(id),
  sign_document_id TEXT REFERENCES documents(id)
);

-- Backups & exports (§17 export, §18 backups, tests 46–47).
CREATE TABLE backup_runs (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('d1_export','r2_manifest','customer_export','business_export','restore_test')),
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  status        TEXT NOT NULL CHECK (status IN ('running','succeeded','failed')),
  r2_key        TEXT,
  sha256        TEXT,
  byte_size     INTEGER,
  requested_by  TEXT REFERENCES admin_users(id),
  error         TEXT
);

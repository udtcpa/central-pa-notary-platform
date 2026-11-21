-- 0007_qr_scan_log.sql
-- One row per GET /q/{code} that is under the rate limit.
-- Raw IPs are not stored. outcome matches the redirect the customer received.

CREATE TABLE qr_scan_log (
  id           TEXT PRIMARY KEY,
  code         TEXT NOT NULL,
  qr_code_id   TEXT REFERENCES qr_codes(id),
  outcome      TEXT NOT NULL CHECK (outcome IN ('redirect','unknown','location_inactive')),
  scanned_at   TEXT NOT NULL,
  ip_hash      TEXT NOT NULL
);
CREATE INDEX qr_scan_log_code ON qr_scan_log(code, scanned_at);
CREATE TRIGGER qr_scan_log_no_update BEFORE UPDATE ON qr_scan_log
BEGIN SELECT RAISE(ABORT, 'qr_scan_log is append-only'); END;
CREATE TRIGGER qr_scan_log_no_delete BEFORE DELETE ON qr_scan_log
BEGIN SELECT RAISE(ABORT, 'qr_scan_log is append-only'); END;

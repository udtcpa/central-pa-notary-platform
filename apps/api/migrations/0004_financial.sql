-- 0004_financial.sql
-- Payment-method settings (display only), invoices + lines, payments, refunds, receipts, documents (PDFs in R2),
-- gapless number sequences, balance views.
-- Spec refs: §7.2 (service completed), §8 ("Never charge statutory notarial fees for acts that were not performed"),
-- §15 (all), §18 (no card data), §19 (manual payment recording initially), §21, §23 tests 34, 41–43.
-- Rules: append-only / void-not-delete; issued invoices & receipts are immutable except void (+ PDF link once);
-- invoice and receipt numbers are sequential with no gaps (trigger-enforced).

-- D1 enforces foreign keys by default (no PRAGMA needed; PRAGMA foreign_keys is not used in D1 migrations).

-- Accepted payment methods (display only). Payments are recorded manually: no processor
-- integration and no card/bank numbers stored (§18, §19). Codes are a closed set (Q-FIN-1).
-- There is no 'other' code. Seeded in seeds/0001; admin may disable a code, never delete it.
CREATE TABLE payment_methods (
  code          TEXT PRIMARY KEY CHECK (code IN (
                  'stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check')),
  label         TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  instructions  TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT REFERENCES admin_users(id)
);
CREATE TRIGGER payment_methods_no_delete BEFORE DELETE ON payment_methods
BEGIN SELECT RAISE(ABORT, 'payment_methods: deactivate instead of delete (referenced by payments)'); END;

-- Starting numbers for gapless sequences (owner may want to continue an existing series).
CREATE TABLE number_sequences (
  name         TEXT PRIMARY KEY CHECK (name IN ('invoice','receipt')),
  start_value  INTEGER NOT NULL CHECK (start_value >= 1)
);
INSERT INTO number_sequences (name, start_value) VALUES ('invoice', 1), ('receipt', 1);
CREATE TRIGGER number_sequences_locked BEFORE UPDATE ON number_sequences
WHEN EXISTS (SELECT 1 FROM invoices WHERE invoice_number IS NOT NULL) OR EXISTS (SELECT 1 FROM receipts)
BEGIN SELECT RAISE(ABORT, 'number_sequences: cannot change after numbers have been issued'); END;

-- Generated documents (PDFs etc.) stored in R2. Append-only registry.
CREATE TABLE documents (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('quote','agreement','invoice','receipt','qr_sign','signature','export','other')),
  entity_type      TEXT NOT NULL,
  entity_id        TEXT NOT NULL,
  r2_key           TEXT NOT NULL UNIQUE,
  sha256           TEXT NOT NULL CHECK (length(sha256) = 64),
  byte_size        INTEGER NOT NULL CHECK (byte_size >= 0),
  content_type     TEXT NOT NULL,
  template_version TEXT,
  customer_visible INTEGER NOT NULL DEFAULT 0 CHECK (customer_visible IN (0,1)),
  generated_at     TEXT NOT NULL,
  generated_by_type TEXT NOT NULL CHECK (generated_by_type IN ('admin','customer','system')),
  generated_by_id  TEXT
);
CREATE INDEX documents_entity ON documents(entity_type, entity_id, generated_at);
CREATE TRIGGER documents_no_update BEFORE UPDATE ON documents
BEGIN SELECT RAISE(ABORT, 'documents are append-only'); END;
CREATE TRIGGER documents_no_delete BEFORE DELETE ON documents
BEGIN SELECT RAISE(ABORT, 'documents are append-only'); END;

-- ---------------------------------------------------------------------------
-- Invoices (§15). Distinct from quotes; an automated quote is never a receipt (§15).
-- status: draft (editable, no number) -> issued (numbered, frozen) -> void. Draft can be voided (discarded).
-- Correction (§15.3): void the original (reason) and issue a new invoice with corrects_invoice_id.
-- ---------------------------------------------------------------------------
CREATE TABLE invoices (
  id                          TEXT PRIMARY KEY,
  invoice_number              INTEGER UNIQUE,
  status                      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')),
  request_id                  TEXT NOT NULL REFERENCES appointment_requests(id),
  customer_id                 TEXT NOT NULL REFERENCES customers(id),
  quote_version_id            TEXT REFERENCES quote_versions(id),        -- accepted basis
  statutory_fee_schedule_id   TEXT NOT NULL REFERENCES statutory_fee_schedules(id),
  business_settings_version_id TEXT NOT NULL REFERENCES business_settings_versions(id), -- §15.1 header snapshot
  bill_to_name                TEXT NOT NULL,       -- paying party (§15.2)
  bill_to_email               TEXT,
  bill_to_address             TEXT,
  bill_to_party_id            TEXT REFERENCES appointment_parties(id),
  customer_name               TEXT NOT NULL,
  service_date                TEXT,                -- YYYY-MM-DD local
  meeting_location_text       TEXT,
  subtotal_statutory_cents            INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_statutory_cents >= 0),
  subtotal_electronic_cents           INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_electronic_cents >= 0),
  subtotal_travel_coordination_cents  INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_travel_coordination_cents >= 0),
  subtotal_optional_services_cents    INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_optional_services_cents >= 0),
  subtotal_discounts_cents            INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_discounts_cents <= 0),
  total_cents                 INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  notes_customer              TEXT,
  -- Ordered, enabled payment methods snapshotted at issue. Immutable afterward.
  -- JSON array of {code, label, enabled, instructions, sort_order}.
  accepted_payment_methods_json TEXT CHECK (accepted_payment_methods_json IS NULL OR (json_valid(accepted_payment_methods_json) AND json_type(accepted_payment_methods_json) = 'array')),
  corrects_invoice_id         TEXT REFERENCES invoices(id),
  created_at                  TEXT NOT NULL,
  created_by                  TEXT NOT NULL REFERENCES admin_users(id),
  issued_at                   TEXT,
  issued_by                   TEXT REFERENCES admin_users(id),
  due_date                    TEXT,
  voided_at                   TEXT,
  voided_by                   TEXT REFERENCES admin_users(id),
  void_reason                 TEXT,
  pdf_document_id             TEXT REFERENCES documents(id),
  idempotency_key             TEXT UNIQUE,
  CHECK (total_cents = subtotal_statutory_cents + subtotal_electronic_cents + subtotal_travel_coordination_cents + subtotal_optional_services_cents + subtotal_discounts_cents),
  CHECK (status = 'draft' OR status = 'void' OR (invoice_number IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)),
  CHECK (status <> 'draft' OR invoice_number IS NULL),
  CHECK (status <> 'void' OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)),
  CHECK (status <> 'issued' OR accepted_payment_methods_json IS NOT NULL)
);
CREATE INDEX invoices_request ON invoices(request_id);
CREATE INDEX invoices_customer ON invoices(customer_id, created_at);
CREATE INDEX invoices_status ON invoices(status, issued_at);

CREATE TRIGGER invoices_insert_guard BEFORE INSERT ON invoices
WHEN NEW.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'invoices: insert as draft, then issue'); END;

-- Gapless sequential numbering at issue time.
CREATE TRIGGER invoices_issue_number_guard BEFORE UPDATE OF status ON invoices
WHEN OLD.status = 'draft' AND NEW.status = 'issued' AND NEW.invoice_number IS NOT
     COALESCE((SELECT MAX(invoice_number) FROM invoices), (SELECT start_value - 1 FROM number_sequences WHERE name = 'invoice')) + 1
BEGIN SELECT RAISE(ABORT, 'invoices: invoice_number must be the next sequential number'); END;

-- The Worker copies the ordered, enabled payment methods onto the invoice in the same UPDATE that issues it.
CREATE TRIGGER invoices_snapshot_payment_methods BEFORE UPDATE OF status ON invoices
WHEN OLD.status = 'draft' AND NEW.status = 'issued' AND NEW.accepted_payment_methods_json IS NULL
BEGIN SELECT RAISE(ABORT, 'invoices: accepted payment methods must be snapshotted at issue'); END;

-- Correction target must be void (void original first in the same batch).
CREATE TRIGGER invoices_correction_guard BEFORE UPDATE OF status ON invoices
WHEN NEW.status = 'issued' AND NEW.corrects_invoice_id IS NOT NULL
 AND (SELECT status FROM invoices WHERE id = NEW.corrects_invoice_id) IS NOT 'void'
BEGIN SELECT RAISE(ABORT, 'invoices: the invoice being corrected must be voided first'); END;

-- Issued/void invoices are frozen; allowed: issued->void (+void fields), pdf_document_id set once.
CREATE TRIGGER invoices_frozen BEFORE UPDATE ON invoices
WHEN OLD.status <> 'draft' AND NOT (
      NEW.id = OLD.id AND NEW.invoice_number IS OLD.invoice_number
  AND NEW.request_id IS OLD.request_id AND NEW.customer_id IS OLD.customer_id
  AND NEW.quote_version_id IS OLD.quote_version_id AND NEW.statutory_fee_schedule_id IS OLD.statutory_fee_schedule_id
  AND NEW.business_settings_version_id IS OLD.business_settings_version_id
  AND NEW.bill_to_name IS OLD.bill_to_name AND NEW.bill_to_email IS OLD.bill_to_email
  AND NEW.bill_to_address IS OLD.bill_to_address AND NEW.bill_to_party_id IS OLD.bill_to_party_id
  AND NEW.customer_name IS OLD.customer_name AND NEW.service_date IS OLD.service_date
  AND NEW.meeting_location_text IS OLD.meeting_location_text
  AND NEW.subtotal_statutory_cents IS OLD.subtotal_statutory_cents
  AND NEW.subtotal_electronic_cents IS OLD.subtotal_electronic_cents
  AND NEW.subtotal_travel_coordination_cents IS OLD.subtotal_travel_coordination_cents
  AND NEW.subtotal_optional_services_cents IS OLD.subtotal_optional_services_cents
  AND NEW.subtotal_discounts_cents IS OLD.subtotal_discounts_cents
  AND NEW.total_cents IS OLD.total_cents AND NEW.notes_customer IS OLD.notes_customer
  AND NEW.accepted_payment_methods_json IS OLD.accepted_payment_methods_json
  AND NEW.corrects_invoice_id IS OLD.corrects_invoice_id AND NEW.created_at IS OLD.created_at
  AND NEW.created_by IS OLD.created_by AND NEW.issued_at IS OLD.issued_at AND NEW.issued_by IS OLD.issued_by
  AND NEW.due_date IS OLD.due_date AND NEW.idempotency_key IS OLD.idempotency_key
  AND ( (NEW.status = OLD.status AND NEW.voided_at IS OLD.voided_at AND NEW.voided_by IS OLD.voided_by AND NEW.void_reason IS OLD.void_reason)
     OR (OLD.status = 'issued' AND NEW.status = 'void') )
  AND (NEW.pdf_document_id IS OLD.pdf_document_id OR OLD.pdf_document_id IS NULL))
BEGIN SELECT RAISE(ABORT, 'invoices: issued/void invoices are immutable (void or issue a corrected invoice)'); END;
CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices
BEGIN SELECT RAISE(ABORT, 'invoices: void instead of delete'); END;

CREATE TABLE invoice_line_items (
  id                  TEXT PRIMARY KEY,
  invoice_id          TEXT NOT NULL REFERENCES invoices(id),
  line_key            TEXT NOT NULL,
  category            TEXT NOT NULL CHECK (category IN ('A','B','C','D','E')),
  code                TEXT NOT NULL,
  description         TEXT NOT NULL,
  quantity            INTEGER NOT NULL CHECK (quantity >= 0),
  quantity_unit       TEXT NOT NULL CHECK (quantity_unit IN ('each','individual','signature','copy','page','page_copy','mile_x100','act','package','minute','flat')),
  unit_rate_cents     INTEGER CHECK (unit_rate_cents >= 0),
  amount_cents        INTEGER NOT NULL,                 -- invoices have no pending lines
  statutory_act_code  TEXT CHECK (statutory_act_code IN ('acknowledgment_first_individual','acknowledgment_additional_individual','oath_affirmation','verification_on_oath','witness_signature','certified_copy','protest_negotiable_instrument','electronic_notarial_additional')),
  -- §8/§21/test 34: statutory (A/B) charges only for acts the admin explicitly confirms were performed, for
  -- BILLING purposes. This is not a notarial journal entry.
  billing_confirmed_by_admin INTEGER NOT NULL DEFAULT 0 CHECK (billing_confirmed_by_admin IN (0,1)),
  source_quote_line_item_id TEXT REFERENCES quote_line_items(id),
  adjusts_line_key    TEXT,
  reason              TEXT,
  sort_order          INTEGER NOT NULL DEFAULT 0,
  UNIQUE (invoice_id, line_key),
  CHECK (category = 'E' OR amount_cents >= 0),
  CHECK (category <> 'E' OR (amount_cents <= 0 AND reason IS NOT NULL)),
  CHECK (category NOT IN ('A','B') OR (statutory_act_code IS NOT NULL AND billing_confirmed_by_admin = 1)),
  CHECK (category <> 'B' OR statutory_act_code = 'electronic_notarial_additional')
);
CREATE INDEX invoice_line_items_invoice ON invoice_line_items(invoice_id, sort_order);
CREATE TRIGGER invoice_line_items_frozen_ins BEFORE INSERT ON invoice_line_items
WHEN (SELECT status FROM invoices WHERE id = NEW.invoice_id) IS NOT 'draft'
BEGIN SELECT RAISE(ABORT, 'invoice_line_items: invoice is not draft'); END;
CREATE TRIGGER invoice_line_items_frozen_upd BEFORE UPDATE ON invoice_line_items
WHEN (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'invoice_line_items: invoice is not draft'); END;
CREATE TRIGGER invoice_line_items_frozen_del BEFORE DELETE ON invoice_line_items
WHEN (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'draft'
BEGIN SELECT RAISE(ABORT, 'invoice_line_items: invoice is not draft'); END;
CREATE TRIGGER invoice_line_items_statutory_cap BEFORE INSERT ON invoice_line_items
WHEN NEW.category IN ('A','B') AND (
  (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN invoices v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.invoice_id AND i.act_code = NEW.statutory_act_code) IS NULL
  OR COALESCE(NEW.unit_rate_cents,0) > (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN invoices v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.invoice_id AND i.act_code = NEW.statutory_act_code)
  OR NEW.amount_cents > NEW.quantity * (SELECT i.max_fee_cents FROM statutory_fee_items i JOIN invoices v ON v.statutory_fee_schedule_id = i.schedule_id
     WHERE v.id = NEW.invoice_id AND i.act_code = NEW.statutory_act_code))
BEGIN SELECT RAISE(ABORT, 'invoice_line_items: statutory/electronic fee exceeds the statutory maximum'); END;
-- Invoice cannot be issued unless header subtotals equal the sum of its lines.
CREATE TRIGGER invoices_issue_totals_guard BEFORE UPDATE OF status ON invoices
WHEN OLD.status = 'draft' AND NEW.status = 'issued' AND (
     NEW.subtotal_statutory_cents           <> (SELECT COALESCE(SUM(amount_cents),0) FROM invoice_line_items WHERE invoice_id = NEW.id AND category = 'A')
  OR NEW.subtotal_electronic_cents          <> (SELECT COALESCE(SUM(amount_cents),0) FROM invoice_line_items WHERE invoice_id = NEW.id AND category = 'B')
  OR NEW.subtotal_travel_coordination_cents <> (SELECT COALESCE(SUM(amount_cents),0) FROM invoice_line_items WHERE invoice_id = NEW.id AND category = 'C')
  OR NEW.subtotal_optional_services_cents   <> (SELECT COALESCE(SUM(amount_cents),0) FROM invoice_line_items WHERE invoice_id = NEW.id AND category = 'D')
  OR NEW.subtotal_discounts_cents           <> (SELECT COALESCE(SUM(amount_cents),0) FROM invoice_line_items WHERE invoice_id = NEW.id AND category = 'E'))
BEGIN SELECT RAISE(ABORT, 'invoices: subtotals must equal the sum of line items at issue'); END;

-- ---------------------------------------------------------------------------
-- Payments (§15.2: partial, multiple, multiple paying parties). Manual recording (§19). No card data (§18).
-- Only mutation: recorded -> void (with reason). Never deleted.
-- ---------------------------------------------------------------------------
CREATE TABLE payments (
  id               TEXT PRIMARY KEY,
  invoice_id       TEXT NOT NULL REFERENCES invoices(id),
  payer_name       TEXT NOT NULL,
  payer_party_id   TEXT REFERENCES appointment_parties(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  method_code      TEXT NOT NULL CHECK (method_code IN (
                     'stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check'))
                   REFERENCES payment_methods(code),
  reference        TEXT CHECK (reference IS NULL OR length(reference) <= 100),  -- e.g. check number; NEVER card numbers
  received_at      TEXT NOT NULL,
  note             TEXT,
  status           TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','void')),
  recorded_by      TEXT NOT NULL REFERENCES admin_users(id),
  created_at       TEXT NOT NULL,
  voided_at        TEXT,
  voided_by        TEXT REFERENCES admin_users(id),
  void_reason      TEXT,
  idempotency_key  TEXT NOT NULL UNIQUE,
  CHECK (status <> 'void' OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)),
  CHECK (reference IS NULL OR reference NOT GLOB '*[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]*') -- reject 13+ digit runs (card-like)
);
CREATE INDEX payments_invoice ON payments(invoice_id, received_at);
CREATE TRIGGER payments_insert_guard BEFORE INSERT ON payments
WHEN NEW.status <> 'recorded' OR (SELECT status FROM invoices WHERE id = NEW.invoice_id) IS NOT 'issued'
BEGIN SELECT RAISE(ABORT, 'payments: can only record against an issued (non-void) invoice'); END;
CREATE TRIGGER payments_void_only BEFORE UPDATE ON payments
WHEN NOT (OLD.status = 'recorded' AND NEW.status = 'void'
  AND NEW.invoice_id IS OLD.invoice_id AND NEW.payer_name IS OLD.payer_name AND NEW.payer_party_id IS OLD.payer_party_id
  AND NEW.amount_cents IS OLD.amount_cents AND NEW.method_code IS OLD.method_code AND NEW.reference IS OLD.reference
  AND NEW.received_at IS OLD.received_at AND NEW.note IS OLD.note AND NEW.recorded_by IS OLD.recorded_by
  AND NEW.created_at IS OLD.created_at AND NEW.idempotency_key IS OLD.idempotency_key)
BEGIN SELECT RAISE(ABORT, 'payments: only recorded->void is allowed'); END;
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'payments: void instead of delete'); END;

-- Refunds (§15.2). Sum of non-void refunds on a payment cannot exceed the payment.
CREATE TABLE refunds (
  id               TEXT PRIMARY KEY,
  payment_id       TEXT NOT NULL REFERENCES payments(id),
  invoice_id       TEXT NOT NULL REFERENCES invoices(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  method_code      TEXT NOT NULL CHECK (method_code IN (
                     'stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check'))
                   REFERENCES payment_methods(code),
  reason           TEXT NOT NULL,
  reference        TEXT CHECK (reference IS NULL OR length(reference) <= 100),
  refunded_at      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','void')),
  recorded_by      TEXT NOT NULL REFERENCES admin_users(id),
  created_at       TEXT NOT NULL,
  voided_at        TEXT,
  voided_by        TEXT REFERENCES admin_users(id),
  void_reason      TEXT,
  idempotency_key  TEXT NOT NULL UNIQUE,
  CHECK (status <> 'void' OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL))
);
CREATE INDEX refunds_payment ON refunds(payment_id);
CREATE TRIGGER refunds_insert_guard BEFORE INSERT ON refunds
WHEN NEW.status <> 'recorded'
  OR NOT EXISTS (SELECT 1 FROM payments p WHERE p.id = NEW.payment_id AND p.invoice_id = NEW.invoice_id AND p.status = 'recorded')
  OR NEW.amount_cents + (SELECT COALESCE(SUM(amount_cents),0) FROM refunds WHERE payment_id = NEW.payment_id AND status = 'recorded')
     > (SELECT amount_cents FROM payments WHERE id = NEW.payment_id)
BEGIN SELECT RAISE(ABORT, 'refunds: payment must be recorded on this invoice and refunds cannot exceed the payment'); END;
CREATE TRIGGER refunds_void_only BEFORE UPDATE ON refunds
WHEN NOT (OLD.status = 'recorded' AND NEW.status = 'void'
  AND NEW.payment_id IS OLD.payment_id AND NEW.invoice_id IS OLD.invoice_id AND NEW.amount_cents IS OLD.amount_cents
  AND NEW.method_code IS OLD.method_code AND NEW.reason IS OLD.reason AND NEW.reference IS OLD.reference
  AND NEW.refunded_at IS OLD.refunded_at AND NEW.recorded_by IS OLD.recorded_by AND NEW.created_at IS OLD.created_at
  AND NEW.idempotency_key IS OLD.idempotency_key)
BEGIN SELECT RAISE(ABORT, 'refunds: only recorded->void is allowed'); END;
CREATE TRIGGER refunds_no_delete BEFORE DELETE ON refunds
BEGIN SELECT RAISE(ABORT, 'refunds: void instead of delete'); END;
-- A payment with recorded refunds cannot be voided (void the refunds first).
CREATE TRIGGER payments_void_requires_no_refunds BEFORE UPDATE OF status ON payments
WHEN NEW.status = 'void' AND EXISTS (SELECT 1 FROM refunds WHERE payment_id = OLD.id AND status = 'recorded')
BEGIN SELECT RAISE(ABORT, 'payments: void its refunds first'); END;

-- ---------------------------------------------------------------------------
-- Receipts (§15): issued for a recorded payment (or a refund). Immutable snapshot; gapless numbering.
-- ---------------------------------------------------------------------------
CREATE TABLE receipts (
  id                    TEXT PRIMARY KEY,
  receipt_number        INTEGER NOT NULL UNIQUE,
  kind                  TEXT NOT NULL CHECK (kind IN ('payment','refund')),
  invoice_id            TEXT NOT NULL REFERENCES invoices(id),
  payment_id            TEXT REFERENCES payments(id),
  refund_id             TEXT REFERENCES refunds(id),
  amount_cents          INTEGER NOT NULL CHECK (amount_cents > 0),
  total_paid_cents      INTEGER NOT NULL CHECK (total_paid_cents >= 0),   -- net of refunds, at issue time
  balance_remaining_cents INTEGER NOT NULL,
  snapshot_json         TEXT NOT NULL CHECK (json_valid(snapshot_json)),    -- itemized lines + business header + payer + method/date
  -- Same payment-method snapshot as the invoice, copied at receipt issue. Immutable.
  accepted_payment_methods_json TEXT NOT NULL CHECK (json_valid(accepted_payment_methods_json) AND json_type(accepted_payment_methods_json) = 'array'),
  business_settings_version_id TEXT NOT NULL REFERENCES business_settings_versions(id),
  status                TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','void')),
  corrects_receipt_id   TEXT REFERENCES receipts(id),
  issued_at             TEXT NOT NULL,
  issued_by             TEXT NOT NULL REFERENCES admin_users(id),
  voided_at             TEXT,
  voided_by             TEXT REFERENCES admin_users(id),
  void_reason           TEXT,
  pdf_document_id       TEXT REFERENCES documents(id),
  idempotency_key       TEXT NOT NULL UNIQUE,
  CHECK ((kind = 'payment' AND payment_id IS NOT NULL AND refund_id IS NULL) OR (kind = 'refund' AND refund_id IS NOT NULL)),
  CHECK (status <> 'void' OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL))
);
CREATE INDEX receipts_invoice ON receipts(invoice_id);
CREATE TRIGGER receipts_insert_guard BEFORE INSERT ON receipts
WHEN NEW.status <> 'issued'
  OR NEW.receipt_number IS NOT COALESCE((SELECT MAX(receipt_number) FROM receipts), (SELECT start_value - 1 FROM number_sequences WHERE name = 'receipt')) + 1
  OR (NEW.kind = 'payment' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.id = NEW.payment_id AND p.status = 'recorded' AND p.invoice_id = NEW.invoice_id AND p.amount_cents = NEW.amount_cents))
  OR (NEW.kind = 'refund' AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.id = NEW.refund_id AND r.status = 'recorded' AND r.invoice_id = NEW.invoice_id AND r.amount_cents = NEW.amount_cents))
  OR (NEW.corrects_receipt_id IS NOT NULL AND (SELECT status FROM receipts WHERE id = NEW.corrects_receipt_id) IS NOT 'void')
BEGIN SELECT RAISE(ABORT, 'receipts: must be next sequential number, reference a recorded payment/refund of matching amount; corrected receipt must be void'); END;
CREATE TRIGGER receipts_frozen BEFORE UPDATE ON receipts
WHEN NOT (
      NEW.id = OLD.id AND NEW.receipt_number IS OLD.receipt_number AND NEW.kind IS OLD.kind
  AND NEW.invoice_id IS OLD.invoice_id AND NEW.payment_id IS OLD.payment_id AND NEW.refund_id IS OLD.refund_id
  AND NEW.amount_cents IS OLD.amount_cents AND NEW.total_paid_cents IS OLD.total_paid_cents
  AND NEW.balance_remaining_cents IS OLD.balance_remaining_cents AND NEW.snapshot_json IS OLD.snapshot_json
  AND NEW.accepted_payment_methods_json IS OLD.accepted_payment_methods_json
  AND NEW.business_settings_version_id IS OLD.business_settings_version_id
  AND NEW.corrects_receipt_id IS OLD.corrects_receipt_id AND NEW.issued_at IS OLD.issued_at
  AND NEW.issued_by IS OLD.issued_by AND NEW.idempotency_key IS OLD.idempotency_key
  AND ( (NEW.status = OLD.status AND NEW.voided_at IS OLD.voided_at AND NEW.voided_by IS OLD.voided_by AND NEW.void_reason IS OLD.void_reason)
     OR (OLD.status = 'issued' AND NEW.status = 'void') )
  AND (NEW.pdf_document_id IS OLD.pdf_document_id OR OLD.pdf_document_id IS NULL))
BEGIN SELECT RAISE(ABORT, 'receipts are immutable (void and issue a corrected receipt)'); END;
CREATE TRIGGER receipts_no_delete BEFORE DELETE ON receipts
BEGIN SELECT RAISE(ABORT, 'receipts: void instead of delete'); END;

-- Balances (derived, never stored -> cannot drift). §15.2 payments received / remaining balance.
CREATE VIEW v_invoice_balances AS
SELECT i.id AS invoice_id, i.invoice_number, i.status, i.request_id, i.customer_id, i.total_cents,
       COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'recorded'),0) AS paid_cents,
       COALESCE((SELECT SUM(r.amount_cents) FROM refunds r WHERE r.invoice_id = i.id AND r.status = 'recorded'),0) AS refunded_cents,
       i.total_cents
         - COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'recorded'),0)
         + COALESCE((SELECT SUM(r.amount_cents) FROM refunds r WHERE r.invoice_id = i.id AND r.status = 'recorded'),0) AS balance_cents
FROM invoices i;

CREATE VIEW v_invoice_payment_state AS
SELECT b.*,
  CASE WHEN b.status = 'void' THEN 'void'
       WHEN b.status = 'draft' THEN 'draft'
       WHEN b.paid_cents = 0 THEN 'unpaid'
       WHEN b.balance_cents > 0 AND b.paid_cents - b.refunded_cents > 0 THEN 'partially_paid'
       WHEN b.balance_cents = 0 THEN 'paid'
       WHEN b.balance_cents < 0 THEN 'overpaid'
       ELSE 'refunded' END AS payment_state
FROM v_invoice_balances b;

CREATE VIEW v_customer_balances AS
SELECT customer_id, SUM(balance_cents) AS outstanding_cents
FROM v_invoice_balances WHERE status = 'issued' GROUP BY customer_id;

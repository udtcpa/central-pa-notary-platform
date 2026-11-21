-- 0006_payment_method_payee_handle.sql
-- G-19. Optional payee handle shown next to a payment method (Venmo, Zelle, and the like).
-- Nullable. All seeded methods stay NULL until an admin sets one.
-- The API trims, turns empty into NULL, and rejects card-like or long account-like values
-- before write (422). This CHECK is the length backstop.
-- The issued invoice and receipt snapshot (accepted_payment_methods_json) copies this column.

ALTER TABLE payment_methods ADD COLUMN payee_handle TEXT
  CHECK (payee_handle IS NULL OR (length(payee_handle) BETWEEN 1 AND 120));

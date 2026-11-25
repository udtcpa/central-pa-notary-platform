# Email integration

The integrations lead fills this folder in. Nothing here sends mail.

Resend is the chosen provider. Account setup and domain verification are still pending.

Two switches must both be on before any send, and both default off:

- Worker var `EMAIL_ENABLED` (`"false"` in `wrangler.toml`).
- Database feature flags `email_customer_acknowledgment`, `email_customer_updates`, and `email_admin_new_request` (`enabled = 0`).

While a flag is off, the API records a `notifications` row with `status = suppressed` and `suppressed_reason = feature_flag_off`. Do not put API keys in the repo.

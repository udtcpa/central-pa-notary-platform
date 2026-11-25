-- seeds/0001_defaults_from_spec_v1_2.sql
-- Default configuration taken VERBATIM from Requirements v1.2. NOT a migration: run once per environment
--   wrangler d1 execute <DB> --file=seeds/0001_defaults_from_spec_v1_2.sql
-- Pricing version 1 and the statutory schedule are seeded as DRAFT / UNLOCKED. The owner must review
-- (with counsel, per spec footer and §21), then lock the schedule and activate pricing in the admin UI.
-- The agreement text (§14 "Proposed Agreement Language") is seeded as DRAFT for the same reason.
-- No admin users are seeded; the first owner is created by the bootstrap script (see API_CONTRACT.md).
-- Private home-base dispatch origin: owner-provided 2026-11-21 via coordinator (same as registered address). Default origin; is_private=1, admin-only, never serialized to public/portal APIs.
-- notary_is_pa_attorney = 0: owner confirmed the notary is not an attorney, so the non-attorney disclaimer must show (Q-LEGAL-2).
-- Payment methods are display-only. Payments are recorded manually. No processor integration and no card data stored (Q-FIN-1).

-- Business settings §15.1, disclosures §21 (exact quoted text only; PennDOT wording is not given by the spec -> NULL, Q-LEGAL-3)
INSERT INTO business_settings_versions (id, version_number, legal_name, phone, website, registered_address_line1, registered_city,
  registered_state, registered_postal_code, notary_commission_number, notary_is_pa_attorney, non_attorney_disclaimer_text,
  appointment_only_disclosure_text, penndot_disclosure_text, effective_from, created_at)
VALUES ('01JDEFAULTBUSINESS00000001', 1, 'Central PA Notary LLC', '814-327-9863', 'centralpanotary.com', '2223 2nd Ave', 'Altoona', 'PA', '16602',
  '1437406', 0, 'I am not an attorney licensed to practice law in this Commonwealth. I am not allowed to draft legal records, give advice on legal matters, including immigration, or charge a fee for those activities.', 'Central PA Notary LLC is a mobile, in-person, and remote online appointment-only notary service. Our registered business address is not a public walk-in location. All appointments are subject to confirmation.', NULL, '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z');

-- Locations §21: registered business + office of record (same address per §5.3), special meeting location §5.3.
INSERT INTO locations (id, kind, dispatch_origin_type, name, address_line1, city, state, postal_code, is_private, is_default_origin, public_description, qr_slug, created_at, updated_at) VALUES
  ('01JDEFAULTLOCREGISTERED001', 'registered_business', NULL, 'Central PA Notary LLC — Registered Business Address', '2223 2nd Ave', 'Altoona', 'PA', '16602', 0, 0, 'Registered business address. Not a public walk-in location.', NULL, '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z'),
  ('01JDEFAULTLOCOFFICERECORD1', 'office_of_record', NULL, 'Pennsylvania Notary Office of Record', '2223 2nd Ave', 'Altoona', 'PA', '16602', 0, 0, 'Notary office-of-record address. Not a public walk-in location.', NULL, '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z'),
  ('01JDEFAULTLOCULTIMATEDET01', 'special_meeting', NULL, 'Ultimate Detailing & Tint — W Plank Rd', '220 W Plank Rd', 'Altoona', 'PA', NULL, 0, 0,
   'Special-request meeting location, by appointment only. Not a walk-in notary office, headquarters, office of record, or PennDOT Agent Service. Being at the shop does not guarantee service; every appointment requires confirmation.', 'ultimate-detailing', '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z'),
  ('01JDEFAULTLOCORIGINUDT0001', 'dispatch_origin', 'ultimate_detailing', 'Origin: Ultimate Detailing & Tint', '220 W Plank Rd', 'Altoona', 'PA', NULL, 1, 0, NULL, NULL, '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z'),
  ('01JDEFAULTLOCORIGINHOME001', 'dispatch_origin', 'home_base', 'Origin: Home Base (private)', '2223 2nd Ave', 'Altoona', 'PA', '16602', 1, 1, NULL, NULL, '2026-11-21T06:00:00.000Z', '2026-11-21T06:00:00.000Z');

-- Service types §4.1 Step 1, §2.1 (Mobile is the primary advertised service)
INSERT INTO service_types (code, display_name, is_primary, sort_order, location_id, updated_at) VALUES
  ('mobile', 'Mobile Notary — We Come to You', 1, 1, NULL, '2026-11-21T06:00:00.000Z'),
  ('public_meetup', 'Local Public Meetup', 0, 2, NULL, '2026-11-21T06:00:00.000Z'),
  ('ultimate_detailing', 'Ultimate Detailing & Tint — W Plank Rd', 0, 3, '01JDEFAULTLOCULTIMATEDET01', '2026-11-21T06:00:00.000Z'),
  ('ron', 'Remote Online Notarization', 0, 4, NULL, '2026-11-21T06:00:00.000Z');

-- Statutory schedule §6 (maximum fees as stated in spec; DRAFT until counsel review + lock)
INSERT INTO statutory_fee_schedules (id, version_label, source_citation, effective_from, locked_at, created_at, notes) VALUES
  ('01JDEFAULTSTATSCHEDULE0001', 'PA-v1.2-spec', '57 Pa.C.S. §§ 319, 325, 329.1; 4 Pa. Code § 167.3 — as stated in Requirements v1.2 §6', '2026-11-21T06:00:00.000Z', NULL, '2026-11-21T06:00:00.000Z',
   'Values copied from spec v1.2 §6. Spec: applicable legal and fee provisions should be validated before production.');
INSERT INTO statutory_fee_items (id, schedule_id, act_code, description, unit, max_fee_cents) VALUES
  ('01JDEFAULTSTATITEM00000001','01JDEFAULTSTATSCHEDULE0001','acknowledgment_first_individual','Acknowledgment — first individual in certificate','per_certificate',500),
  ('01JDEFAULTSTATITEM00000002','01JDEFAULTSTATSCHEDULE0001','acknowledgment_additional_individual','Each additional individual in same acknowledgment certificate','per_additional_individual',200),
  ('01JDEFAULTSTATITEM00000003','01JDEFAULTSTATSCHEDULE0001','oath_affirmation','Administering oath or affirmation','per_individual',500),
  ('01JDEFAULTSTATITEM00000004','01JDEFAULTSTATSCHEDULE0001','verification_on_oath','Verification on oath or affirmation','per_individual',500),
  ('01JDEFAULTSTATITEM00000005','01JDEFAULTSTATSCHEDULE0001','witness_signature','Witnessing or attesting signature','per_signature',500),
  ('01JDEFAULTSTATITEM00000006','01JDEFAULTSTATSCHEDULE0001','certified_copy','Certifying or attesting copy or deposition','per_copy',500),
  ('01JDEFAULTSTATITEM00000007','01JDEFAULTSTATSCHEDULE0001','protest_negotiable_instrument','Protest of negotiable instrument','per_page',300),
  ('01JDEFAULTSTATITEM00000008','01JDEFAULTSTATSCHEDULE0001','electronic_notarial_additional','Additional qualifying electronic notarial fee (up to)','per_act',2000);

-- Pricing settings v1 (DRAFT) §5.1, §5.2, §5.3, §7.1, §7.2, §7.4, §5.4, §8. Proposed items flagged in field_hints.
INSERT INTO pricing_settings_versions (id, version_number, status, statutory_fee_schedule_id,
  mobile_base_travel_cents, mileage_rate_cents_per_mile, meetup_over_tiers_base_cents, meetup_over_tiers_rate_cents_per_mile,
  ud_coordination_fee_cents, printing_per_page_per_copy_cents, scanning_package_cents, waiting_included_minutes, waiting_per_minute_cents,
  ron_electronic_fee_per_act_cents, review_signer_threshold, field_hints, notes, created_at)
VALUES ('01JDEFAULTPRICING000000001', 1, 'draft', '01JDEFAULTSTATSCHEDULE0001',
  4500, 76, 4500, 76, 2000, 25, 1000, 10, 100, 2000, 3, '{"scanning_package_cents": {"is_proposed": true, "label": "Proposed, pending owner confirmation", "source_ref": "v1.2 §7.2"}, "waiting_included_minutes": {"is_proposed": true, "label": "Proposed, pending owner confirmation", "source_ref": "v1.2 §7.4"}, "waiting_per_minute_cents": {"is_proposed": true, "label": "Proposed, pending owner confirmation", "source_ref": "v1.2 §7.4"}, "ron_electronic_fee_per_act_cents": {"is_proposed": true, "label": "Default $20 (statutory max), pending owner confirmation", "source_ref": "v1.2 §5.4, §6"}}',
  'Defaults from Requirements v1.2. Review with counsel before activation; a configured fee is not automatically lawful (§21).', '2026-11-21T06:00:00.000Z');
INSERT INTO pricing_meetup_tiers (id, pricing_settings_version_id, tier_order, max_round_trip_miles_x100, fee_cents) VALUES
  ('01JDEFAULTMEETUPTIER000001','01JDEFAULTPRICING000000001',1,330,2000),
  ('01JDEFAULTMEETUPTIER000002','01JDEFAULTPRICING000000001',2,660,3000),
  ('01JDEFAULTMEETUPTIER000003','01JDEFAULTPRICING000000001',3,990,4000);
INSERT INTO pricing_optional_services (id, pricing_settings_version_id, code, display_name, unit, rate_cents, customer_selectable, sort_order) VALUES
  ('01JDEFAULTOPTSERVICE000001','01JDEFAULTPRICING000000001','shipping','Document shipping (rate pending actual carrier quote)','individually_quoted',NULL,1,1),
  ('01JDEFAULTOPTSERVICE000002','01JDEFAULTPRICING000000001','admin_service','Additional administrative service (individually quoted)','individually_quoted',NULL,0,2);

-- Fee agreement §14 "Proposed Agreement Language" (DRAFT until owner/counsel approval)
INSERT INTO agreement_versions (id, version_label, kind, body_text, body_sha256, status, created_at) VALUES
  ('01JDEFAULTAGREEMENT0000001', 'fee-agreement-v1.2-proposed', 'fee_agreement', 'I acknowledge that I have reviewed the itemized estimate for the services requested.

I understand that Pennsylvania statutory notarial fees are separate from applicable administrative, travel, printing, and other service charges.

I agree to the disclosed charges for the requested services, subject to applicable law and any final changes requiring my acceptance.

I understand that accepting this estimate and submitting my request does not constitute a confirmed appointment.

Central PA Notary LLC must review and explicitly confirm the appointment before service.

I understand that a notarial act may be declined when legal requirements are not satisfied.

Any material changes to the agreed scope or financial obligation will be presented for my review and acceptance before additional charges are incurred.', 'be07fa345b667d543d5c31f3ebf630db881e30d38887b513cbeed6a33729a802', 'draft', '2026-11-21T06:00:00.000Z');

-- Payment methods (display only, Q-FIN-1 closed). Recorded manually. No processor integration. No card data.
-- sort_order 1-9, enabled=1 (active), instructions NULL (customer instructions not provided yet).
-- {code, label, enabled, instructions, payee_handle, sort_order} in display order.
-- Codes are stripe_card, not card_stripe. payee_handle is NULL on every default row.
INSERT INTO payment_methods (code, label, enabled, instructions, payee_handle, sort_order, updated_at) VALUES
  ('stripe_card', 'Card via Stripe', 1, NULL, NULL, 1, '2026-11-21T06:00:00.000Z'),
  ('tap_to_pay', 'Tap to Pay', 1, NULL, NULL, 2, '2026-11-21T06:00:00.000Z'),
  ('cash', 'Cash', 1, NULL, NULL, 3, '2026-11-21T06:00:00.000Z'),
  ('zelle', 'Zelle', 1, NULL, NULL, 4, '2026-11-21T06:00:00.000Z'),
  ('venmo', 'Venmo', 1, NULL, NULL, 5, '2026-11-21T06:00:00.000Z'),
  ('x_money', 'X Money', 1, NULL, NULL, 6, '2026-11-21T06:00:00.000Z'),
  ('cash_app', 'Cash App', 1, NULL, NULL, 7, '2026-11-21T06:00:00.000Z'),
  ('paypal', 'PayPal', 1, NULL, NULL, 8, '2026-11-21T06:00:00.000Z'),
  ('check', 'Check', 1, NULL, NULL, 9, '2026-11-21T06:00:00.000Z');

-- Maps daily caps (Q-MAPS-1). usage_date 'template' is the configured cap, not a calendar day.
-- The Worker copies daily_cap onto each America/New_York day and does not count the template row.
-- Routes cap is 100. The Worker stops at about 80 routes a day. At a cap, travel is pending review.
INSERT INTO maps_usage_daily (usage_date, api, call_count, daily_cap) VALUES
  ('template', 'routes', 0, 100),
  ('template', 'places_autocomplete', 0, 300),
  ('template', 'places_details', 0, 300);

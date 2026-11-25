#!/usr/bin/env python3
"""Smoke tests: apply migrations + seed to a fresh SQLite DB and prove the hard rules hold.
Run:  python3 tests/smoke_test.py   (exit code 0 = all pass)
"""
import sqlite3, glob, sys, os, re, json, subprocess
try:
    import yaml
except ImportError:
    yaml = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T0 = '2026-11-21T06:00:00.000Z'
passed = failed = 0

db = sqlite3.connect(':memory:', isolation_level=None)
db.execute('PRAGMA foreign_keys=ON')   # D1 enforces FKs by default; mirror that locally
for f in sorted(glob.glob(os.path.join(ROOT, 'migrations', '*.sql'))):
    db.executescript(open(f).read()); print('applied', os.path.basename(f))
db.executescript(open(os.path.join(ROOT, 'seeds', '0001_defaults_from_spec_v1_2.sql')).read()); print('applied seed')
fk = db.execute('PRAGMA foreign_key_check').fetchall()
assert not fk, fk

def ok(name, sql, *p):
    global passed, failed
    try:
        db.execute(sql, p); passed += 1; print('  PASS', name)
    except Exception as e:
        failed += 1; print('  FAIL', name, '->', e)

def bad(name, sql, *p, expect=''):
    global passed, failed
    try:
        db.execute(sql, p); failed += 1; print('  FAIL (should have aborted)', name)
    except sqlite3.DatabaseError as e:
        if expect and expect not in str(e):
            failed += 1; print('  FAIL (wrong error)', name, '->', e)
        else:
            passed += 1; print('  PASS', name, '(aborted:', str(e)[:90] + ')')

def check(name, cond):
    global passed, failed
    if cond: passed += 1; print('  PASS', name)
    else: failed += 1; print('  FAIL', name)

def one(sql, *p): return db.execute(sql, p).fetchone()

print('\n[pricing + statutory schedule]')
bad('activate pricing before schedule locked', "UPDATE pricing_settings_versions SET status='active', activated_at=? WHERE version_number=1", T0, expect='locked')
ok('admin users', "INSERT INTO admin_users (id,email,display_name,role,created_at) VALUES ('U_OWNER','owner@x.test','Owner','owner',?),('U_RO','ro@x.test','Viewer','readonly',?)", T0, T0)
ok('lock statutory schedule', "UPDATE statutory_fee_schedules SET locked_at=?", T0)
bad('edit locked statutory item', "UPDATE statutory_fee_items SET max_fee_cents=600 WHERE act_code='oath_affirmation'", expect='locked')
ok('activate pricing v1', "UPDATE pricing_settings_versions SET status='active', activated_at=?, activated_by='U_OWNER' WHERE version_number=1", T0)
bad('change rate on active pricing version', "UPDATE pricing_settings_versions SET ud_coordination_fee_cents=1500 WHERE version_number=1", expect='immutable')
bad('add tier to active version', "INSERT INTO pricing_meetup_tiers VALUES ('X','01JDEFAULTPRICING000000001',4,1200,5000)", expect='frozen')
bad('RON e-fee above statutory max', "INSERT INTO pricing_settings_versions (id,version_number,statutory_fee_schedule_id,ron_electronic_fee_per_act_cents,created_at) VALUES ('P2',2,'01JDEFAULTSTATSCHEDULE0001',2500,?)", T0, expect='e-fee')
bad('field_hints must be JSON object', "INSERT INTO pricing_settings_versions (id,version_number,statutory_fee_schedule_id,field_hints,created_at) VALUES ('P3',3,'01JDEFAULTSTATSCHEDULE0001','[1]',?)", T0)
check('seeded scanning hint is_proposed', one("SELECT json_extract(field_hints,'$.scanning_package_cents.is_proposed') FROM pricing_settings_versions WHERE version_number=1")[0] == 1)

print('\n[requests: never auto-confirm]')
ok('customer', "INSERT INTO customers (id,full_legal_name,mobile_phone,email,created_at,updated_at) VALUES ('C1','Pat Doe','8145550100','pat@x.test',?,?)", T0, T0)
REQ = """INSERT INTO appointment_requests (id,request_number,customer_id,requester_role,service_type_code,source,timing_type,urgency,location_kind,location_id,intake_json,status,status_changed_at,status_actor_type,created_at,updated_at)
         VALUES (?,?,'C1','signer','ultimate_detailing','qr','already_here','asap','special_meeting','01JDEFAULTLOCULTIMATEDET01','{}',?,?,'system',?,?)"""
bad('insert request already confirmed', REQ, 'R0', 99, 'confirmed', T0, T0, T0, expect='pre-confirmed')
ok('insert request R1 (new_request)', REQ, 'R1', 1, 'new_request', T0, T0, T0)
ok('insert request R2 (new_request)', REQ, 'R2', 2, 'new_request', T0, T0, T0)
check('status history auto-written on insert', one("SELECT count(*) FROM appointment_status_history WHERE request_id='R1'")[0] == 1)
bad('system cannot confirm', "UPDATE appointment_requests SET status='confirmed', status_actor_type='system' WHERE id='R1'")  # aborted by transition or confirm guard
bad('customer cannot confirm', "UPDATE appointment_requests SET status='confirmed', status_actor_type='customer' WHERE id='R1'")
ok('system moves to awaiting_admin_review', "UPDATE appointment_requests SET status='awaiting_admin_review', status_actor_type='system', status_changed_at=? WHERE id='R1'", T0)

print('\n[quote v1 at submission: draft -> lines -> sent -> acceptance -> accepted]')
ok('quote Q1', "INSERT INTO quotes (id,request_id,created_at,updated_at) VALUES ('Q1','R1',?,?)", T0, T0)
QV = """INSERT INTO quote_versions (id,quote_id,version_number,status,supersedes_version_id,pricing_settings_version_id,statutory_fee_schedule_id,engine_version,inputs_json,
        subtotal_statutory_cents,subtotal_electronic_cents,subtotal_travel_coordination_cents,subtotal_optional_services_cents,subtotal_discounts_cents,total_cents,
        is_provisional,revision_reason,previous_total_cents,revised_total_cents,is_material,created_at,created_by_type,created_by_user_id)
        VALUES (?,?,?,'draft',?,'01JDEFAULTPRICING000000001','01JDEFAULTSTATSCHEDULE0001','engine-1.0','{}',?,0,?,?,?,?,?,?,?,?,?,?,?,?)"""
bad('insert version directly as accepted', QV.replace("'draft'", "'accepted'"), 'QVx', 'Q1', 1, None, 500, 2000, 0, 0, 2500, 0, None, None, None, 1, T0, 'engine', None, expect='insert as draft')
bad('total must equal subtotals', QV, 'QVy', 'Q1', 1, None, 500, 2000, 0, 0, 9999, 0, None, None, None, 1, T0, 'engine', None)
ok('insert v1 draft', QV, 'V1', 'Q1', 1, None, 500, 2000, 0, 0, 2500, 1, None, None, None, 1, T0, 'engine', None)
ok('stamp route snapshot on draft v1', "UPDATE quote_versions SET route_round_trip_miles_x100=330, route_one_way_duration_seconds=480, route_computed_at=?, route_maps_request_id='mapsreq_v1' WHERE id='V1'", T0)
LI = """INSERT INTO quote_line_items (id,quote_version_id,line_key,category,code,description,quantity,quantity_unit,unit_rate_cents,amount_cents,is_pending,statutory_act_code,adjusts_line_key,reason,sort_order)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)"""
bad('category F rejected', LI, 'L0', 'V1', 'k0', 'F', 'total', 'Total', 1, 'flat', None, 2500, 0, None, None, None)
bad('A line over statutory cap ($6 ack)', LI, 'L0', 'V1', 'k0', 'A', 'ack', 'Ack', 1, 'each', 600, 600, 0, 'acknowledgment_first_individual', None, None, expect='statutory maximum')
bad('B line over e-fee cap', LI, 'L0', 'V1', 'k0', 'B', 'efee', 'E-fee', 1, 'each', 2100, 2100, 0, 'electronic_notarial_additional', None, None, expect='statutory maximum')
bad('pending line with amount', LI, 'L0', 'V1', 'k0', 'D', 'shipping', 'Shipping', 1, 'flat', None, 0, 1, None, None, None)
bad('non-pending line without amount', LI, 'L0', 'V1', 'k0', 'D', 'printing', 'Printing', 1, 'page', 25, None, 0, None, None, None)
ok('A line ack $5', LI, 'L1', 'V1', 'ack1', 'A', 'acknowledgment_first_individual', 'Acknowledgment — first individual', 1, 'each', 500, 500, 0, 'acknowledgment_first_individual', None, None)
ok('C line UD coordination $20', LI, 'L2', 'V1', 'udc', 'C', 'ud_coordination', 'Special Appointment Coordination Fee', 1, 'flat', 2000, 2000, 0, None, None, None)
bad('non-pending line with NULL quantity', LI, 'L0', 'V1', 'k0', 'D', 'printing', 'Printing', None, 'page', 25, 100, 0, None, None, None)
ok('D pending shipping (amount NULL)', LI, 'L3', 'V1', 'ship', 'D', 'shipping', 'Shipping (pending carrier rate)', 1, 'flat', None, None, 1, None, None, None)
bad('duplicate line_key in version', LI, 'L4', 'V1', 'ack1', 'C', 'x', 'x', 1, 'flat', 1, 1, 0, None, None, None)
bad('send without snapshot hash', "UPDATE quote_versions SET status='sent', sent_at=? WHERE id='V1'", T0)
SNAP1 = 'a'*64
ok('send v1 (sets snapshot)', "UPDATE quote_versions SET status='sent', sent_at=?, snapshot_sha256=? WHERE id='V1'", T0, SNAP1)
bad('add line after send', LI, 'L5', 'V1', 'late', 'C', 'x', 'x', 1, 'flat', 1, 1, 0, None, None, None, expect='frozen')
bad('change total after send', "UPDATE quote_versions SET total_cents=1 WHERE id='V1'", expect='immutable')
bad('route snapshot miles frozen after send', "UPDATE quote_versions SET route_round_trip_miles_x100=1 WHERE id='V1'", expect='immutable')
bad('accept without acceptance row', "UPDATE quote_versions SET status='accepted', acceptance_basis='own_acceptance', accepted_at=? WHERE id='V1'", T0, expect='requires a quote_acceptances')
AG_HASH = one("SELECT body_sha256 FROM agreement_versions")[0]
ACC = """INSERT INTO quote_acceptances (id,quote_version_id,request_id,agreement_version_id,agreement_text_hash,quote_snapshot_sha256,accepted_total_cents,accepted_is_provisional,
         checkbox_confirmed,signer_name,signature_type,accepted_at,ip_address,user_agent,portal_token_id,channel) VALUES (?,?,?,'01JDEFAULTAGREEMENT0000001',?,?,?,?,1,'Pat Doe','typed',?,'203.0.113.5','UA',NULL,'booking_form')"""
bad('acceptance against DRAFT agreement', ACC, 'A1', 'V1', 'R1', AG_HASH, SNAP1, 2500, 1, T0, expect='agreement')
ok('activate agreement', "UPDATE agreement_versions SET status='active', activated_at=?, activated_by='U_OWNER'", T0)
bad('edit active agreement text', "UPDATE agreement_versions SET body_text='changed'", expect='immutable')
bad('acceptance with wrong agreement hash', ACC, 'A1', 'V1', 'R1', 'b'*64, SNAP1, 2500, 1, T0, expect='agreement')
bad('acceptance with mismatched total', ACC, 'A1', 'V1', 'R1', AG_HASH, SNAP1, 999, 1, T0)
ok('acceptance A1 for v1', ACC, 'A1', 'V1', 'R1', AG_HASH, SNAP1, 2500, 1, T0)
ok('mark v1 accepted (own_acceptance)', "UPDATE quote_versions SET status='accepted', acceptance_basis='own_acceptance', accepted_at=? WHERE id='V1'", T0)
ok('quotes.current_version_id -> v1', "UPDATE quotes SET current_version_id='V1' WHERE id='Q1'")

print('\n[immutability of accepted version]')
bad('UPDATE accepted v1 total', "UPDATE quote_versions SET total_cents=0, subtotal_travel_coordination_cents=0, subtotal_statutory_cents=0 WHERE id='V1'", expect='immutable')
bad('UPDATE accepted v1 revision_reason', "UPDATE quote_versions SET revision_reason='x' WHERE id='V1'", expect='immutable')
bad('accepted -> sent', "UPDATE quote_versions SET status='sent' WHERE id='V1'", expect='illegal')
bad('DELETE accepted v1', "DELETE FROM quote_versions WHERE id='V1'", expect='only draft')
bad('UPDATE line of accepted v1', "UPDATE quote_line_items SET amount_cents=0 WHERE id='L2'", expect='frozen')
bad('DELETE line of accepted v1', "DELETE FROM quote_line_items WHERE id='L2'", expect='frozen')
bad('UPDATE acceptance', "UPDATE quote_acceptances SET signer_name='x'", expect='immutable')
bad('DELETE acceptance', "DELETE FROM quote_acceptances", expect='immutable')
bad('second acceptance for same version', ACC, 'A1b', 'V1', 'R1', AG_HASH, SNAP1, 2500, 1, T0)

print('\n[confirmation guard]')
bad('admin confirm without confirmed_by/time', "UPDATE appointment_requests SET status='confirmed', status_actor_type='admin', status_actor_id='U_OWNER' WHERE id='R1'", expect='confirmation requires')
bad('readonly user cannot confirm', "UPDATE appointment_requests SET status='confirmed', status_actor_type='admin', status_actor_id='U_RO', confirmed_by='U_RO', confirmed_at=?, confirmed_start_at='2026-11-22T15:00:00.000Z', confirmed_end_at='2026-11-22T16:00:00.000Z', confirmed_quote_version_id='V1' WHERE id='R1'", T0, expect='confirmation requires')
ok('owner confirms R1 with accepted v1', "UPDATE appointment_requests SET status='confirmed', status_actor_type='admin', status_actor_id='U_OWNER', confirmed_by='U_OWNER', confirmed_at=?, confirmed_start_at='2026-11-22T15:00:00.000Z', confirmed_end_at='2026-11-22T16:00:00.000Z', confirmed_quote_version_id='V1', status_changed_at=? WHERE id='R1'", T0, T0)
check('history has 3 rows for R1', one("SELECT count(*) FROM appointment_status_history WHERE request_id='R1'")[0] == 3)
# R2: quick accepted quote so we can test overlap
db.execute("INSERT INTO quotes (id,request_id,created_at,updated_at) VALUES ('Q2','R2',?,?)", (T0, T0))
db.execute(QV, ('W1','Q2',1,None,0,2000,0,0,2000,0,None,None,None,1,T0,'engine',None))
db.execute("UPDATE quote_versions SET status='sent', snapshot_sha256=? WHERE id='W1'", ('c'*64,))
db.execute(ACC, ('A2','W1','R2',AG_HASH,'c'*64,2000,0,T0))
db.execute("UPDATE quote_versions SET status='accepted', acceptance_basis='own_acceptance' WHERE id='W1'")
CONF2 = "UPDATE appointment_requests SET status='confirmed', status_actor_type='admin', status_actor_id='U_OWNER', confirmed_by='U_OWNER', confirmed_at=?, confirmed_start_at='2026-11-22T15:30:00.000Z', confirmed_end_at='2026-11-22T16:30:00.000Z', confirmed_quote_version_id='W1', conflict_override_reason=? WHERE id='R2'"
bad('overlapping confirm blocked', CONF2, T0, None, expect='overlaps')
ok('overlapping confirm with explicit override', CONF2, T0, 'Admin: same building, back-to-back')

print('\n[material revision v2: re-acceptance, v1 superseded in same batch]')
ok('R1 -> quote_revision_required (admin)', "UPDATE appointment_requests SET status='quote_revision_required', status_actor_type='admin', status_actor_id='U_OWNER' WHERE id='R1'")
ok('insert v2 draft (material, +scanning)', QV, 'V2', 'Q1', 2, 'V1', 500, 2000, 1000, 0, 3500, 1, 'Customer added scanning', 2500, 3500, 1, T0, 'admin', 'U_OWNER')
bad('second open draft blocked', QV, 'V2b', 'Q1', 3, 'V1', 500, 2000, 0, 0, 2500, 1, 'dup', 2500, 2500, 1, T0, 'admin', 'U_OWNER')
bad('v2 cannot be marked non-material when total increases', "UPDATE quote_versions SET is_material=0 WHERE id='V2'")
bad('revision without reason', QV, 'V9', 'Q1', 9, 'V1', 0, 0, 0, 0, 0, 0, None, 2500, 0, 1, T0, 'admin', 'U_OWNER')
ok('v2 line scanning', LI, 'L21', 'V2', 'scan', 'D', 'scanning', 'Scanning package', 1, 'each', 1000, 1000, 0, None, None, None)
bad('supersede v1 by unaccepted material v2', "UPDATE quote_versions SET status='superseded', superseded_at=?, superseded_by_version_id='V2' WHERE id='V1'", T0, expect='superseded by')
ok('send v2', "UPDATE quote_versions SET status='sent', sent_at=?, snapshot_sha256=? WHERE id='V2'", T0, 'd'*64)
ok('quotes.current_version_id -> v2', "UPDATE quotes SET current_version_id='V2' WHERE id='Q1'")
check('v1 still accepted while v2 sent', one("SELECT status FROM quote_versions WHERE id='V1'")[0] == 'accepted')
ok('R1 -> revised_quote_sent', "UPDATE appointment_requests SET status='revised_quote_sent', status_actor_type='admin', status_actor_id='U_OWNER' WHERE id='R1'")
ok('portal token for R1', "INSERT INTO portal_tokens (id,request_id,customer_id,token_sha256,kind,created_at,created_by_type,expires_at) VALUES ('PT1','R1','C1',?,'link',?,'system','2026-12-21T06:00:00.000Z')", 'e'*64, T0)
# batch: acceptance -> supersede v1 -> accept v2 -> status
db.execute('BEGIN')
try:
    db.execute(ACC.replace("NULL,'booking_form'", "'PT1','portal'"), ('A3','V2','R1',AG_HASH,'d'*64,3500,1,T0))
    db.execute("UPDATE quote_versions SET status='superseded', superseded_at=?, superseded_by_version_id='V2' WHERE id='V1'", (T0,))
    db.execute("UPDATE quote_versions SET status='accepted', acceptance_basis='own_acceptance', accepted_at=? WHERE id='V2'", (T0,))
    db.execute("UPDATE appointment_requests SET status='quote_accepted', status_actor_type='customer', status_actor_id='PT1' WHERE id='R1'")
    db.execute('COMMIT'); passed += 1; print('  PASS material re-acceptance batch')
except Exception as e:
    db.execute('ROLLBACK'); failed += 1; print('  FAIL material re-acceptance batch ->', e)
check('v1 superseded, A1 intact', one("SELECT status, superseded_by_version_id FROM quote_versions WHERE id='V1'") == ('superseded','V2') and one("SELECT count(*) FROM quote_acceptances WHERE id='A1'")[0] == 1)
bad('superseded -> accepted', "UPDATE quote_versions SET status='accepted', superseded_at=NULL, superseded_by_version_id=NULL WHERE id='V1'")
bad('change superseded_by on superseded row', "UPDATE quote_versions SET superseded_by_version_id='V1' WHERE id='V1'")
# R2 is confirmed on 2026-11-22. Point this attempt at a different day so the
# overlap guard's WHEN is false and the confirmation guard is what aborts.
check('R2 is still a confirmed overlap fixture', one("SELECT status, confirmed_start_at FROM appointment_requests WHERE id='R2'") == ('confirmed', '2026-11-22T15:30:00.000Z'))
try:
    db.execute("""UPDATE appointment_requests
                  SET status='confirmed', status_actor_type='customer', status_actor_id='PT1',
                      confirmed_start_at='2026-12-20T15:00:00.000Z', confirmed_end_at='2026-12-20T16:00:00.000Z'
                  WHERE id='R1'""")
    failed += 1
    print('  FAIL (should have aborted) customer cannot confirm after accepting')
except sqlite3.DatabaseError as e:
    msg = str(e)
    if 'confirmation requires' in msg and 'overlaps' not in msg:
        passed += 1
        print('  PASS customer cannot confirm after accepting (aborted:', msg[:90] + ')')
    else:
        failed += 1
        print('  FAIL (wrong error) customer cannot confirm after accepting ->', msg)
check('overlap guard did not confirm or revert the window', one("SELECT status FROM appointment_requests WHERE id='R1'")[0] == 'quote_accepted')

print('\n[decrease-only revision v3: no new acceptance, relies on A3]')
bad('non-material v3 with increase rejected', QV, 'V3', 'Q1', 3, 'V2', 500, 2000, 1500, 0, 4000, 1, 'x', 3500, 4000, 0, T0, 'admin', 'U_OWNER')
ok('insert v3 draft (waive UD fee, non-material)', QV, 'V3', 'Q1', 3, 'V2', 500, 2000, 1000, -2000, 1500, 1, 'Waived coordination fee', 3500, 1500, 0, T0, 'admin', 'U_OWNER')
ok('v3 lines', LI, 'L31', 'V3', 'udw', 'E', 'waiver', 'Coordination fee waived', 1, 'flat', None, -2000, 0, None, 'udc', 'Owner courtesy waiver')
bad('E line positive amount', LI, 'L32', 'V3', 'bad', 'E', 'waiver', 'x', 1, 'flat', None, 100, 0, None, 'udc', 'r')
bad('E line without reason', LI, 'L33', 'V3', 'bad2', 'E', 'waiver', 'x', 1, 'flat', None, -100, 0, None, 'udc', None)
bad('decrease-only relying on wrong acceptance (A1)', "UPDATE quote_versions SET status='accepted', acceptance_basis='decrease_only_prior_acceptance', relies_on_acceptance_id='A1', snapshot_sha256=? WHERE id='V3'", 'f'*64)
db.execute('BEGIN')
try:
    db.execute("UPDATE quote_versions SET status='superseded', superseded_at=?, superseded_by_version_id='V3' WHERE id='V2'", (T0,))
    db.execute("UPDATE quote_versions SET status='accepted', acceptance_basis='decrease_only_prior_acceptance', relies_on_acceptance_id='A3', snapshot_sha256=?, accepted_at=?, sent_at=? WHERE id='V3'", ('f'*64, T0, T0))
    db.execute("UPDATE quotes SET current_version_id='V3' WHERE id='Q1'")
    db.execute("INSERT INTO notifications (id,channel,recipient_type,recipient_address,event_type,template,request_id,quote_version_id,payload_json,status,suppressed_reason,dedupe_key,created_at) VALUES ('N1','email','customer','pat@x.test','quote_revised_decrease','quote_revised_decrease','R1','V3','{}','suppressed','feature_flag_off','qrd:V3',?)", (T0,))
    db.execute('COMMIT'); passed += 1; print('  PASS decrease-only batch')
except Exception as e:
    db.execute('ROLLBACK'); failed += 1; print('  FAIL decrease-only batch ->', e)
check('no new acceptance row for v3', one("SELECT count(*) FROM quote_acceptances WHERE quote_version_id='V3'")[0] == 0)
ok('set customer_notified_at once on accepted v3', "UPDATE quote_versions SET customer_notified_at=? WHERE id='V3'", T0)
bad('set customer_notified_at twice', "UPDATE quote_versions SET customer_notified_at='2026-11-22T00:00:00.000Z' WHERE id='V3'", expect='immutable')
bad('revision notification without quote_version_id', "INSERT INTO notifications (id,channel,recipient_type,recipient_address,event_type,template,payload_json,dedupe_key,created_at) VALUES ('N2','email','customer','a','quote_revised_decrease','t','{}','k2',?)", T0, expect='quote_version_id')
check('view shows v3 accepted relying on A3', one("SELECT quote_version_id, effective_acceptance_id FROM v_request_accepted_quote WHERE request_id='R1'") == ('V3','A3'))

print('\n[financial]')
check('seeded payment methods in display order', [r[0] for r in db.execute("SELECT code FROM payment_methods ORDER BY sort_order")] == ['stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check'])
check('payment methods enabled, instructions null', one("SELECT count(*) FROM payment_methods WHERE enabled=1 AND instructions IS NULL")[0] == 9)
check('seeded payee_handle is null', one("SELECT count(*) FROM payment_methods WHERE payee_handle IS NULL")[0] == 9)
bad('payee_handle longer than 120 rejected by the database', "UPDATE payment_methods SET payee_handle=? WHERE code='cash'", 'h'*121, expect='CHECK')
bad('invalid payment method code rejected', "INSERT INTO payment_methods (code,label,enabled,sort_order,updated_at) VALUES ('other','Other',1,99,?)", T0, expect='CHECK')
INV = """INSERT INTO invoices (id,request_id,customer_id,quote_version_id,statutory_fee_schedule_id,business_settings_version_id,bill_to_name,customer_name,
         subtotal_statutory_cents,subtotal_travel_coordination_cents,total_cents,created_at,created_by,idempotency_key) VALUES (?,'R1','C1','V3','01JDEFAULTSTATSCHEDULE0001','01JDEFAULTBUSINESS00000001','Pat Doe','Pat Doe',?,?,?,?,'U_OWNER',?)"""
ok('invoice I1 draft', INV, 'I1', 500, 0, 500, T0, 'idem-invoice-0000001')
ILI = "INSERT INTO invoice_line_items (id,invoice_id,line_key,category,code,description,quantity,quantity_unit,unit_rate_cents,amount_cents,statutory_act_code,billing_confirmed_by_admin) VALUES (?,?,?,?,?,?,1,'each',?,?,?,?)"
bad('statutory invoice line without admin billing confirmation (test 34)', ILI, 'IL0', 'I1', 'a', 'A', 'ack', 'Ack', 500, 500, 'acknowledgment_first_individual', 0)
bad('statutory invoice line over cap', ILI, 'IL0', 'I1', 'a', 'A', 'ack', 'Ack', 700, 700, 'acknowledgment_first_individual', 1, expect='statutory maximum')
ok('statutory invoice line', ILI, 'IL1', 'I1', 'a', 'A', 'ack', 'Ack', 500, 500, 'acknowledgment_first_individual', 1)
PMJ = '[{"code":"cash","label":"Cash","enabled":true,"instructions":null,"payee_handle":"814-555-0100","sort_order":3}]'
bad('issue with non-sequential number', "UPDATE invoices SET status='issued', invoice_number=5, issued_at=?, issued_by='U_OWNER', accepted_payment_methods_json=? WHERE id='I1'", T0, PMJ, expect='sequential')
bad('issue without payment-method snapshot', "UPDATE invoices SET status='issued', invoice_number=1, issued_at=?, issued_by='U_OWNER' WHERE id='I1'", T0, expect='payment method')
bad('payment-method snapshot must be a JSON array', "UPDATE invoices SET accepted_payment_methods_json=? WHERE id='I1'", '{"cash":true}', expect='CHECK')
ok('issue invoice #1', "UPDATE invoices SET status='issued', invoice_number=1, issued_at=?, issued_by='U_OWNER', accepted_payment_methods_json=? WHERE id='I1'", T0, PMJ)
check('issued invoice keeps the payment-method snapshot', one("SELECT accepted_payment_methods_json FROM invoices WHERE id='I1'")[0] == PMJ)
check('invoice snapshot includes payee_handle', json.loads(one("SELECT accepted_payment_methods_json FROM invoices WHERE id='I1'")[0])[0]['payee_handle'] == '814-555-0100')
bad('change snapshotted payment methods after issue', "UPDATE invoices SET accepted_payment_methods_json='[]' WHERE id='I1'", expect='immutable')
bad('change issued invoice total', "UPDATE invoices SET total_cents=0, subtotal_statutory_cents=0 WHERE id='I1'", expect='immutable')
bad('add line to issued invoice', ILI, 'IL2', 'I1', 'b', 'C', 'x', 'x', 1, 1, None, 0, expect='not draft')
bad('delete invoice', "DELETE FROM invoices WHERE id='I1'", expect='void instead')
bad('card-like reference rejected', "INSERT INTO payments (id,invoice_id,payer_name,amount_cents,method_code,reference,received_at,recorded_by,created_at,idempotency_key) VALUES ('PX','I1','Pat',100,'cash','4111111111111111',?,'U_OWNER',?,'idem-pay-x-0000001')", T0, T0)
ok('partial payment $3', "INSERT INTO payments (id,invoice_id,payer_name,amount_cents,method_code,received_at,recorded_by,created_at,idempotency_key) VALUES ('PAY1','I1','Pat',300,'cash',?,'U_OWNER',?,'idem-pay-1-0000001')", T0, T0)
bad('payment rejects method outside the enum', "INSERT INTO payments (id,invoice_id,payer_name,amount_cents,method_code,received_at,recorded_by,created_at,idempotency_key) VALUES ('Pbad','I1','Pat',100,'wire',?,'U_OWNER',?,'idem-pay-wire-0001')", T0, T0, expect='CHECK')
bad('refund rejects method outside the enum', "INSERT INTO refunds (id,payment_id,invoice_id,amount_cents,method_code,reason,refunded_at,recorded_by,created_at,idempotency_key) VALUES ('RFbad','PAY1','I1',50,'bitcoin','x',?,'U_OWNER',?,'idem-ref-bad-0001')", T0, T0, expect='CHECK')
bad('duplicate idempotency key', "INSERT INTO payments (id,invoice_id,payer_name,amount_cents,method_code,received_at,recorded_by,created_at,idempotency_key) VALUES ('PAY9','I1','Pat',300,'cash',?,'U_OWNER',?,'idem-pay-1-0000001')", T0, T0)
bad('edit payment amount', "UPDATE payments SET amount_cents=1 WHERE id='PAY1'", expect='only recorded->void')
bad('delete payment', "DELETE FROM payments WHERE id='PAY1'", expect='void instead')
check('balance $2 partially_paid', one("SELECT balance_cents, payment_state FROM v_invoice_payment_state WHERE invoice_id='I1'") == (200, 'partially_paid'))
bad('refund exceeding payment', "INSERT INTO refunds (id,payment_id,invoice_id,amount_cents,method_code,reason,refunded_at,recorded_by,created_at,idempotency_key) VALUES ('RF0','PAY1','I1',400,'cash','x',?,'U_OWNER',?,'idem-ref-0-0000001')", T0, T0, expect='cannot exceed')
ok('refund $1', "INSERT INTO refunds (id,payment_id,invoice_id,amount_cents,method_code,reason,refunded_at,recorded_by,created_at,idempotency_key) VALUES ('RF1','PAY1','I1',100,'cash','overcharge correction',?,'U_OWNER',?,'idem-ref-1-0000001')", T0, T0)
bad('void payment with refunds', "UPDATE payments SET status='void', voided_at=?, voided_by='U_OWNER', void_reason='x' WHERE id='PAY1'", T0, expect='refunds first')
RC = "INSERT INTO receipts (id,receipt_number,kind,invoice_id,payment_id,amount_cents,total_paid_cents,balance_remaining_cents,snapshot_json,accepted_payment_methods_json,business_settings_version_id,issued_at,issued_by,idempotency_key) VALUES (?,?,'payment','I1','PAY1',300,300,200,'{}',?,'01JDEFAULTBUSINESS00000001',?,'U_OWNER',?)"
bad('receipt number skipping', RC, 'RC0', 2, PMJ, T0, 'idem-rc-0-00000001', expect='sequential')
bad('receipt without payment-method snapshot', "INSERT INTO receipts (id,receipt_number,kind,invoice_id,payment_id,amount_cents,total_paid_cents,balance_remaining_cents,snapshot_json,business_settings_version_id,issued_at,issued_by,idempotency_key) VALUES ('RCbad',1,'payment','I1','PAY1',300,300,200,'{}','01JDEFAULTBUSINESS00000001',?,'U_OWNER','idem-rc-bad-00001')", T0, expect='NOT NULL')
ok('receipt #1', RC, 'RC1', 1, PMJ, T0, 'idem-rc-1-00000001')
check('receipt snapshot includes payee_handle', json.loads(one("SELECT accepted_payment_methods_json FROM receipts WHERE id='RC1'")[0])[0]['payee_handle'] == '814-555-0100')
bad('edit receipt', "UPDATE receipts SET amount_cents=1 WHERE id='RC1'", expect='immutable')
bad('change receipt payment-method snapshot', "UPDATE receipts SET accepted_payment_methods_json='[]' WHERE id='RC1'", expect='immutable')
ok('void receipt with reason', "UPDATE receipts SET status='void', voided_at=?, voided_by='U_OWNER', void_reason='typo' WHERE id='RC1'", T0)
ok('void invoice', "UPDATE invoices SET status='void', voided_at=?, voided_by='U_OWNER', void_reason='corrected' WHERE id='I1'", T0)
bad('payment on void invoice', "INSERT INTO payments (id,invoice_id,payer_name,amount_cents,method_code,received_at,recorded_by,created_at,idempotency_key) VALUES ('PAY2','I1','Pat',100,'cash',?,'U_OWNER',?,'idem-pay-2-0000001')", T0, T0, expect='issued')

print('\n[devices + alarms]')
ok('enrollment code', "INSERT INTO device_enrollment_codes (id,code_sha256,created_by_user_id,created_at,expires_at) VALUES ('EC1',?,'U_OWNER',?,'2026-11-21T06:15:00.000Z')", '1'*64, T0)
bad('enrollment code without creator', "INSERT INTO device_enrollment_codes (id,code_sha256,created_at,expires_at) VALUES ('EC2',?,?,'2026-11-21T06:15:00.000Z')", '2'*64, T0)
ok('device enrolled (copies creator)', "INSERT INTO devices (id,label,admin_user_id,enrolled_by_user_id,enrollment_code_id,credential_sha256,fcm_token,enrolled_at) SELECT 'D1','Pixel','U_OWNER',created_by_user_id,id,?,'fcm-abc',? FROM device_enrollment_codes WHERE id='EC1'", '3'*64, T0)
ok('mark code used', "UPDATE device_enrollment_codes SET used_at=?, used_by_device_id='D1' WHERE id='EC1'", T0)
bad('reuse code', "UPDATE device_enrollment_codes SET used_by_device_id='D1', used_at='2026-11-21T07:00:00.000Z' WHERE id='EC1'", expect='already used')
AE = "INSERT INTO alarm_events (id,request_id,device_id,type,attempt,idempotency_key,priority,created_at) VALUES (?,?,'D1',?,?,?,'asap',?)"
bad('wrong idempotency key format', AE, 'E0', 'R1', 'new_request', 1, 'whatever', T0)
bad('alarm without request', AE, 'E0', None, 'new_request', 1, 'x:D1:new_request:1', T0)
ok('alarm new_request attempt 1', AE, 'E1', 'R1', 'new_request', 1, 'R1:D1:new_request:1', T0)
bad('duplicate alarm (FCM retry reuses key)', AE, 'E1b', 'R1', 'new_request', 1, 'R1:D1:new_request:1', T0)
bad('realert with attempt 1', AE, 'E2', 'R1', 'realert', 1, 'R1:D1:realert:1', T0)
ok('realert attempt 2 (new row)', AE, 'E2', 'R1', 'realert', 2, 'R1:D1:realert:2', T0)
ok('report acknowledged (rank 5)', "UPDATE alarm_events SET status='acknowledged', status_rank=5, acknowledged_at=? WHERE id='E1'", T0)
db.execute("UPDATE alarm_events SET status='delivered', status_rank=1 WHERE id='E1'")
check('late lower-rank report ignored (keeps acknowledged)', one("SELECT status FROM alarm_events WHERE id='E1'")[0] == 'acknowledged')
ok('report opened (rank 6)', "UPDATE alarm_events SET status='opened', status_rank=6, opened_at=? WHERE id='E1'", T0)
bad('status/rank mismatch', "UPDATE alarm_events SET status='rang', status_rank=6 WHERE id='E2'")
ok('raw report appended', "INSERT INTO alarm_event_reports (id,alarm_event_id,device_id,reported_status,device_occurred_at,received_at,applied,client_report_id) VALUES ('AR1','E1','D1','delivered',?,?,0,'c1')", T0, T0)
check('ack did not change request status', one("SELECT status FROM appointment_requests WHERE id='R1'")[0] == 'quote_accepted')
ok('revoke device', "UPDATE devices SET revoked_at=?, revoked_by_user_id='U_OWNER' WHERE id='D1'", T0)
bad('un-revoke device', "UPDATE devices SET revoked_at=NULL, revoked_by_user_id=NULL WHERE id='D1'", expect='cannot be undone')

print('\n[audit + append-only]')
ok('audit insert', "INSERT INTO audit_log (id,occurred_at,actor_type,actor_id,action,entity_type,entity_id) VALUES ('AU1',?,'admin','U_OWNER','request.confirmed','appointment_request','R1')", T0)
bad('audit update', "UPDATE audit_log SET action='x'", expect='append-only')
bad('audit delete', "DELETE FROM audit_log", expect='append-only')
bad('status history delete', "DELETE FROM appointment_status_history", expect='append-only')
bad('request delete', "DELETE FROM appointment_requests WHERE id='R2'", expect='instead of delete')
check('no notarial journal table exists', one("SELECT count(*) FROM sqlite_master WHERE name LIKE '%journal%'")[0] == 0)
check('feature flag email ack off by default', one("SELECT enabled FROM feature_flags WHERE key='email_customer_acknowledgment'")[0] == 0)
check('all email feature flags default off', one("SELECT count(*) FROM feature_flags WHERE key LIKE 'email_%' AND enabled=0")[0] == 3)
check('notary is not a PA attorney', one("SELECT notary_is_pa_attorney FROM business_settings_versions")[0] == 0)
check('notary_is_pa_attorney is NOT NULL', one("SELECT \"notnull\" FROM pragma_table_info('business_settings_versions') WHERE name='notary_is_pa_attorney'")[0] == 1)
bad('notary_is_pa_attorney rejects null', "INSERT INTO business_settings_versions (id,version_number,legal_name,phone,registered_address_line1,registered_city,registered_state,registered_postal_code,notary_commission_number,notary_is_pa_attorney,effective_from,created_at) VALUES ('BNULL',2,'X','1','a','c','PA','16602','1',NULL,?,?)", T0, T0, expect='NOT NULL')
check('payment method sort_order is 1 through 9', [r[0] for r in db.execute('SELECT sort_order FROM payment_methods ORDER BY sort_order')] == list(range(1, 10)))

print('\n[payee handle validation]')
def normalize_payee(value):
    raw = json.dumps(value)
    script = (
        "import { normalizePayeeHandle } from './src/payee-handle.ts';"
        "const input = JSON.parse(process.argv[1]);"
        "process.stdout.write(JSON.stringify(normalizePayeeHandle(input)));"
    )
    out = subprocess.check_output(
        ['node', '--experimental-strip-types', '--input-type=module', '-e', script, raw],
        cwd=ROOT, text=True)
    return json.loads(out)
check('payee handle trims', normalize_payee('  @jane  ') == {'ok': True, 'value': '@jane'})
check('payee handle blank becomes null', normalize_payee('   ') == {'ok': True, 'value': None} and normalize_payee('') == {'ok': True, 'value': None} and normalize_payee(None) == {'ok': True, 'value': None})
check('payee handle 120 chars allowed', normalize_payee('a'*120) == {'ok': True, 'value': 'a'*120})
check('payee handle over 120 is 422', normalize_payee('a'*121) == {'ok': False, 'status': 422, 'code': 'validation_failed'})
check('payee handle card-like luhn rejected', normalize_payee('4111-1111-1111-1111')['code'] == 'payee_handle_looks_like_account')
check('payee handle 12-digit account-like rejected', normalize_payee('123456789012')['code'] == 'payee_handle_looks_like_account')
check('payee handle 10-digit phone allowed', normalize_payee('814-555-0100') == {'ok': True, 'value': '814-555-0100'})
check('payee handle dotted 11-digit phone allowed', normalize_payee('1.814.555.0100') == {'ok': True, 'value': '1.814.555.0100'})
pdf = subprocess.check_output(
    ['node', '--experimental-strip-types', '--input-type=module', '-e',
     "import { paymentMethodPdfLine } from '../../packages/print/src/index.ts';"
     "process.stdout.write(paymentMethodPdfLine({code:'zelle',label:'Zelle',enabled:true,instructions:null,payee_handle:'814-555-0100',sort_order:4}));"],
    cwd=ROOT, text=True)
check('pdf line renders payee_handle', pdf == 'Zelle\n814-555-0100')

print('\n[maps terms]')
check('no shared route_cache table', one("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='route_cache'")[0] == 0)
place_cols = [r[1] for r in db.execute('PRAGMA table_info(place_cache)')]
check('place_cache stores place_id lat lng expires_at', set(['place_id','lat','lng','fetched_at','expires_at']).issubset(place_cols))
check('place_cache has no distance or duration columns', not any('mile' in c or 'duration' in c or 'distance' in c for c in place_cols))
bad('place_cache rejects lat/lng kept 31 days', "INSERT INTO place_cache (place_id,lat,lng,fetched_at,expires_at) VALUES ('plc_long',40.5,-78.4,?,'2026-12-22T06:00:00.000Z')", T0, expect='CHECK')
ok('place_cache allows lat/lng for 30 days', "INSERT INTO place_cache (place_id,lat,lng,fetched_at,expires_at) VALUES ('plc_ok',40.5,-78.4,?,'2026-12-21T06:00:00.000Z')", T0)
ok('place_cache keeps place_id without coordinates', "INSERT INTO place_cache (place_id,fetched_at) VALUES ('plc_id_only',?)", T0)
check('routes daily cap 100', one("SELECT daily_cap FROM maps_usage_daily WHERE usage_date='template' AND api='routes'")[0] == 100)
check('places autocomplete cap 300', one("SELECT daily_cap FROM maps_usage_daily WHERE usage_date='template' AND api='places_autocomplete'")[0] == 300)
check('places details cap 300', one("SELECT daily_cap FROM maps_usage_daily WHERE usage_date='template' AND api='places_details'")[0] == 300)
req_cols = {r[1] for r in db.execute('PRAGMA table_info(appointment_requests)')}
qv_cols = {r[1] for r in db.execute('PRAGMA table_info(quote_versions)')}
for col in ('route_round_trip_miles_x100','route_one_way_duration_seconds','route_computed_at','route_maps_request_id'):
    check(f'request stores {col}', col in req_cols)
    check(f'quote version stores {col}', col in qv_cols)

print('\n[dispatch origins stay off public and portal responses]')
# 2223 2nd Ave is BOTH the public registered address and the private home-base origin.
# Assert by row identity and fields, not by grepping the street string.
origins = db.execute("SELECT id, name, address_line1, kind, is_private FROM locations WHERE kind='dispatch_origin' OR is_private=1").fetchall()
public_rows = db.execute("SELECT id, name, address_line1, kind, is_private FROM locations WHERE kind<>'dispatch_origin' AND is_private=0").fetchall()
origin_ids = {r[0] for r in origins}
origin_names = {r[1] for r in origins}
check('home-base origin is private', any(r[2]=='2223 2nd Ave' and r[3]=='dispatch_origin' and r[4]==1 and 'Home Base' in r[1] for r in origins))
check('ultimate detailing origin is private', any('Origin: Ultimate Detailing' in r[1] and r[3]=='dispatch_origin' and r[4]==1 for r in origins))
check('registered address is public and not an origin', any(r[0]=='01JDEFAULTLOCREGISTERED001' and r[2]=='2223 2nd Ave' and r[4]==0 and r[3]=='registered_business' for r in public_rows))
check('public location rows exclude every origin id', origin_ids.isdisjoint({r[0] for r in public_rows}))
check('public location names exclude origin labels', not any(n.startswith('Origin:') for n in (r[1] for r in public_rows)))
check('origin name set includes both dispatch labels', any('Home Base' in n for n in origin_names) and any('Ultimate Detailing' in n for n in origin_names))

ser_path = os.path.join(ROOT, 'src', 'serializers', 'public.ts')
ser = open(ser_path).read()
forbidden = re.search(r'export const DISPATCH_ORIGIN_FORBIDDEN_FIELDS = \[([\s\S]*?)\] as const', ser)
allow = re.search(r'export const PUBLIC_LOCATION_FIELDS = \[([\s\S]*?)\] as const', ser)
check('serializer exports a dispatch-origin denylist', forbidden is not None and allow is not None)
if forbidden and allow:
    denied = set(re.findall(r"'([^']+)'", forbidden.group(1)))
    allowed = re.findall(r"'([^']+)'", allow.group(1))
    check('location allowlist does not include origin fields', denied.isdisjoint(allowed))
    for needle in ('dispatch_origin_type','is_private','is_default_origin','departure_location_id','route_round_trip_miles_x100','route_one_way_duration_seconds','route_computed_at','route_maps_request_id','route_source'):
        check(f'serializer denylist includes {needle}', needle in denied)
    check('serializer drops dispatch_origin rows', "kind === 'dispatch_origin'" in ser and 'is_private' in ser)
    # Same rule the serializer implements, applied to the seeded rows.
    visible = [r for r in db.execute("SELECT id, kind, is_private, name, address_line1 FROM locations")]
    kept = [r for r in visible if not (r[1]=='dispatch_origin' or r[2]==1)]
    check('serializer keeps the public 2223 2nd Ave row', any(r[0]=='01JDEFAULTLOCREGISTERED001' and r[4]=='2223 2nd Ave' for r in kept))
    check('serializer drops the private 2223 2nd Ave origin', all(r[0] != '01JDEFAULTLOCORIGINHOME001' for r in kept))
    check('serializer drops Origin: Ultimate Detailing', all('Origin: Ultimate Detailing' not in r[3] for r in kept))
    check('serializer drops Origin: Home Base', all('Origin: Home Base' not in r[3] for r in kept))

def walk_schema(node, acc, spec, stack):
    if not isinstance(node, (dict, list)) or id(node) in stack:
        return
    stack.add(id(node))
    if isinstance(node, list):
        for item in node:
            walk_schema(item, acc, spec, stack)
        return
    ref = node.get('$ref')
    if isinstance(ref, str) and ref.startswith('#/'):
        target = spec
        for part in ref[2:].split('/'):
            target = target[part]
        walk_schema(target, acc, spec, stack)
    props = node.get('properties')
    if isinstance(props, dict):
        acc['props'].update(props.keys())
        for child in props.values():
            walk_schema(child, acc, spec, stack)
    if 'enum' in node and isinstance(node['enum'], list):
        acc['enums'].update(str(v) for v in node['enum'])
    for key in ('description','title','example'):
        if isinstance(node.get(key), str):
            acc['text'].append(node[key])
    for key in ('allOf','oneOf','anyOf','items'):
        if key in node:
            walk_schema(node[key], acc, spec, stack)
    if isinstance(node.get('additionalProperties'), dict):
        walk_schema(node['additionalProperties'], acc, spec, stack)

openapi_path = os.path.join(ROOT, 'openapi.yaml')
check('openapi.yaml is present for privacy assertions', os.path.exists(openapi_path) and yaml is not None)
if os.path.exists(openapi_path) and yaml is not None:
    spec = yaml.safe_load(open(openapi_path))
    acc = {'props': set(), 'enums': set(), 'text': []}
    for path, item in spec['paths'].items():
        if not (path.startswith('/api/public') or path.startswith('/api/portal') or path == '/q/{code}'):
            continue
        for method, op in item.items():
            if method.startswith('x-') or method == 'parameters':
                continue
            for resp in (op.get('responses') or {}).values():
                walk_schema(resp, acc, spec, set())
    leaked = sorted(p for p in acc['props'] if p in {
        'dispatch_origin_type','is_private','is_default_origin','departure_location_id','departure_temp_address',
        'route_round_trip_miles_x100','route_one_way_duration_seconds','route_computed_at','route_maps_request_id',
        'route_source','route_snapshot','private_value_target_cents','origin_location_id'})
    check('public/portal response schemas omit dispatch-origin fields', leaked == [])
    if leaked:
        print('    leaked properties:', leaked)
    check('public/portal schemas do not enum dispatch_origin', 'dispatch_origin' not in acc['enums'] and 'home_base' not in acc['enums'])
    blob = '\n'.join(acc['text'])
    check('public/portal schemas do not name Origin: Home Base', 'Origin: Home Base' not in blob)
    check('public/portal schemas do not name Origin: Ultimate Detailing', 'Origin: Ultimate Detailing' not in blob)
    # The registered address may appear; exclusion is by origin fields, not by the street string.
    pm = spec['components']['schemas']['PaymentMethod']
    check('PaymentMethod shape includes payee_handle',
          list(pm['properties']) == ['code','label','enabled','instructions','payee_handle','sort_order']
          and pm['properties']['payee_handle']['oneOf'][0]['maxLength'] == 120
          and pm['properties']['code']['enum'] == ['stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check'])
    check('error codes include payee_handle_looks_like_account',
          'payee_handle_looks_like_account' in spec['components']['schemas']['Error']['properties']['error']['properties']['code']['enum'])
    pay_enum = spec['components']['schemas']['Payment']['properties']['method_code']['enum']
    ref_enum = spec['components']['schemas']['Refund']['properties']['method_code']['enum']
    check('payment and refund method enums match the seed codes', pay_enum == ref_enum == pm['properties']['code']['enum'])
    hb = spec['paths']['/api/device/heartbeat']['post']['requestBody']['content']['application/json']['schema']
    perms = hb['properties']['permissions']
    check('heartbeat permissions required booleans', perms['required'] == ['notifications','full_screen','battery_exempt','dnd_override'])
    check('heartbeat channel_importance is 0-5', perms['properties']['channel_importance']['minimum'] == 0 and perms['properties']['channel_importance']['maximum'] == 5)
    check('heartbeat manufacturer max 64', perms['properties']['manufacturer']['maxLength'] == 64)
    check('heartbeat api_level is an integer', perms['properties']['api_level']['type'] == 'integer')
    check('heartbeat optional fields are not required', 'channel_importance' not in perms['required'] and 'manufacturer' not in perms['required'] and 'api_level' not in perms['required'])

print(f'\nRESULT: {passed} passed, {failed} failed')
sys.exit(1 if failed else 0)

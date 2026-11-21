#!/usr/bin/env python3
"""Generates apps/api/openapi.yaml and the endpoint index in docs/backend/API_CONTRACT.md (between markers).
Requires PyYAML."""
import yaml, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # apps/api
REPO = os.path.dirname(os.path.dirname(ROOT))

def ref(n): return {'$ref': f'#/components/schemas/{n}'}
def arr(x): return {'type': 'array', 'items': x}
S = lambda **k: {'type': 'string', **k}
I = lambda **k: {'type': 'integer', **k}
B = {'type': 'boolean'}
CENTS = {'type': 'integer', 'description': 'Integer US cents'}
def method_code():
    return S(enum=['stripe_card','tap_to_pay','cash','zelle','venmo','x_money','cash_app','paypal','check'],
             description='Manual payment method. Recorded by an admin. No card data is stored. No other code.')
TS = {'type': 'string', 'format': 'date-time', 'description': 'ISO-8601 UTC'}
ULID = {'type': 'string', 'pattern': '^[0-9A-HJKMNP-TV-Z]{26}$', 'description': 'ULID'}
def obj(props, req=None, **k):
    o = {'type': 'object', 'properties': props, 'additionalProperties': False, **k}
    if req: o['required'] = req
    return o
def nullable(s): return {'oneOf': [s, {'type': 'null'}]}

schemas = {
 'Error': obj({'error': obj({        'code': S(enum=['bad_request','validation_failed','unauthenticated','forbidden','not_found','conflict',
        'idempotency_key_reuse','turnstile_failed','rate_limited','precondition_failed','illegal_transition','immutable_record',
        'statutory_cap_exceeded','quote_stale','maps_unavailable','payee_handle_looks_like_account','misconfigured','link_expired','payload_too_large','internal']),
        'message': S(), 'details': {'type': 'object', 'additionalProperties': True}, 'request_id': S(description='Cloudflare ray id for support')},
        ['code','message'])}, ['error']),
 'ServiceType': S(enum=['mobile','public_meetup','ultimate_detailing','ron']),
 'TimingType': S(enum=['asap','already_here','later_today','future']),
 'RequesterRole': S(enum=['signer','organizer','business_representative','other_authorized']),
 'RequestStatus': S(enum=['new_request','awaiting_admin_review','more_info_needed','quote_accepted','quote_revision_required',
        'revised_quote_sent','awaiting_customer_acceptance','awaiting_final_confirmation','confirmed','in_progress','completed',
        'incomplete','declined','canceled','no_show']),
 'QuoteVersionStatus': S(enum=['draft','sent','accepted','declined','withdrawn','superseded']),
 'Category': S(enum=['A','B','C','D','E'], description='Spec §13.1: A statutory, B electronic, C travel & coordination, D printing & optional, E discounts & adjustments. F (estimated total) is total_cents, never a line.'),
 'StatutoryActCode': S(enum=['acknowledgment_first_individual','acknowledgment_additional_individual','oath_affirmation','verification_on_oath',
        'witness_signature','certified_copy','protest_negotiable_instrument','electronic_notarial_additional']),
 'Qty': nullable(I(minimum=0)),
 'RouteInput': {'oneOf': [
        obj({'status': S(const='ok'), 'outbound_meters': I(minimum=0), 'return_meters': I(minimum=0)}, ['status','outbound_meters','return_meters']),
        obj({'status': S(const='admin_corrected'), 'round_trip_miles_x100': I(minimum=0), 'reason': S()}, ['status','round_trip_miles_x100','reason']),
        obj({'status': S(const='unavailable')}, ['status'])],
        'description': 'Server-side only. Public clients never send routes; the Worker computes them from the place/address (private origin is never exposed).'},
 'ActEntry': {'type': 'object', 'description': 'Mirrors Quote Engine ActEntry (RULES_SPEC §3).', 'required': ['act_type'], 'additionalProperties': False,
        'properties': {'act_type': S(enum=['acknowledgment','oath_affirmation','verification_on_oath','witness_signature','certified_copy','protest_negotiable_instrument']),
          'document_ref': S(), 'certificates': nullable(arr(obj({'individuals': ref('Qty')}, ['individuals']))),
          'individuals': ref('Qty'), 'signatures': ref('Qty'), 'copies': ref('Qty'), 'pages': ref('Qty'),
          'electronic': B, 'no_charge_reason': S(description='Admin only')}},
 'QuoteInput': obj({
        'service_type': ref('ServiceType'),
        'acts': {'oneOf': [obj({'kind': S(const='known'), 'acts': arr(ref('ActEntry'))}, ['kind','acts']),
                           obj({'kind': S(const='not_sure'), 'description': S(maxLength=2000)}, ['kind'])]},
        'documents_count': ref('Qty'), 'signers_expected': ref('Qty'), 'attendees_expected': ref('Qty'),
        'printing': nullable(obj({'jobs': arr(obj({'pages': ref('Qty'), 'copies': ref('Qty')}, ['pages','copies']))}, ['jobs'])),
        'scanning_packages': I(minimum=0),
        'shipping': nullable(obj({'requested': {'type': 'boolean', 'const': True}, 'destination': S(), 'carrier': S(), 'service_level': S(), 'instructions': S()}, ['requested','destination'])),
        'ron': obj({'platform_charge': obj({'status': S(enum=['none','known','unknown']), 'amount_cents': CENTS}, ['status'])}),
        'review_signals': obj({'described_as_group_signing': B, 'document_requirements_unclear': B, 'payer_unidentified': B,
                               'signer_readiness_uncertain': B, 'witness_arrangements_incomplete': B}),
        }, ['service_type','acts','documents_count','signers_expected'],
        description='Customer-supplied engine input (Quote Engine QuoteInput minus route/admin/waiting, which are server/admin-only). No totals are accepted from clients (§13.2).'),
 'LocationInput': obj({
        'location_kind': S(enum=['customer_location','public_place','special_meeting','remote']),
        'location_subtype': S(enum=['residence','workplace','hospital','nursing_home','hotel','business','other']),
        'google_place_id': S(), 'address': S(maxLength=300), 'name': S(maxLength=200),
        'special_location_id': ULID, 'access_notes': S(maxLength=1000)}, ['location_kind']),
 'TimingInput': obj({'timing_type': ref('TimingType'), 'requested_start_at': TS, 'requested_window_end_at': TS, 'note': S(maxLength=500)}, ['timing_type']),
 'QuoteLineItem': obj({'id': ULID, 'line_key': S(), 'category': ref('Category'), 'code': S(), 'description': S(),
        'quantity': nullable(I()), 'quantity_unit': S(enum=['each','mile_x100','minute','page','flat']),
        'unit_rate_cents': nullable(CENTS), 'amount_cents': nullable(CENTS), 'is_pending': B, 'pending_reason': nullable(S()),
        'statutory_act_code': nullable(ref('StatutoryActCode')), 'statutory_cap_cents': nullable(CENTS), 'is_no_charge': B,
        'adjusts_line_key': nullable(S()), 'reason': nullable(S()), 'sort_order': I()},
        ['line_key','category','code','description','quantity','quantity_unit','unit_rate_cents','amount_cents','is_pending','sort_order'],
        description='amount_cents is null iff is_pending. Mileage quantity is in hundredths of a mile (quantity_unit=mile_x100); amount need not equal quantity x rate.'),
 'PendingComponent': obj({'code': S(enum=['act_type_unknown','act_quantity_unknown','travel_route_unavailable','ron_platform_charge_unknown',
        'ron_act_details_unknown','shipping_rate_pending','printing_quantity_unknown','acts_not_reliably_calculable']),
        'category': ref('Category'), 'line_key': S(), 'message': S()}, ['code','category','message']),
 'Subtotals': obj({'subtotal_statutory_cents': CENTS, 'subtotal_electronic_cents': CENTS, 'subtotal_travel_coordination_cents': CENTS,
        'subtotal_optional_services_cents': CENTS, 'subtotal_discounts_cents': CENTS},
        ['subtotal_statutory_cents','subtotal_electronic_cents','subtotal_travel_coordination_cents','subtotal_optional_services_cents','subtotal_discounts_cents']),
 'QuotePreview': obj({'line_items': arr(ref('QuoteLineItem')), 'subtotals': ref('Subtotals'), 'total_cents': CENTS,
        'is_provisional': B, 'pending_components': arr(ref('PendingComponent')),
        'customer_notices': arr(S()), 'pricing_settings_version_id': ULID, 'statutory_fee_schedule_id': ULID,
        'agreement': ref('AgreementPublic'),
        'preview_token': S(description='HMAC-signed, expires in 30 min; binds normalized input + pricing version + computed totals. Required on submit; server recomputes and rejects with quote_stale if pricing changed.'),
        'preview_expires_at': TS},
        ['line_items','subtotals','total_cents','is_provisional','pending_components','pricing_settings_version_id','agreement','preview_token','preview_expires_at'],
        description='Customer-facing: review_flags and private route data are NOT included (§18). Travel line shows the price only, never the origin.'),
 'AgreementPublic': obj({'agreement_version_id': ULID, 'version_label': S(), 'body_text': S(), 'body_sha256': S()}, ['agreement_version_id','version_label','body_text','body_sha256']),
 'SignatureInput': obj({'signer_name': S(minLength=2, maxLength=200), 'signature_type': S(enum=['typed','drawn']),
        'drawn_png_base64': S(maxLength=200000, description='Required if drawn; stored in R2'), 'checkbox_confirmed': {'type': 'boolean', 'const': True},
        'agreement_version_id': ULID, 'agreement_text_hash': S(minLength=64, maxLength=64, description='Client echo of the server AgreementPublic.body_sha256. The server rejects a mismatch.')},
        ['signer_name','signature_type','checkbox_confirmed','agreement_version_id','agreement_text_hash']),
 'QuoteDiffChange': obj({'kind': S(enum=['increase','added_service','removed_service','changed_act','quantity','location','date','service_type','reduction','waiver']),
        'line_key': S(), 'description': S(), 'before': nullable(S()), 'after': nullable(S()),
        'amount_before_cents': nullable(CENTS), 'amount_after_cents': nullable(CENTS), 'is_material': B},
        ['kind','description','is_material'],
        description='One server-computed change. is_material is set by the server; the client cannot send it.'),
 'QuoteDiff': obj({'changes': arr(ref('QuoteDiffChange'))}, ['changes'],
        description='Server-computed. The version is_material flag is also server-computed from this diff.'),
 'QuoteVersionPublic': obj({'quote_id': ULID, 'quote_version_id': ULID, 'version_number': I(), 'status': ref('QuoteVersionStatus'),
        'line_items': arr(ref('QuoteLineItem')), 'subtotals': ref('Subtotals'), 'total_cents': CENTS, 'is_provisional': B,
        'pending_components': arr(ref('PendingComponent')), 'revision_reason': nullable(S()), 'previous_total_cents': nullable(CENTS),
        'revised_total_cents': nullable(CENTS), 'diff': nullable(ref('QuoteDiff')), 'is_material': B,
        'acceptance_basis': nullable(S(enum=['own_acceptance','decrease_only_prior_acceptance'])),
        'requires_customer_acceptance': B,
        'agreement': nullable(ref('AgreementPublic')),
        'accepted_at': nullable(TS), 'created_at': TS, 'sent_at': nullable(TS),
        'pricing_settings_version_number': I(), 'pdf_url': S()},
        ['quote_id','quote_version_id','version_number','status','line_items','subtotals','total_cents','is_provisional','is_material','created_at'],
        description='is_material is server-computed. agreement is an AgreementPublic when requires_customer_acceptance is true, and null otherwise. diff is null on the first version.'),
 'QuoteVersionAdmin': {'allOf': [ref('QuoteVersionPublic'), obj({'review_flags': arr(S()), 'assumptions': arr(S()), 'inputs': {'type': 'object', 'additionalProperties': True},
        'pricing_settings_version_id': ULID, 'statutory_fee_schedule_id': ULID, 'engine_version': S(), 'snapshot_sha256': nullable(S()),
        'supersedes_version_id': nullable(ULID), 'superseded_by_version_id': nullable(ULID), 'relies_on_acceptance_id': nullable(ULID),
        'customer_notified_at': nullable(TS), 'created_by_user_id': nullable(ULID),
        'acceptance': nullable(ref('QuoteAcceptance')),
        'route_snapshot': nullable(obj({
            'round_trip_miles_x100': I(minimum=0), 'duration_seconds': I(minimum=0),
            'computed_at': TS, 'maps_request_id': S()}, ['round_trip_miles_x100','computed_at'],
            description='Private copy of the route result for this quote version (miles, duration, computed_at, maps request id). Not a shared cache. Never returned on public or portal payloads.'))})]},
 'QuoteAcceptance': obj({'id': ULID, 'quote_version_id': ULID, 'agreement_version_id': ULID, 'agreement_text_hash': S(), 'signer_name': S(),
        'signature_type': S(enum=['typed','drawn']), 'accepted_at': TS, 'ip_address': nullable(S()), 'user_agent': nullable(S()),
        'portal_token_id': nullable(ULID), 'channel': S(enum=['booking_form','portal']), 'accepted_total_cents': CENTS}),
 'RequestSubmit': obj({'service_type': ref('ServiceType'), 'source': S(enum=['web','qr']), 'qr_code': S(), 'timing': ref('TimingInput'),
        'location': ref('LocationInput'), 'quote_input': ref('QuoteInput'), 'preview_token': S(),
        'contact': obj({'full_legal_name': S(minLength=2, maxLength=200), 'mobile_phone': S(maxLength=30), 'email': S(format='email', maxLength=254),
                        'requester_role': ref('RequesterRole')}, ['full_legal_name','mobile_phone','email','requester_role']),
        'document_description': S(minLength=1, maxLength=2000), 'special_instructions': S(maxLength=2000),
        'witness_needed': S(enum=['yes','no','not_sure']), 'signer_readiness': S(enum=['ready','not_ready','not_sure']),
        'payer': obj({'is_requester': B, 'name': S(), 'email': S()}),
        'acceptance': ref('SignatureInput'), 'marketing_consent': B, 'turnstile_token': S()},
        ['service_type','timing','location','quote_input','preview_token','contact','document_description','acceptance','turnstile_token']),
 'RequestSubmitResult': obj({'request_id': ULID, 'request_reference': S(description='Human-friendly sequential reference, e.g. prefix + number'),
        'status': S(const='new_request'), 'quote_id': ULID, 'quote_version_id': ULID, 'total_cents': CENTS, 'is_provisional': B,
        'portal_url': S(description='https://book.centralpanotary.com/r/{request_id}?t={one-time link token}. Shown once; only the hash is stored.'),
        'portal_link_expires_at': TS, 'acknowledgment_email': S(enum=['queued','suppressed_feature_off']),
        'message': S(description='"Request received — awaiting administrator review. This is not a confirmed appointment."')},
        ['request_id','request_reference','status','quote_id','quote_version_id','total_cents','is_provisional','portal_url','portal_link_expires_at','message']),
 'PortalRequest': obj({'request_id': ULID, 'request_reference': S(), 'status': ref('RequestStatus'), 'status_label': S(),
        'status_timeline': arr(obj({'status': ref('RequestStatus'), 'at': TS})), 'service_type': ref('ServiceType'),
        'requested_time': obj({'timing_type': ref('TimingType'), 'requested_start_at': nullable(TS), 'label': S(description='Always "Requested — not confirmed" until status=confirmed')}),
        'confirmed': nullable(obj({'start_at': TS, 'end_at': nullable(TS), 'location_text': nullable(S()), 'instructions': nullable(S()), 'accepted_quote_version_id': ULID})),
        'location_display': nullable(S()), 'current_quote': nullable(ref('QuoteVersionPublic')), 'action_required': nullable(S(enum=['accept_revised_quote','provide_information','respond_to_proposal'])),
        'open_proposals': arr(ref('Proposal')), 'business_contact': obj({'phone': S(), 'email': nullable(S())})},
        ['request_id','request_reference','status','status_label','service_type','requested_time'],
        description='Never includes internal notes, review flags, feasibility, private origin, or other customers (§18).'),
 'Proposal': obj({'id': ULID, 'kind': S(enum=['time','location','time_and_location']), 'proposed_start_at': nullable(TS), 'proposed_end_at': nullable(TS),
        'proposed_location_text': nullable(S()), 'message': nullable(S()), 'status': S(enum=['sent','accepted','declined','withdrawn','superseded']), 'created_at': TS}),
 'Message': obj({'id': ULID, 'sender_type': S(enum=['customer','admin','system']), 'kind': S(), 'body': S(), 'created_at': TS,
        'related_entity_type': nullable(S()), 'related_entity_id': nullable(S()), 'read_by_customer_at': nullable(TS)}),
 'InvoiceLine': obj({'line_key': S(), 'category': ref('Category'), 'code': S(), 'description': S(), 'quantity': I(), 'quantity_unit': S(),
        'unit_rate_cents': nullable(CENTS), 'amount_cents': CENTS, 'statutory_act_code': nullable(ref('StatutoryActCode')),
        'billing_confirmed_by_admin': B, 'adjusts_line_key': nullable(S()), 'reason': nullable(S())}),
 'Invoice': obj({'id': ULID, 'invoice_number': nullable(I()), 'invoice_number_display': nullable(S()), 'status': S(enum=['draft','issued','void']),
        'payment_state': S(enum=['draft','unpaid','partially_paid','paid','overpaid','refunded','void']),
        'request_id': ULID, 'request_reference': S(), 'customer_name': S(), 'bill_to_name': S(), 'service_date': nullable(S(format='date')),
        'meeting_location_text': nullable(S()), 'line_items': arr(ref('InvoiceLine')), 'subtotals': ref('Subtotals'), 'total_cents': CENTS,
        'paid_cents': CENTS, 'refunded_cents': CENTS, 'balance_cents': CENTS, 'payments': arr(ref('Payment')),
        'accepted_payment_methods': nullable(arr(ref('PaymentMethod'))),
        'business': ref('BusinessHeader'), 'issued_at': nullable(TS), 'voided_at': nullable(TS), 'void_reason': nullable(S()),
        'corrects_invoice_id': nullable(ULID), 'pdf_url': nullable(S())},
        description='accepted_payment_methods is the ordered list of enabled methods snapshotted at issue and immutable after that. Null while draft.'),
 'BusinessHeader': obj({'legal_name': S(), 'address_lines': arr(S()), 'phone': S(), 'notary_commission_number': S(), 'website': nullable(S())}),
 'Payment': obj({'id': ULID, 'invoice_id': ULID, 'payer_name': S(), 'amount_cents': CENTS, 'method_code': method_code(), 'method_display': S(),
        'reference': nullable(S()), 'received_at': TS, 'status': S(enum=['recorded','void']), 'void_reason': nullable(S()),
        'receipt_id': nullable(ULID), 'refunds': arr(ref('Refund'))}),
 'Refund': obj({'id': ULID, 'payment_id': ULID, 'invoice_id': ULID, 'amount_cents': CENTS, 'method_code': method_code(), 'reason': S(), 'refunded_at': TS,
        'status': S(enum=['recorded','void']), 'void_reason': nullable(S())}),
 'Receipt': obj({'id': ULID, 'receipt_number': I(), 'receipt_number_display': S(), 'kind': S(enum=['payment','refund']), 'invoice_id': ULID,
        'payment_id': nullable(ULID), 'refund_id': nullable(ULID), 'amount_cents': CENTS, 'total_paid_cents': CENTS, 'balance_remaining_cents': CENTS,
        'snapshot': {'type': 'object', 'additionalProperties': True},
        'accepted_payment_methods': arr(ref('PaymentMethod')),
        'status': S(enum=['issued','void']), 'issued_at': TS, 'pdf_url': nullable(S())},
        description='accepted_payment_methods is snapshotted when the receipt is issued and does not change if settings change later.'),
 'PaymentMethod': obj({'code': method_code(), 'label': S(), 'enabled': B, 'instructions': nullable(S()),
        'payee_handle': nullable(S(maxLength=120, description='Trimmed handle shown to the customer. Empty becomes null. 10–11 digit phone numbers are allowed. A digit run of 12 or more, or a 13–19 digit run that passes Luhn, is rejected with 422 payee_handle_looks_like_account. Longer than 120 characters is 422 validation_failed.')),
        'sort_order': I(minimum=0)},
        ['code','label','enabled','instructions','payee_handle','sort_order'],
        description='Display-only setting. Payments are recorded manually. No processor integration and no card data is stored. Seed order: Card via Stripe, Tap to Pay, Cash, Zelle, Venmo, X Money, Cash App, PayPal, Check. payee_handle is included in the invoice and receipt accepted_payment_methods snapshot and on those PDFs.'),
 'AdminRequestSummary': obj({'request_id': ULID, 'request_reference': S(), 'admin_url': S(description='https://app.centralpanotary.com/requests/{request_id}'),
        'customer_name': S(), 'service_type': ref('ServiceType'), 'timing_type': ref('TimingType'), 'requested_start_at': nullable(TS),
        'location_display': nullable(S()), 'signer_count': nullable(I()), 'quoted_total_cents': nullable(CENTS), 'quote_is_provisional': B,
        'quote_acceptance_status': S(enum=['accepted','revision_sent','revision_declined','none']), 'urgency': S(enum=['asap','same_day','future']),
        'status': ref('RequestStatus'), 'needs_review': B, 'review_flags': arr(S()), 'received_at': TS}),
 'RequestIntake': obj({'document_description': nullable(S()), 'expected_signer_count': nullable(I()), 'signer_count_unsure': B,
        'document_count': nullable(I()), 'notarial_act_count': nullable(I()), 'act_type_unsure': B, 'signature_count': nullable(I()),
        'certificate_count': nullable(I()), 'additional_ack_individuals': nullable(I()), 'expected_attendee_count': nullable(I()),
        'is_group_signing': B, 'witness_needed': nullable(S(enum=['yes','no','not_sure'])),
        'witness_arrangements': nullable(S(enum=['customer_provides','needs_arranging','incomplete','not_applicable'])),
        'signer_readiness': nullable(S(enum=['ready','not_ready','not_sure'])), 'payer_identified': nullable(B),
        'printing_requested': B, 'scanning_requested': B, 'shipping_requested': B, 'special_instructions': nullable(S()),
        'review_flags': arr(S()), 'needs_review': B},
        ['signer_count_unsure','act_type_unsure','is_group_signing','printing_requested','scanning_requested','shipping_requested','review_flags','needs_review']),
 'RequestLocation': obj({'location_kind': S(enum=['customer_location','public_place','special_meeting','remote']),
        'location_subtype': nullable(S(enum=['residence','workplace','hospital','nursing_home','hotel','business','other'])),
        'location_id': nullable(ULID), 'location_name': nullable(S()), 'location_address': nullable(S()),
        'location_google_place_id': nullable(S()), 'location_lat': nullable({'type': 'number'}), 'location_lng': nullable({'type': 'number'}),
        'location_access_notes': nullable(S()), 'location_approved_at': nullable(TS), 'location_approved_by': nullable(ULID)},
        ['location_kind'],
        description='Customer meeting location. Dispatch origins are not included.'),
 'AppointmentParty': obj({'id': ULID, 'role': S(enum=['requester','payer','organizer','signer','witness','attendee']),
        'customer_id': nullable(ULID), 'full_name': nullable(S()), 'email': nullable(S()), 'phone': nullable(S()), 'notes': nullable(S()), 'created_at': TS},
        ['id','role','created_at']),
 'InternalNote': obj({'id': ULID, 'body': S(), 'author_id': ULID, 'created_at': TS}, ['id','body','author_id','created_at'],
        description='Admin-only. Never returned by public or portal APIs.'),
 'StatusHistoryEntry': obj({'id': S(), 'from_status': nullable(ref('RequestStatus')), 'to_status': ref('RequestStatus'),
        'actor_type': S(enum=['admin','customer','system']), 'actor_id': nullable(S()), 'reason': nullable(S()), 'changed_at': TS},
        ['id','to_status','actor_type','changed_at']),
 'ChangeRequest': obj({'id': ULID, 'kind': S(enum=['reschedule','cancel','other']), 'details': S(), 'preferred_start_at': nullable(TS),
        'status': S(enum=['open','resolved','declined']), 'created_at': TS, 'resolved_at': nullable(TS), 'resolution_note': nullable(S())},
        ['id','kind','details','status','created_at']),
 'AppointmentChecklist': obj({'confirmed_signer_count': nullable(I()), 'total_documents': nullable(I()), 'notarization_count': nullable(I()),
        'witness_requirements_done': B, 'signer_id_readiness_done': B, 'expected_duration_minutes': nullable(I()),
        'logistics_done': B, 'paying_party_done': B, 'accepted_quote_done': B, 'updated_at': TS},
        ['witness_requirements_done','signer_id_readiness_done','logistics_done','paying_party_done','accepted_quote_done','updated_at']),
 'AppointmentOutcome': obj({'arrived_at': nullable(TS), 'waiting_started_at': nullable(TS), 'signers_ready_at': nullable(TS),
        'appointment_started_at': nullable(TS), 'ended_at': nullable(TS), 'waiting_minutes': nullable(I(minimum=0)),
        'delay_reason': nullable(S()), 'printing_completed': nullable(B), 'scanning_completed': nullable(B), 'shipping_completed': nullable(B),
        'incomplete_reason': nullable(S()), 'outcome_notes_internal': nullable(S()), 'updated_at': TS}, ['updated_at'],
        description='Logistics only. Not a notarial journal.'),
 'ScheduleConflict': obj({'request_id': ULID, 'start_at': TS, 'end_at': nullable(TS)}, ['request_id','start_at']),
 'AdminRequestDetail': obj({'summary': ref('AdminRequestSummary'), 'customer': ref('Customer'), 'intake': ref('RequestIntake'),
        'parties': arr(ref('AppointmentParty')), 'location': ref('RequestLocation'),
        'quote': obj({'quote_id': ULID, 'current_version_id': ULID, 'accepted_version_id': nullable(ULID), 'versions': arr(ref('QuoteVersionAdmin'))}),
        'agreement_acceptances': arr(ref('QuoteAcceptance')), 'messages': arr(ref('Message')), 'internal_notes': arr(ref('InternalNote')),
        'history': arr(ref('StatusHistoryEntry')), 'proposals': arr(ref('Proposal')), 'change_requests': arr(ref('ChangeRequest')),
        'checklist': nullable(ref('AppointmentChecklist')), 'outcome': nullable(ref('AppointmentOutcome')), 'invoices': arr(ref('Invoice')),
        'alarm_events': arr(ref('AlarmEvent')), 'conflicts': arr(ref('ScheduleConflict')),
        'allowed_actions': arr(S())}),
 'BusinessSettings': obj({'id': ULID, 'version_number': I(), 'legal_name': S(), 'phone': S(), 'website': nullable(S()), 'public_email': nullable(S()),
        'registered_address_line1': S(), 'registered_address_line2': nullable(S()), 'registered_city': S(), 'registered_state': S(),
        'registered_postal_code': S(), 'notary_commission_number': S(), 'notary_is_pa_attorney': {'type': 'integer', 'enum': [0, 1]},
        'non_attorney_disclaimer_text': S(), 'appointment_only_disclosure_text': S(), 'penndot_disclosure_text': nullable(S()),
        'private_value_target_cents': nullable(CENTS), 'invoice_number_prefix': nullable(S()), 'receipt_number_prefix': nullable(S()),
        'request_reference_prefix': nullable(S()), 'timezone': S(), 'effective_from': TS, 'created_at': TS},
        ['id','version_number','legal_name','phone','registered_address_line1','registered_city','registered_state','registered_postal_code',
         'notary_commission_number','notary_is_pa_attorney','non_attorney_disclaimer_text','appointment_only_disclosure_text','timezone','effective_from','created_at']),
 'BusinessSettingsWrite': obj({'legal_name': S(), 'phone': S(), 'website': nullable(S()), 'public_email': nullable(S()),
        'registered_address_line1': S(), 'registered_address_line2': nullable(S()), 'registered_city': S(), 'registered_state': S(),
        'registered_postal_code': S(), 'notary_commission_number': S(), 'notary_is_pa_attorney': {'type': 'integer', 'enum': [0, 1]},
        'non_attorney_disclaimer_text': S(), 'appointment_only_disclosure_text': S(), 'penndot_disclosure_text': nullable(S()),
        'private_value_target_cents': nullable(CENTS), 'invoice_number_prefix': nullable(S()), 'receipt_number_prefix': nullable(S()),
        'request_reference_prefix': nullable(S()), 'timezone': S()},
        ['legal_name','phone','registered_address_line1','registered_city','registered_state','registered_postal_code',
         'notary_commission_number','notary_is_pa_attorney','non_attorney_disclaimer_text','appointment_only_disclosure_text','timezone']),
 'QrCode': obj({'id': ULID, 'code': S(), 'location_id': ULID, 'service_type_code': ref('ServiceType'), 'label': nullable(S()),
        'is_active': B, 'created_at': TS, 'location_name': S(), 'tagged_request_count': I(), 'sign_document_id': nullable(ULID)},
        ['id','code','location_id','service_type_code','is_active','created_at','location_name','tagged_request_count'],
        description='is_active false means retired. A retired code still resolves: GET /q/{code} returns 302 with qr_status=unknown.'),
 'CalendarAppointment': obj({'request_id': ULID, 'request_reference': S(), 'status': ref('RequestStatus'), 'start_at': TS, 'end_at': nullable(TS),
        'customer_name': S(), 'service_type': ref('ServiceType'), 'location_display': nullable(S())},
        ['request_id','request_reference','status','start_at','customer_name','service_type']),
 'CalendarRequested': obj({'request_id': ULID, 'request_reference': S(), 'timing_type': ref('TimingType'), 'requested_start_at': nullable(TS),
        'customer_name': S(), 'urgency': S(enum=['asap','same_day','future'])},
        ['request_id','request_reference','timing_type','customer_name','urgency']),
 'CalendarBlock': obj({'id': ULID, 'kind': S(enum=['available','unavailable','busy','travel_buffer','hold','note']), 'starts_at': TS, 'ends_at': TS,
        'title': nullable(S()), 'notes': nullable(S()), 'request_id': nullable(ULID), 'canceled_at': nullable(TS)},
        ['id','kind','starts_at','ends_at']),
 'AvailabilityMode': obj({'id': ULID, 'mode': S(enum=['available','busy','busy_detailing','reviewing_requests','unavailable','custom']),
        'custom_label': nullable(S()), 'starts_at': TS, 'ends_at': nullable(TS), 'note': nullable(S())},
        ['id','mode','starts_at']),
 'ExportStatus': obj({'backup_run_id': ULID, 'status': S(enum=['running','succeeded','failed']),
        'download_url': nullable(S(description='Short-lived signed URL. Null until status is succeeded.'))},
        ['backup_run_id','status','download_url']),
 'QuoteStaleError': obj({'error': obj({'code': S(const='quote_stale'), 'message': S(),
        'details': obj({'preview': ref('QuotePreview')}, ['preview']), 'request_id': nullable(S())}, ['code','message','details'])}, ['error']),
 'Feasibility': obj({'estimated_gross_revenue_cents': CENTS, 'statutory_subtotal_cents': CENTS, 'travel_admin_subtotal_cents': CENTS,
        'round_trip_miles_x100': nullable(I()), 'estimated_travel_minutes': nullable(I()), 'expected_duration_minutes': nullable(I()),
        'total_time_commitment_minutes': nullable(I()), 'departure': obj({'location_id': nullable(ULID), 'type': S(enum=['home_base','ultimate_detailing','temporary']), 'label': S()}),
        'route_source': S(enum=['google_routes','admin_manual','unavailable']), 'conflicts': arr(obj({'request_id': ULID, 'start_at': TS})),
        'private_value_target_cents': nullable(CENTS), 'meets_value_target': nullable(B)},
        description='PRIVATE (§10.4). Internal decision aid only; never sent to customers.'),
 'AdminAction': {'oneOf': [
        obj({'action': S(const='confirm'), 'confirmed_start_at': TS, 'confirmed_end_at': TS, 'confirmed_location_text': S(), 'confirmed_instructions': S(),
             'quote_version_id': ULID, 'conflict_override_reason': S(), 'notify_customer': B, 'reason': S()}, ['action','confirmed_start_at','quote_version_id']),
        obj({'action': S(const='propose'), 'kind': S(enum=['time','location','time_and_location']), 'proposed_start_at': TS, 'proposed_end_at': TS,
             'proposed_location_text': S(), 'proposed_location_place_id': S(), 'message': S()}, ['action','kind']),
        obj({'action': S(const='request_info'), 'message': S()}, ['action','message']),
        obj({'action': S(enum=['mark_reviewing','require_revision','start','complete','no_show','await_final_confirmation']), 'reason': S()}, ['action']),
        obj({'action': S(enum=['decline','cancel','incomplete']), 'reason': S(minLength=1)}, ['action','reason'])],
        'description': 'Each action maps to an edge in appointment_status_transitions (actor=admin). "complete" records logistics only — it never creates a notarial journal entry or asserts a notarial act occurred (§22).'},
 'Customer': obj({'id': ULID, 'full_legal_name': S(), 'mobile_phone': S(), 'email': S(), 'created_at': TS, 'archived_at': nullable(TS),
        'outstanding_cents': CENTS, 'request_count': I(), 'marketing_consent': nullable(B)}),
 'AdminQuoteEdit': obj({'base': S(enum=['accepted','current'], description='Version to revise from'),
        'pricing_basis': S(enum=['snapshot','current_settings'], description='D-4: default keeps the superseded version\'s settings'),
        'input_changes': {'type': 'object', 'additionalProperties': True, 'description': 'Partial QuoteInput patch (quantities, service, location, route correction, shipping actual_rate_cents, waiting)'},
        'admin_edits': obj({'rate_overrides': arr(obj({'line_key': S(), 'unit_rate_cents': CENTS, 'reason': S()}, ['line_key','unit_rate_cents','reason'])),
            'adjustments': arr(obj({'adjusts_line_key': S(), 'amount_cents': I(maximum=-1), 'kind': S(enum=['discount','waiver','reduction']), 'reason': S()}, ['adjusts_line_key','amount_cents','kind','reason'])),
            'added_services': arr(obj({'code': S(), 'description': S(), 'category': S(enum=['C','D']), 'quantity': I(minimum=0), 'unit_rate_cents': CENTS, 'reason': S()}, ['code','description','category','quantity','unit_rate_cents','reason'])),
            'removed_line_keys': arr(obj({'line_key': S(), 'reason': S()}, ['line_key','reason']))}),
        'route_correction': ref('RouteInput'), 'revision_reason': S(minLength=1), 'expected_duration_minutes': I(minimum=0)}, ['revision_reason'],
        description='Server computes is_material by diffing; the client cannot set it.'),
 'PricingSettingsVersion': obj({'id': ULID, 'version_number': I(), 'status': S(enum=['draft','active','retired']), 'statutory_fee_schedule_id': ULID,
        **{k: nullable(I(minimum=0)) for k in ['mobile_base_travel_cents','mileage_rate_cents_per_mile','meetup_over_tiers_base_cents',
          'meetup_over_tiers_rate_cents_per_mile','ud_coordination_fee_cents','printing_per_page_per_copy_cents','scanning_package_cents',
          'waiting_included_minutes','waiting_per_minute_cents','ron_electronic_fee_per_act_cents','review_signer_threshold']},
        'meetup_tiers': arr(obj({'tier_order': I(minimum=1), 'max_round_trip_miles_x100': I(minimum=1), 'fee_cents': CENTS}, ['tier_order','max_round_trip_miles_x100','fee_cents'])),
        'optional_services': arr(obj({'code': S(), 'display_name': S(), 'unit': S(enum=['flat','per_unit','per_minute','individually_quoted']), 'rate_cents': nullable(CENTS), 'customer_selectable': B})),
        'discount_presets': arr(obj({'code': S(), 'display_name': S(), 'kind': S(enum=['fixed','percent']), 'amount_cents': nullable(CENTS), 'percent_bps': nullable(I(minimum=0, maximum=10000)), 'applies_to_category': nullable(S(enum=['A','B','C','D']))})),
        'field_hints': {'type': 'object', 'additionalProperties': obj({'is_proposed': B, 'label': S(), 'source_ref': S()}, ['is_proposed'])},
        'notes': nullable(S()), 'effective_from': nullable(TS), 'created_at': TS, 'activated_at': nullable(TS)}),
 'Device': obj({'id': ULID, 'label': S(), 'platform': S(const='android'), 'model': nullable(S()), 'app_version': nullable(S()), 'enrolled_at': TS,
        'enrolled_by_user_id': ULID, 'last_seen_at': nullable(TS), 'revoked_at': nullable(TS), 'has_fcm_token': B}),
 'AlarmStatus': S(enum=['sent','delivered','rang','suppressed_mode','suppressed_disabled','stale','snoozed','timed_out','acknowledged','opened'],
        description='status_rank: sent=0, delivered=1, rang=2, suppressed_mode=2, suppressed_disabled=2, stale=2, snoozed=3, timed_out=4, acknowledged=5, opened=6. Server keeps the highest; ties keep the first. Every report is stored in alarm_event_reports regardless.'),
 'AlarmEvent': obj({'alarm_event_id': ULID, 'request_id': nullable(ULID), 'type': S(enum=['new_request','realert','test']), 'attempt': I(minimum=1),
        'idempotency_key': S(description='{request_id}:{device_id}:{type}:{attempt}'), 'priority': S(enum=['asap','normal']),
        'status': ref('AlarmStatus'), 'status_rank': I(minimum=0, maximum=6), 'created_at': TS, 'snoozed_until': nullable(TS),
        'request': nullable(obj({'request_reference': S(), 'service_type': ref('ServiceType'), 'timing_type': ref('TimingType'),
             'customer_first_name': S(), 'received_at': TS, 'admin_url': S()}))}),
 'AlarmReport': obj({'status': S(enum=['delivered','rang','suppressed_mode','suppressed_disabled','stale','snoozed','timed_out','acknowledged','opened']),
        'device_occurred_at': TS, 'client_report_id': ULID, 'snoozed_until': TS, 'details': {'type': 'object', 'additionalProperties': True}},
        ['status','device_occurred_at','client_report_id']),
 'AlarmSettings': obj({'enabled': B, 'mode': S(enum=['all','asap_only']), 'quiet_mode': B, 'ringtone_uri': nullable(S()), 'vibration': B,
        'repeat_enabled': B, 'repeat_interval_seconds': nullable(I(minimum=1)), 'max_realerts': nullable(I(minimum=0)),
        'alarm_duration_seconds': nullable(I(minimum=1)), 'snooze_minutes': nullable(I(minimum=1)), 'availability_mode': S()}),
 'AuditEntry': obj({'id': S(), 'occurred_at': TS, 'actor_type': S(enum=['admin','customer','system','device','engine']), 'actor_id': nullable(S()),
        'action': S(), 'entity_type': S(), 'entity_id': S(), 'request_id': nullable(S()), 'before': nullable({'type': 'object'}),
        'after': nullable({'type': 'object'}), 'reason': nullable(S()), 'ip_address': nullable(S())}),
 'AdminUser': obj({'id': ULID, 'email': S(), 'display_name': S(), 'role': S(enum=['owner','admin','readonly']), 'is_active': B,
        'created_at': TS, 'revoked_at': nullable(TS), 'last_login_at': nullable(TS)}),
 'Page': obj({'next_cursor': nullable(S()), 'total': nullable(I())}),
 'PortalLinkResult': obj({'portal_url': S(), 'expires_at': TS, 'portal_token_id': ULID, 'emailed': S(enum=['queued','suppressed_feature_off','not_requested'])},
        ['portal_url','expires_at','portal_token_id']),
 'PublicConfig': obj({'services': arr(obj({'code': ref('ServiceType'), 'display_name': S(), 'public_description': nullable(S()), 'is_primary': B, 'sort_order': I()})),
        'special_locations': arr(obj({'id': ULID, 'name': S(), 'address': S(), 'public_description': S(), 'qr_slug': nullable(S())})),
        'disclosures': obj({'appointment_only': S(), 'non_attorney': S(), 'penndot': nullable(S()), 'requested_time_notice': S()},
            ['appointment_only','non_attorney','requested_time_notice'],
            description='appointment_only and non_attorney are always present. The notary is not a PA attorney (notary_is_pa_attorney=0), so non_attorney is the verbatim disclaimer.'),
        'agreement': ref('AgreementPublic'), 'routes_available': B, 'turnstile_site_key': S(),
        'maps_embed_key': nullable(S(description='Referrer-restricted Maps Embed API key. Public by design. Null until configured.')),
        'business': ref('BusinessHeader'), 'pricing_settings_version_number': I(),
        'optional_services': arr(obj({'code': S(), 'display_name': S(), 'customer_selectable': B}))},
        description='No private origins, value targets, or hidden pricing config (§18). Rate amounts are not exposed here; customers see prices via quote preview.'),
}

# ---------------- paths ----------------
paths = {}
SEC_PUBLIC = []
SEC_PORTAL = [{'portalSession': []}]
SEC_ADMIN = [{'cfAccess': []}]
SEC_DEVICE = [{'deviceCredential': []}]
IDEM = {'$ref': '#/components/parameters/IdempotencyKey'}
def P(name, where='path', schema=None, required=None, desc=None):
    p = {'name': name, 'in': where, 'required': where == 'path' if required is None else required, 'schema': schema or ULID}
    if desc: p['description'] = desc
    return p
STD_ERR = {k: {'$ref': f'#/components/responses/{v}'} for k, v in [('400','BadRequest'),('401','Unauthenticated'),('403','Forbidden'),('404','NotFound'),('409','Conflict'),('422','Validation'),('429','RateLimited')]}
index_rows = []
def op(method, path, group, summary, auth, roles=None, req=None, resp=None, params=None, idem=False, rate=None, status='200', desc=None, extra_resp=None, tag=None, skip_status=None, maps_unavailable=False, location_desc=None):
    o = {'tags': [tag or group], 'summary': summary, 'operationId': re.sub(r'[^a-zA-Z0-9]+', '_', f'{method}_{path}').strip('_')}
    d = []
    if desc: d.append(desc)
    if roles: d.append(f'Roles: {", ".join(roles)}.')
    if rate: d.append(f'Rate limit: {rate}.')
    if idem: d.append('Requires Idempotency-Key header (16–128 chars). Same key + same body replays the stored response; same key + different body returns 409 idempotency_key_reuse. Keys retained 24h (submit) / 30 days (money).')
    o['description'] = ' '.join(d) if d else summary
    o['security'] = {'public': SEC_PUBLIC, 'portal': SEC_PORTAL, 'admin': SEC_ADMIN, 'device': SEC_DEVICE}[auth]
    if roles: o['x-roles'] = roles
    if rate: o['x-rate-limit'] = rate
    prm = list(params or [])
    if idem: prm.append(IDEM)
    if prm: o['parameters'] = prm
    if req is not None:
        o['requestBody'] = {'required': True, 'content': {'application/json': {'schema': req}}}
    r = {}
    if status == '302':
        header = {'schema': S()}
        if location_desc:
            header['description'] = location_desc
        r['302'] = {'description': 'Redirect', 'headers': {'Location': header}}
    elif status == 'pdf':
        r['200'] = {'description': 'PDF (US Letter)', 'content': {'application/pdf': {'schema': S(format='binary')}}}
    else:
        r[status] = {'description': 'OK', 'content': {'application/json': {'schema': resp or obj({'ok': {'type': 'boolean', 'const': True}}, ['ok'])}}}
    skip = set(skip_status or [])
    for k, v in STD_ERR.items():
        if auth == 'public' and k in ('401', '403'): continue
        if k in skip: continue
        r[k] = v
    if maps_unavailable:
        r['503'] = {'description': 'maps_unavailable. The daily cap was reached or Maps could not be called. The UI falls back to a manual address. Travel becomes pending review for manual pricing.',
                    'content': {'application/json': {'schema': ref('Error')}}}
    if extra_resp: r.update(extra_resp)
    o['responses'] = r
    paths.setdefault(path, {})[method] = o
    index_rows.append((group, method.upper(), path, auth + (f' ({"/".join(roles)})' if roles else ''), 'yes' if idem else '', rate or '', summary))

W = ['owner', 'admin']; R = ['owner', 'admin', 'readonly']; O = ['owner']
rid = P('request_id'); qid = P('quote_id'); vn = P('version_number', schema=I(minimum=1))

# Public
op('get', '/api/public/config', 'Public', 'Booking config: services, special locations, disclosures, active agreement, routes flag, Turnstile site key', 'public', rate='120/min/IP', resp=ref('PublicConfig'))
op('get', '/q/{code}', 'Public', 'Stable QR entry. Always 302. Unknown or retired codes and inactive locations do not 404', 'public',
   params=[P('code', schema=S()), P('when', 'query', S(enum=['asap','already_here','future']), False, 'Passed through on the redirect when present')],
   status='302', rate='120/min/IP', skip_status=['404'],
   location_desc='Active code: /book?service={service_type}&special_location_id={location_ulid}&source=qr&qr={code}[&when=asap|already_here|future]. Unknown or retired code: /book?qr={code}&qr_status=unknown. Inactive location: the active-code URL plus qr_status=location_inactive. when is copied from the query when it is asap, already_here, or future.',
   desc='No 404. An unknown or retired code redirects to /book?qr={code}&qr_status=unknown. An inactive location redirects with qr_status=location_inactive. when is passed through.')
op('get', '/api/public/places/autocomplete', 'Public', 'Server-proxied Google Places autocomplete (restricted key, session tokens, daily cap)', 'public',
   params=[P('input', 'query', S(minLength=3, maxLength=120), True), P('session_token', 'query', S(), True), P('mode', 'query', S(enum=['address','public_place']), False)],
   resp=obj({'predictions': arr(obj({'place_id': S(), 'description': S()}))}), rate='30/min/IP; global daily cap (maps_usage_daily) -> 503 maps_unavailable, UI falls back to manual address', maps_unavailable=True)
op('get', '/api/public/places/{place_id}', 'Public', 'Server-proxied place details. Ends the Places session', 'public', params=[P('place_id', schema=S()), P('session_token', 'query', S(), True)],
   resp=obj({'place_id': S(), 'formatted_address': S(), 'name': nullable(S()),
             'location': obj({'lat': {'type': 'number', 'minimum': -90, 'maximum': 90, 'description': 'Degrees, rounded to 4 decimal places.'},
                              'lng': {'type': 'number', 'minimum': -180, 'maximum': 180, 'description': 'Degrees, rounded to 4 decimal places.'}}, ['lat','lng'],
                             description='Customer destination only. lat/lng may be served from place_cache for up to 30 days. No route distance or duration.')},
            ['place_id','formatted_address','location']),
   rate='30/min/IP', maps_unavailable=True,
   desc='location is the customer destination pin, rounded to 4 decimal places. Coordinates may be cached for at most 30 days. This response never includes a dispatch origin.')
op('get', '/api/public/agreements/{agreement_version_id}', 'Public', 'Fee agreement text by version (legal pages)', 'public', params=[P('agreement_version_id')], resp=ref('AgreementPublic'), rate='60/min/IP')
op('post', '/api/public/quotes/preview', 'Public', 'Instant itemized quote (server-computed; no persistence). Call on every change (debounced)', 'public',
   req=obj({'service_type': ref('ServiceType'), 'location': ref('LocationInput'), 'timing': ref('TimingInput'), 'quote_input': ref('QuoteInput')}, ['service_type','quote_input']),
   resp=ref('QuotePreview'), maps_unavailable=True, rate='60/min/IP; route result is stored on the request/quote (no shared route cache) and counted against the Maps daily cap (routes 100; Worker stops near 80). Over cap -> travel pending review',
   desc='Route is computed server-side from the private dispatch origin and stored on the request and the quote version (miles_x100, duration, computed_at, maps request id). It is not cached across requests. If Maps is unavailable or a daily cap is reached, the travel line is pending (travel_route_unavailable) and the quote is provisional for manual pricing. Never returns the origin or the miles. Customers see only the computed travel line item.')
op('post', '/api/public/requests', 'Public', 'Submit request with accepted quote + agreement (Turnstile). Creates customer, request (new_request), quote v1 (accepted), acceptance, portal link, alarm events, notifications in ONE D1 batch', 'public',
   req=ref('RequestSubmit'), resp=ref('RequestSubmitResult'), status='201', idem=True, rate='5/10min/IP and 20/day/email',
   desc='Turnstile verified server-side (siteverify) before any write. Server recomputes the quote from quote_input; if it differs from preview_token totals or the pricing version changed, returns 409 quote_stale with a fresh preview. NEVER confirms: status is new_request. Duplicate alarm retries cannot create duplicate requests (Idempotency-Key + submission_idempotency_key UNIQUE).',
   extra_resp={'409': {'description': 'quote_stale includes details.preview (QuotePreview). idempotency_key_reuse uses Error.',
                       'content': {'application/json': {'schema': {'oneOf': [ref('QuoteStaleError'), ref('Error')]}}}}})

# Portal
op('post', '/api/portal/session', 'Portal', 'Exchange magic-link token for a short-lived HttpOnly session cookie scoped to one request', 'public',
   req=obj({'request_id': ULID, 'token': S(minLength=32)}, ['request_id','token']),
   resp=obj({'request_id': ULID, 'session_expires_at': TS}, ['request_id','session_expires_at']), rate='10/min/IP',
   desc='Sets cookie cpn_portal (HttpOnly, Secure, SameSite=Lax, Path=/api/portal). Expired/revoked link -> 410 link_expired (reveals nothing about the request).',
   extra_resp={'410': {'description': 'link_expired', 'content': {'application/json': {'schema': ref('Error')}}}})
op('delete', '/api/portal/session', 'Portal', 'Sign out of portal session', 'portal')
op('get', '/api/portal/requests/{request_id}', 'Portal', 'Request status, timeline, requested/confirmed time, current quote summary, action required', 'portal', params=[rid], resp=ref('PortalRequest'), rate='120/min/session')
op('get', '/api/portal/requests/{request_id}/quotes', 'Portal', 'All customer-visible quote versions with line items (earlier versions read-only)', 'portal', params=[rid], resp=obj({'versions': arr(ref('QuoteVersionPublic'))}))
op('post', '/api/portal/quotes/{quote_id}/versions/{version_number}/accept', 'Portal', 'Accept a sent (revised) quote version with agreement + signature. Does NOT confirm the appointment', 'portal',
   params=[qid, vn], req=ref('SignatureInput'), resp=obj({'quote_version_id': ULID, 'acceptance_id': ULID, 'request_status': ref('RequestStatus')}), idem=True, rate='10/min/session',
   desc='Batch: INSERT quote_acceptances -> UPDATE prior accepted version to superseded -> UPDATE this version accepted(own_acceptance) -> request status quote_accepted (actor=customer) -> audit -> admin alarm/notification. 409 if the version is not in status sent.')
op('post', '/api/portal/quotes/{quote_id}/versions/{version_number}/decline', 'Portal', 'Decline a sent revised version; prior accepted version remains the agreement', 'portal',
   params=[qid, vn], req=obj({'reason': S(maxLength=2000)}), resp=obj({'request_status': ref('RequestStatus')}), idem=True)
op('get', '/api/portal/quotes/{quote_id}/versions/{version_number}/pdf', 'Portal', 'Quote version PDF', 'portal', params=[qid, vn], status='pdf')
op('get', '/api/portal/requests/{request_id}/messages', 'Portal', 'Conversation (customer-visible messages only; poll every 15–30 s)', 'portal', params=[rid, P('since', 'query', TS, False)], resp=obj({'messages': arr(ref('Message'))}))
op('post', '/api/portal/requests/{request_id}/messages', 'Portal', 'Send message to administrator', 'portal', params=[rid], req=obj({'body': S(minLength=1, maxLength=4000)}, ['body']), resp=ref('Message'), status='201', idem=True, rate='20/hour/session')
op('post', '/api/portal/requests/{request_id}/change-requests', 'Portal', 'Request reschedule/cancellation (admin decides; does not change status)', 'portal', params=[rid],
   req=obj({'kind': S(enum=['reschedule','cancel','other']), 'details': S(minLength=1, maxLength=2000), 'preferred_start_at': TS}, ['kind','details']), resp=obj({'change_request_id': ULID}), status='201', idem=True, rate='10/day/session')
op('post', '/api/portal/requests/{request_id}/proposals/{proposal_id}/respond', 'Portal', 'Accept/decline an admin time/location proposal (admin still must confirm)', 'portal', params=[rid, P('proposal_id')],
   req=obj({'response': S(enum=['accept','decline']), 'note': S(maxLength=1000)}, ['response']), resp=ref('Proposal'), idem=True)
op('get', '/api/portal/requests/{request_id}/invoices', 'Portal', 'Issued invoices for this request', 'portal', params=[rid], resp=obj({'invoices': arr(ref('Invoice'))}))
op('get', '/api/portal/invoices/{invoice_id}', 'Portal', 'Invoice detail with payments and balance (must belong to session request)', 'portal', params=[P('invoice_id')], resp=ref('Invoice'))
op('get', '/api/portal/invoices/{invoice_id}/pdf', 'Portal', 'Invoice PDF', 'portal', params=[P('invoice_id')], status='pdf')
op('get', '/api/portal/receipts/{receipt_id}', 'Portal', 'Receipt detail', 'portal', params=[P('receipt_id')], resp=ref('Receipt'))
op('get', '/api/portal/receipts/{receipt_id}/pdf', 'Portal', 'Receipt PDF', 'portal', params=[P('receipt_id')], status='pdf')
op('get', '/api/portal/requests/{request_id}/receipts', 'Portal', 'Receipts for this request', 'portal', params=[rid], resp=obj({'receipts': arr(ref('Receipt'))}, ['receipts']))
op('get', '/api/portal/payment-methods', 'Portal', 'Accepted payment methods + instructions (display only; no online payment)', 'portal', resp=obj({'payment_methods': arr(ref('PaymentMethod'))}, ['payment_methods']),
   desc='Each entry is {code, label, enabled, instructions, payee_handle, sort_order}. payee_handle is string or null. Display-only. Payments are recorded manually. No processor integration and no card data is stored.')

# Admin: identity & requests
op('get', '/api/admin/me', 'Admin', 'Current admin identity and role (from Cloudflare Access JWT + admin_users)', 'admin', R, resp=obj({'user': ref('AdminUser'), 'permissions': arr(S())}))
op('get', '/api/admin/requests', 'Admin requests', 'Request inbox with search/sort/filter (ASAP + Already Here pinned)', 'admin', R,
   params=[P('status', 'query', S(), False, 'comma-separated RequestStatus'), P('service_type', 'query', ref('ServiceType'), False), P('urgency', 'query', S(enum=['asap','same_day','future']), False),
           P('needs_review', 'query', B, False), P('q', 'query', S(), False, 'name/phone/email/reference'), P('from', 'query', TS, False), P('to', 'query', TS, False),
           P('sort', 'query', S(enum=['received_desc','received_asc','requested_start','total_desc']), False), P('cursor', 'query', S(), False), P('limit', 'query', I(minimum=1, maximum=200), False)],
   resp=obj({'items': arr(ref('AdminRequestSummary')), 'page': ref('Page'), 'availability_mode': S()}))
op('get', '/api/admin/requests/{request_id}', 'Admin requests', 'Request detail (deep link https://app.centralpanotary.com/requests/{request_id})', 'admin', R, params=[rid], resp=ref('AdminRequestDetail'))
op('get', '/api/admin/requests/{request_id}/feasibility', 'Admin requests', 'Private feasibility panel (§10.4)', 'admin', R, params=[rid], resp=ref('Feasibility'))
op('patch', '/api/admin/requests/{request_id}', 'Admin requests', 'Edit intake/flags/location approval/route origin/duration/buffers (does not change status)', 'admin', W, params=[rid],
   req=obj({'is_group_signing': B, 'review_flags': arr(S()), 'needs_review': B, 'location_approved': B, 'departure_location_id': ULID, 'departure_temp_address': S(),
            'route_round_trip_miles_x100': I(minimum=0), 'route_reason': S(), 'expected_duration_minutes': I(minimum=0), 'travel_buffer_minutes': I(minimum=0),
            'document_description': S(), 'special_instructions': S()}), resp=ref('AdminRequestDetail'),
   desc='Changing location/route/quantities does not alter any sent/accepted quote; use quote revise to price changes.')
op('post', '/api/admin/requests/{request_id}/actions', 'Admin requests', 'Status actions: confirm, propose, request_info, decline, cancel, incomplete, no_show, start, complete, mark_reviewing, require_revision', 'admin', W, params=[rid],
   req=ref('AdminAction'), resp=ref('AdminRequestDetail'), idem=True,
   desc='confirm is the ONLY path to Confirmed; requires an accepted quote version and no unaccepted revision outstanding (DB trigger enforced). Overlap with another confirmed appointment returns 409 conflict unless conflict_override_reason is supplied.')
op('post', '/api/admin/requests/{request_id}/portal-link', 'Admin requests', 'Issue a new expiring portal link (optionally revoke older links); audit-logged', 'admin', W, params=[rid],
   req=obj({'revoke_existing': B, 'expires_in_days': I(minimum=1, maximum=90), 'send_email': B}), resp=ref('PortalLinkResult'), status='201')
op('post', '/api/admin/requests/{request_id}/resend-acknowledgment', 'Admin requests', 'Re-queue the request acknowledgment email with a fresh portal link (suppressed if feature flag off)', 'admin', W, params=[rid],
   resp=obj({'notification_id': ULID, 'status': S(enum=['queued','suppressed_feature_off'])}), idem=True)
op('get', '/api/admin/requests/{request_id}/history', 'Admin requests', 'Status history + audit entries for the request', 'admin', R, params=[rid], resp=obj({'status_history': arr({'type': 'object'}), 'audit': arr(ref('AuditEntry'))}))
op('get', '/api/admin/requests/{request_id}/messages', 'Admin requests', 'Conversation', 'admin', R, params=[rid], resp=obj({'messages': arr(ref('Message'))}))
op('post', '/api/admin/requests/{request_id}/messages', 'Admin requests', 'Send customer message (kinds per §16)', 'admin', W, params=[rid],
   req=obj({'kind': S(enum=['general','info_request','proposal','revised_quote','agreement_link','confirmation','payment_link','invoice','receipt','completion']), 'body': S(minLength=1, maxLength=8000),
            'related_entity_type': S(), 'related_entity_id': S(), 'notify_email': B}, ['kind','body']), resp=ref('Message'), status='201', idem=True)
op('post', '/api/admin/requests/{request_id}/notes', 'Admin requests', 'Add internal note (never customer-visible)', 'admin', W, params=[rid], req=obj({'body': S(minLength=1)}, ['body']), resp=obj({'id': ULID}), status='201')
op('put', '/api/admin/requests/{request_id}/checklist', 'Admin requests', 'Group appointment checklist (§8)', 'admin', W, params=[rid], req={'type': 'object', 'additionalProperties': True}, resp={'type': 'object'})
op('put', '/api/admin/requests/{request_id}/outcome', 'Admin requests', 'Record logistics: arrival, waiting, ready time, services completed, incomplete reason (NOT a notarial journal)', 'admin', W, params=[rid],
   req=obj({'arrived_at': TS, 'waiting_started_at': TS, 'signers_ready_at': TS, 'appointment_started_at': TS, 'ended_at': TS, 'waiting_minutes': I(minimum=0),
            'delay_reason': S(), 'printing_completed': B, 'scanning_completed': B, 'shipping_completed': B, 'incomplete_reason': S(), 'outcome_notes_internal': S()}), resp={'type': 'object'})
op('get', '/api/admin/requests/{request_id}/parties', 'Admin requests', 'Requester, payer, organizer, signers, witnesses, attendees (§8)', 'admin', R, params=[rid], resp=obj({'parties': arr({'type': 'object'})}))
op('post', '/api/admin/requests/{request_id}/parties', 'Admin requests', 'Add party', 'admin', W, params=[rid], req=obj({'role': S(enum=['requester','payer','organizer','signer','witness','attendee']), 'full_name': S(), 'email': S(), 'phone': S(), 'notes': S()}, ['role']), resp=obj({'id': ULID}), status='201')
op('post', '/api/admin/requests/{request_id}/shipments', 'Admin requests', 'Record shipment/tracking (§7.3)', 'admin', W, params=[rid],
   req=obj({'destination': S(), 'carrier': S(), 'service_level': S(), 'tracking_number': S(), 'carrier_cost_cents': CENTS, 'shipped_at': TS}, ['destination']), resp=obj({'id': ULID}), status='201')
op('post', '/api/admin/requests/{request_id}/change-requests/{change_request_id}/resolve', 'Admin requests', 'Resolve a customer change request', 'admin', W, params=[rid, P('change_request_id')],
   req=obj({'status': S(enum=['resolved','declined']), 'resolution_note': S()}, ['status']))

# Admin quotes
op('get', '/api/admin/quotes', 'Admin quotes', 'Quotes list with version count and provisional state', 'admin', R, params=[P('status', 'query', ref('QuoteVersionStatus'), False), P('cursor', 'query', S(), False)], resp=obj({'items': arr({'type': 'object'}), 'page': ref('Page')}))
op('get', '/api/admin/quotes/{quote_id}', 'Admin quotes', 'Quote with all versions, acceptances, diffs', 'admin', R, params=[qid], resp=obj({'quote_id': ULID, 'request_id': ULID, 'versions': arr(ref('QuoteVersionAdmin'))}))
op('post', '/api/admin/quotes/{quote_id}/versions/preview', 'Admin quotes', 'Recalculate a revision without saving (manual editor live preview); returns is_material classification', 'admin', W, params=[qid],
   req=ref('AdminQuoteEdit'), resp={'allOf': [ref('QuotePreview'), obj({'is_material': B, 'classification': S(enum=['material','decrease_only']), 'diff': ref('QuoteDiff'), 'previous_total_cents': CENTS, 'review_flags': arr(S())})]})
op('post', '/api/admin/quotes/{quote_id}/versions', 'Admin quotes', 'Create revision (new version). send=true presents it: material -> status sent (customer must accept); decrease-only -> accepted on prior acceptance, prior superseded, customer notified', 'admin', W, params=[qid],
   req={'allOf': [ref('AdminQuoteEdit'), obj({'send': B, 'message_to_customer': S()})]}, resp=ref('QuoteVersionAdmin'), status='201', idem=True,
   desc='Server computes is_material by diffing against the accepted version (RULES_SPEC D-5); an increase or any added/changed service/act/quantity/location/date/service type is material. Decrease-only batch: UPDATE prior accepted -> superseded, UPDATE new draft -> accepted (acceptance_basis=decrease_only_prior_acceptance, relies_on_acceptance_id), INSERT notifications(event_type=quote_revised_decrease), audit. Statutory caps enforced (422 statutory_cap_exceeded).')
op('post', '/api/admin/quotes/{quote_id}/versions/{version_number}/send', 'Admin quotes', 'Send an existing draft version', 'admin', W, params=[qid, vn], req=obj({'message_to_customer': S()}), resp=ref('QuoteVersionAdmin'), idem=True)
op('post', '/api/admin/quotes/{quote_id}/versions/{version_number}/withdraw', 'Admin quotes', 'Withdraw a draft/sent version (prior accepted version stays in force)', 'admin', W, params=[qid, vn], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('QuoteVersionAdmin'))
op('get', '/api/admin/quotes/{quote_id}/versions/{version_number}/pdf', 'Admin quotes', 'Quote version PDF', 'admin', R, params=[qid, vn], status='pdf')

# Calendar & availability
op('get', '/api/admin/calendar', 'Admin calendar', 'Day/week/month view: confirmed appointments, pending requests with requested times, blocks, buffers, conflicts', 'admin', R,
   params=[P('from', 'query', TS, True), P('to', 'query', TS, True)], resp=obj({'appointments': arr(ref('CalendarAppointment')), 'requested': arr(ref('CalendarRequested')), 'blocks': arr(ref('CalendarBlock')), 'conflicts': arr(ref('ScheduleConflict')), 'availability_modes': arr(ref('AvailabilityMode'))}, ['appointments','requested','blocks','conflicts','availability_modes']))
op('post', '/api/admin/calendar/blocks', 'Admin calendar', 'Create availability/unavailability/travel buffer/hold block', 'admin', W,
   req=obj({'kind': S(enum=['available','unavailable','busy','travel_buffer','hold','note']), 'starts_at': TS, 'ends_at': TS, 'title': S(), 'notes': S(), 'request_id': ULID}, ['kind','starts_at','ends_at']), resp=obj({'id': ULID}), status='201')
op('patch', '/api/admin/calendar/blocks/{block_id}', 'Admin calendar', 'Edit or cancel block (canceled_at, never hard-deleted)', 'admin', W, params=[P('block_id')], req={'type': 'object', 'additionalProperties': True})
op('get', '/api/admin/availability', 'Admin calendar', 'Current availability mode + recent history', 'admin', R, resp=obj({'current': nullable(ref('AvailabilityMode')), 'history': arr(ref('AvailabilityMode'))}, ['current','history']))
op('put', '/api/admin/availability', 'Admin calendar', 'Set mode (Available, Busy, Busy Detailing, Reviewing Requests, Unavailable, Custom). Never blocks intake', 'admin', W,
   req=obj({'mode': S(enum=['available','busy','busy_detailing','reviewing_requests','unavailable','custom']), 'custom_label': S(), 'ends_at': TS, 'note': S()}, ['mode']), resp=ref('AvailabilityMode'))

# Customers
op('get', '/api/admin/customers', 'Admin customers', 'Search/filter customers', 'admin', R, params=[P('q', 'query', S(), False), P('has_balance', 'query', B, False), P('cursor', 'query', S(), False)], resp=obj({'items': arr(ref('Customer')), 'page': ref('Page')}))
op('get', '/api/admin/customers/{customer_id}', 'Admin customers', 'Profile with requests, quotes, agreements, messages, invoices, payments, receipts, notes, balance (§17)', 'admin', R, params=[P('customer_id')], resp={'type': 'object'})
op('patch', '/api/admin/customers/{customer_id}', 'Admin customers', 'Edit contact details / archive / merge', 'admin', W, params=[P('customer_id')], req=obj({'full_legal_name': S(), 'mobile_phone': S(), 'email': S(), 'archived': B, 'merge_into_id': ULID}), resp=ref('Customer'))
op('get', '/api/admin/customers/{customer_id}/export', 'Admin customers', 'Export one customer\'s data (JSON or CSV zip)', 'admin', W, params=[P('customer_id'), P('format', 'query', S(enum=['json','csv']), False)], resp={'type': 'object'})

# Financial
op('get', '/api/admin/invoices', 'Admin financial', 'List invoices', 'admin', R, params=[P('status', 'query', S(), False), P('payment_state', 'query', S(), False), P('request_id', 'query', ULID, False), P('cursor', 'query', S(), False)], resp=obj({'items': arr(ref('Invoice')), 'page': ref('Page')}))
op('post', '/api/admin/invoices', 'Admin financial', 'Create draft invoice from the accepted quote version (lines copied; statutory lines need billing_confirmed_by_admin for acts actually performed)', 'admin', W,
   req=obj({'request_id': ULID, 'quote_version_id': ULID, 'bill_to_name': S(), 'bill_to_email': S(), 'bill_to_address': S(), 'bill_to_party_id': ULID, 'service_date': S(format='date'),
            'line_items': arr(ref('InvoiceLine')), 'notes_customer': S(), 'due_date': S(format='date')}, ['request_id','bill_to_name']), resp=ref('Invoice'), status='201', idem=True,
   desc='Never bills statutory fees for acts not performed (§8, test 34): A/B lines require billing_confirmed_by_admin=true. This billing confirmation is not a notarial journal entry.')
op('get', '/api/admin/invoices/{invoice_id}', 'Admin financial', 'Invoice detail', 'admin', R, params=[P('invoice_id')], resp=ref('Invoice'))
op('patch', '/api/admin/invoices/{invoice_id}', 'Admin financial', 'Edit draft invoice (409 immutable_record once issued)', 'admin', W, params=[P('invoice_id')], req={'type': 'object', 'additionalProperties': True}, resp=ref('Invoice'))
op('post', '/api/admin/invoices/{invoice_id}/issue', 'Admin financial', 'Issue: assigns next sequential invoice number, freezes, renders PDF to R2', 'admin', W, params=[P('invoice_id')], req=obj({'notify_customer': B}), resp=ref('Invoice'), idem=True)
op('post', '/api/admin/invoices/{invoice_id}/void', 'Admin financial', 'Void an invoice (reason required; never deleted)', 'admin', W, params=[P('invoice_id')], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('Invoice'), idem=True)
op('post', '/api/admin/invoices/{invoice_id}/correct', 'Admin financial', 'Issue corrected invoice: voids original and creates a new draft with corrects_invoice_id (§15.3)', 'admin', W, params=[P('invoice_id')], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('Invoice'), status='201', idem=True)
op('get', '/api/admin/invoices/{invoice_id}/pdf', 'Admin financial', 'Invoice PDF', 'admin', R, params=[P('invoice_id')], status='pdf')
op('get', '/api/admin/payments', 'Admin financial', 'List payments', 'admin', R, params=[P('invoice_id', 'query', ULID, False), P('from', 'query', TS, False), P('to', 'query', TS, False)], resp=obj({'items': arr(ref('Payment'))}))
op('post', '/api/admin/payments', 'Admin financial', 'Record manual payment (partial/multiple/multiple payers). No card data', 'admin', W,
   req=obj({'invoice_id': ULID, 'payer_name': S(), 'payer_party_id': ULID, 'amount_cents': I(minimum=1), 'method_code': method_code(), 'reference': S(maxLength=100), 'received_at': TS, 'note': S(), 'issue_receipt': B}, ['invoice_id','payer_name','amount_cents','method_code','received_at']),
   resp=obj({'payment': ref('Payment'), 'receipt': nullable(ref('Receipt')), 'invoice_balance_cents': CENTS}), status='201', idem=True)
op('post', '/api/admin/payments/{payment_id}/void', 'Admin financial', 'Void payment (reason; refunds must be voided first)', 'admin', W, params=[P('payment_id')], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('Payment'), idem=True)
op('get', '/api/admin/refunds', 'Admin financial', 'List refunds', 'admin', R, resp=obj({'items': arr(ref('Refund'))}))
op('post', '/api/admin/refunds', 'Admin financial', 'Record refund against a payment (cannot exceed payment)', 'admin', W,
   req=obj({'payment_id': ULID, 'amount_cents': I(minimum=1), 'method_code': method_code(), 'reason': S(minLength=1), 'reference': S(maxLength=100), 'refunded_at': TS, 'issue_receipt': B}, ['payment_id','amount_cents','method_code','reason','refunded_at']),
   resp=obj({'refund': ref('Refund'), 'receipt': nullable(ref('Receipt'))}), status='201', idem=True)
op('post', '/api/admin/refunds/{refund_id}/void', 'Admin financial', 'Void refund record', 'admin', W, params=[P('refund_id')], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('Refund'), idem=True)
op('get', '/api/admin/receipts', 'Admin financial', 'List receipts', 'admin', R, resp=obj({'items': arr(ref('Receipt'))}))
op('post', '/api/admin/receipts', 'Admin financial', 'Issue receipt for a recorded payment/refund (next sequential number, immutable snapshot, PDF)', 'admin', W,
   req=obj({'payment_id': ULID, 'refund_id': ULID, 'corrects_receipt_id': ULID}), resp=ref('Receipt'), status='201', idem=True)
op('post', '/api/admin/receipts/{receipt_id}/void', 'Admin financial', 'Void receipt (then issue corrected receipt)', 'admin', W, params=[P('receipt_id')], req=obj({'reason': S(minLength=1)}, ['reason']), resp=ref('Receipt'), idem=True)
op('get', '/api/admin/receipts/{receipt_id}/pdf', 'Admin financial', 'Receipt PDF', 'admin', R, params=[P('receipt_id')], status='pdf')
op('post', '/api/admin/print/batch', 'Admin financial', 'Merge several invoices/receipts/quotes into one PDF for printing (§15.3)', 'admin', R,
   req=obj({'documents': arr(obj({'kind': S(enum=['invoice','receipt','quote_version','qr_sign']), 'id': ULID}, ['kind','id']))}, ['documents']), status='pdf')

# Settings & pricing
op('get', '/api/admin/pricing-settings', 'Admin settings', 'List pricing versions (active, drafts, history)', 'admin', R, resp=obj({'items': arr(ref('PricingSettingsVersion'))}))
op('post', '/api/admin/pricing-settings', 'Admin settings', 'Create new draft version (optionally cloned from active)', 'admin', O, req={'allOf': [ref('PricingSettingsVersion'), obj({'clone_from_id': ULID})]}, resp=ref('PricingSettingsVersion'), status='201')
op('get', '/api/admin/pricing-settings/{pricing_settings_version_id}', 'Admin settings', 'Get one version', 'admin', R, params=[P('pricing_settings_version_id')], resp=ref('PricingSettingsVersion'))
op('patch', '/api/admin/pricing-settings/{pricing_settings_version_id}', 'Admin settings', 'Edit draft version (409 immutable_record if not draft)', 'admin', O, params=[P('pricing_settings_version_id')], req=ref('PricingSettingsVersion'), resp=ref('PricingSettingsVersion'))
op('post', '/api/admin/pricing-settings/{pricing_settings_version_id}/activate', 'Admin settings', 'Activate (retires previous active). Affects new quotes only; accepted quotes keep their snapshot', 'admin', O, params=[P('pricing_settings_version_id')],
   req=obj({'acknowledge_legal_review': {'type': 'boolean', 'const': True}}, ['acknowledge_legal_review']), resp=ref('PricingSettingsVersion'),
   desc='Requires a locked statutory schedule; validatePricingSettings must pass (e-fee <= statutory max, ascending tiers). UI must remind that a configured fee is not automatically lawful (§21).')
op('get', '/api/admin/statutory-schedules', 'Admin settings', 'Statutory fee schedules', 'admin', R, resp=obj({'items': arr({'type': 'object'})}))
op('post', '/api/admin/statutory-schedules', 'Admin settings', 'Create draft schedule (e.g. after a law change)', 'admin', O, req={'type': 'object'}, resp={'type': 'object'}, status='201')
op('post', '/api/admin/statutory-schedules/{schedule_id}/lock', 'Admin settings', 'Lock schedule (immutable thereafter)', 'admin', O, params=[P('schedule_id')], resp={'type': 'object'})
op('get', '/api/admin/settings/business', 'Admin settings', 'Current business settings (header, disclosures, private value target, number prefixes)', 'admin', R, resp=ref('BusinessSettings'))
op('post', '/api/admin/settings/business', 'Admin settings', 'Save new business settings version (append-only)', 'admin', O, req=ref('BusinessSettingsWrite'), resp=ref('BusinessSettings'), status='201')
op('get', '/api/admin/settings/agreements', 'Admin settings', 'Agreement versions', 'admin', R, resp=obj({'items': arr({'type': 'object'})}))
op('post', '/api/admin/settings/agreements', 'Admin settings', 'Create draft agreement version (server computes body_sha256)', 'admin', O, req=obj({'version_label': S(), 'body_text': S(minLength=1)}, ['version_label','body_text']), resp={'type': 'object'}, status='201')
op('post', '/api/admin/settings/agreements/{agreement_version_id}/activate', 'Admin settings', 'Activate agreement version (text frozen)', 'admin', O, params=[P('agreement_version_id')], resp={'type': 'object'})
op('get', '/api/admin/settings/locations', 'Admin settings', 'Locations incl. private dispatch origins', 'admin', R, resp=obj({'items': arr({'type': 'object'})}))
op('post', '/api/admin/settings/locations', 'Admin settings', 'Add location (registered, office of record, special meeting, dispatch origin)', 'admin', O, req={'type': 'object', 'additionalProperties': True}, resp={'type': 'object'}, status='201')
op('patch', '/api/admin/settings/locations/{location_id}', 'Admin settings', 'Edit/deactivate location', 'admin', O, params=[P('location_id')], req={'type': 'object', 'additionalProperties': True}, resp={'type': 'object'})
op('get', '/api/admin/settings/service-types', 'Admin settings', 'Service types', 'admin', R, resp=obj({'items': arr({'type': 'object'})}))
op('patch', '/api/admin/settings/service-types/{code}', 'Admin settings', 'Edit display name/description/order/active', 'admin', O, params=[P('code', schema=ref('ServiceType'))], req={'type': 'object'}, resp={'type': 'object'})
op('get', '/api/admin/settings/payment-methods', 'Admin settings', 'Accepted payment methods (display only)', 'admin', R, resp=obj({'payment_methods': arr(ref('PaymentMethod'))}, ['payment_methods']),
   desc='Each entry is {code, label, enabled, instructions, payee_handle, sort_order}. payee_handle is string or null. Display-only. Payments are recorded manually. No processor integration and no card data is stored.')
op('put', '/api/admin/settings/payment-methods', 'Admin settings', 'Replace list (codes in use are deactivated, never deleted). No card/bank numbers', 'admin', O, req=obj({'payment_methods': arr(ref('PaymentMethod'))}, ['payment_methods']), resp=obj({'payment_methods': arr(ref('PaymentMethod'))}, ['payment_methods']),
   desc='Body and response use {code, label, enabled, instructions, payee_handle, sort_order}. payee_handle is trimmed; empty becomes null; longer than 120 characters is 422 validation_failed. After spaces, dashes, and dots are removed, a digit run of 12 or more, or a 13-19 digit run that passes Luhn, is 422 payee_handle_looks_like_account. 10-11 digit phone numbers are allowed. Codes are the closed enum on PaymentMethod. A code that payments already use is disabled (enabled=false), never deleted. No card data.')
op('get', '/api/admin/settings/alarm', 'Admin settings', 'Global alarm settings (+ per-device overrides)', 'admin', R, resp=obj({'global': ref('AlarmSettings'), 'devices': {'type': 'object', 'additionalProperties': ref('AlarmSettings')}}))
op('put', '/api/admin/settings/alarm', 'Admin settings', 'Update global or per-device alarm settings', 'admin', W, req={'allOf': [ref('AlarmSettings'), obj({'device_id': ULID})]}, resp=ref('AlarmSettings'))
op('get', '/api/admin/settings/feature-flags', 'Admin settings', 'Feature flags (e.g. email_customer_acknowledgment, off by default)', 'admin', R, resp=obj({'items': arr(obj({'key': S(), 'enabled': B, 'description': S()}))}))
op('put', '/api/admin/settings/feature-flags/{key}', 'Admin settings', 'Toggle flag', 'admin', O, params=[P('key', schema=S())], req=obj({'enabled': B}, ['enabled']), resp={'type': 'object'})

# Devices, QR, audit, users, backups
op('get', '/api/admin/devices', 'Admin devices', 'Authorized devices', 'admin', R, resp=obj({'items': arr(ref('Device'))}))
op('post', '/api/admin/devices/enrollment-codes', 'Admin devices', 'Mint one-time enrollment code (10 min); shown once as code + QR', 'admin', W, req=obj({'label': S()}), resp=obj({'enrollment_code_id': ULID, 'code': S(), 'expires_at': TS}), status='201')
op('post', '/api/admin/devices/{device_id}/revoke', 'Admin devices', 'Revoke device immediately (credential + FCM token unusable)', 'admin', W, params=[P('device_id')], req=obj({'reason': S()}), resp=ref('Device'))
op('post', '/api/admin/devices/{device_id}/test-alarm', 'Admin devices', 'Send test alarm (type=test, no request)', 'admin', W, params=[P('device_id')], resp=ref('AlarmEvent'), status='201', rate='6/min')
op('get', '/api/admin/alarm-events', 'Admin devices', 'Notification history (alarm events + reports)', 'admin', R, params=[P('request_id', 'query', ULID, False), P('device_id', 'query', ULID, False), P('cursor', 'query', S(), False)], resp=obj({'items': arr(ref('AlarmEvent')), 'page': ref('Page')}))
op('get', '/api/admin/qr-codes', 'Admin devices', 'QR sign codes with tagged-request counts', 'admin', R, resp=obj({'items': arr(ref('QrCode'))}, ['items']), tag='Admin QR')
op('post', '/api/admin/qr-codes', 'Admin devices', 'Create QR code for a special meeting location (stable URL /q/{code})', 'admin', W, req=obj({'location_id': ULID, 'service_type_code': ref('ServiceType'), 'label': S()}, ['location_id','service_type_code']), resp=ref('QrCode'), status='201', tag='Admin QR')
op('patch', '/api/admin/qr-codes/{qr_code_id}', 'Admin devices', 'Update label, retire (is_active false), or move a QR code to another location', 'admin', W, params=[P('qr_code_id')],
   req=obj({'label': nullable(S()), 'is_active': B, 'location_id': ULID}), resp=ref('QrCode'), tag='Admin QR',
   desc='Retiring a code (is_active=false) does not 404 /q/{code}. A retired code still redirects to /book?qr={code}&qr_status=unknown. Changing location_id does not require reprinting the sign.')
op('get', '/api/admin/qr-codes/{qr_code_id}/sign.pdf', 'Admin devices', 'Printable US Letter QR sign with required disclosures', 'admin', R, params=[P('qr_code_id')], status='pdf', tag='Admin QR')
op('get', '/api/admin/audit', 'Admin audit', 'Search audit log (append-only)', 'admin', R, params=[P('entity_type', 'query', S(), False), P('entity_id', 'query', S(), False), P('actor_id', 'query', S(), False), P('action', 'query', S(), False), P('from', 'query', TS, False), P('to', 'query', TS, False), P('cursor', 'query', S(), False)], resp=obj({'items': arr(ref('AuditEntry')), 'page': ref('Page')}))
op('get', '/api/admin/users', 'Admin audit', 'Admin users', 'admin', O, resp=obj({'items': arr(ref('AdminUser'))}))
op('post', '/api/admin/users', 'Admin audit', 'Add admin user (must also be allowed in the Cloudflare Access policy)', 'admin', O, req=obj({'email': S(format='email'), 'display_name': S(), 'role': S(enum=['owner','admin','readonly'])}, ['email','display_name','role']), resp=ref('AdminUser'), status='201')
op('patch', '/api/admin/users/{user_id}', 'Admin audit', 'Change role/name (cannot remove last owner)', 'admin', O, params=[P('user_id')], req=obj({'display_name': S(), 'role': S(enum=['owner','admin','readonly'])}), resp=ref('AdminUser'))
op('post', '/api/admin/users/{user_id}/revoke', 'Admin audit', 'Revoke admin access (also remove from Access policy)', 'admin', O, params=[P('user_id')], req=obj({'reason': S()}), resp=ref('AdminUser'))
op('post', '/api/admin/exports', 'Admin audit', 'Full business data export (D1 tables -> JSON/CSV in R2, signed download URL)', 'admin', O, req=obj({'format': S(enum=['json','csv'])}), resp=ref('ExportStatus'), status='202', tag='Admin backups')
op('get', '/api/admin/exports/{backup_run_id}', 'Admin audit', 'Export status and a short-lived download URL', 'admin', O, params=[P('backup_run_id')], resp=ref('ExportStatus'), tag='Admin backups',
   desc='download_url is null until status is succeeded. The URL is short-lived.')
op('get', '/api/admin/backups', 'Admin audit', 'Backup/export/restore-test runs', 'admin', O, resp=obj({'items': arr({'type': 'object'})}), tag='Admin backups')

# Device
op('post', '/api/device/enroll', 'Device', 'Exchange one-time enrollment code for a device credential', 'public',
   req=obj({'enrollment_code': S(minLength=8), 'label': S(), 'fcm_token': S(), 'app_version': S(), 'os_version': S(), 'model': S()}, ['enrollment_code','fcm_token']),
   resp=obj({'device_id': ULID, 'device_credential': S(description='Shown once; store in Android Keystore. Sent as Authorization: Device <credential>'), 'settings': ref('AlarmSettings')}), status='201', rate='5/10min/IP',
   desc='enrolled_by_user_id is copied from device_enrollment_codes.created_by_user_id. Code is single-use and expires.')
op('put', '/api/device/fcm-token', 'Device', 'Register/rotate FCM token', 'device', req=obj({'fcm_token': S()}, ['fcm_token']), rate='30/hour/device')
op('post', '/api/device/heartbeat', 'Device', 'Report app version / last seen; returns settings + availability mode', 'device',
   req=obj({'app_version': S(), 'permissions': obj({
        'notifications': B, 'full_screen': B, 'battery_exempt': B, 'dnd_override': B,
        'channel_importance': I(minimum=0, maximum=5, description='Android NotificationManager importance of the alarm channel (0–5).'),
        'manufacturer': S(maxLength=64), 'api_level': I()},
        ['notifications','full_screen','battery_exempt','dnd_override'],
        description='Stored as-is in devices.permissions_json. Optional fields do not add columns.')}, ['permissions']),
   resp=ref('AlarmSettings'), rate='60/hour/device',
   desc='permissions is stored as-is in devices.permissions_json (no column change). Required booleans: notifications, full_screen, battery_exempt, dnd_override. Optional: channel_importance (integer 0-5, Android NotificationManager importance of the alarm channel), manufacturer (string, max 64), api_level (integer).')
op('get', '/api/device/settings', 'Device', 'Effective alarm settings for this device', 'device', resp=ref('AlarmSettings'))
op('get', '/api/device/alerts/pending', 'Device', 'Alarm events for this device with status_rank < 5 (not yet acknowledged/opened) — used after reconnect/missed push', 'device',
   params=[P('since', 'query', TS, False)], resp=obj({'alerts': arr(ref('AlarmEvent')), 'server_time': TS}), rate='120/hour/device')
op('post', '/api/device/alerts/{alarm_event_id}/reports', 'Device', 'Report delivered/rang/suppressed/stale/snoozed/timed_out/acknowledged/opened. NEVER changes request status', 'device',
   params=[P('alarm_event_id')], req=ref('AlarmReport'), resp=obj({'alarm_event_id': ULID, 'status': ref('AlarmStatus'), 'status_rank': I(), 'applied': B}), rate='600/hour/device',
   desc='Always appended to alarm_event_reports (dedup on client_report_id). alarm_events.status only moves to a strictly higher rank. Acknowledging/opening does not accept or confirm anything (§12.1, test 36).')
op('get', '/api/device/requests/{request_id}', 'Device', 'Minimal request card for the alarm screen + admin deep link (full detail requires Cloudflare Access in browser)', 'device', params=[rid],
   resp=obj({'request_id': ULID, 'request_reference': S(), 'service_type': ref('ServiceType'), 'timing_type': ref('TimingType'), 'urgency': S(), 'customer_first_name': S(), 'status': ref('RequestStatus'), 'received_at': TS, 'admin_url': S()}))

spec = {
 'openapi': '3.1.0',
 'info': {'title': 'Central PA Notary LLC — Scheduling, Dispatch & Client Management API', 'version': '0.1.0-draft',
          'description': 'Cloudflare Workers + D1 + R2. Source of truth: Requirements v1.2. Money = integer cents; timestamps = ISO-8601 UTC; IDs = ULID. No endpoint confirms an appointment except POST /api/admin/requests/{request_id}/actions with action=confirm by an owner/admin.',
          'license': {'name': 'Proprietary — Central PA Notary LLC', 'identifier': 'LicenseRef-Proprietary'}},
 'servers': [{'url': 'https://book.centralpanotary.com', 'description': 'Public booking + portal + device API (same Worker)'},
             {'url': 'https://app.centralpanotary.com', 'description': 'Admin (Cloudflare Access protected)'}],
 'tags': [{'name': t, 'description': d} for t, d in [
   ('Public','No auth. Turnstile on submit; per-IP rate limits; no private data.'),
   ('Portal','Customer portal; expiring magic link exchanged for a request-scoped session.'),
   ('Admin','Cloudflare Access (MFA) + server-side role check on every endpoint.'),
   ('Admin requests','Request queue, review, status actions (only path to Confirmed).'),
   ('Admin quotes','Manual quote editor and versioning (accepted versions immutable).'),
   ('Admin calendar','Calendar, availability modes, blocks, conflicts.'),
   ('Admin customers','Customer records, history, export.'),
   ('Admin financial','Invoices, payments, refunds, receipts, PDFs (append-only, void-not-delete).'),
   ('Admin settings','Versioned pricing, statutory schedule, business settings, agreements, locations, payment methods, alarm, flags.'),
   ('Admin devices','Android device enrollment/revocation and alarm history.'),
   ('Admin QR','Stable QR codes and printable signs.'),
   ('Admin audit','Audit log and admin users/roles.'),
   ('Admin backups','Exports and backups.'),
   ('Device','Android companion app (device credential).')]],
 'paths': paths,
 'components': {
   'schemas': schemas,
   'parameters': {'IdempotencyKey': {'name': 'Idempotency-Key', 'in': 'header', 'required': True, 'schema': S(minLength=16, maxLength=128), 'description': 'Client-generated (ULID/UUID) per logical action; reuse on retry.'}},
   'securitySchemes': {
     'cfAccess': {'type': 'apiKey', 'in': 'header', 'name': 'Cf-Access-Jwt-Assertion', 'description': 'Cloudflare Access JWT (MFA enforced by Access policy). Worker verifies signature/aud against the team JWKS, then requires an active admin_users row and the endpoint role. 401 if missing/invalid, 403 if no active row or insufficient role.'},
     'portalSession': {'type': 'apiKey', 'in': 'cookie', 'name': 'cpn_portal', 'description': 'Opaque session (hashed in portal_tokens, kind=session) scoped to exactly one request_id; any other request/invoice/receipt id returns 404.'},
     'deviceCredential': {'type': 'http', 'scheme': 'bearer', 'description': 'Authorization: Bearer <device credential> (hashed in devices.credential_sha256). Revoked device -> 401.'}},
   'responses': {k: {'description': d, 'content': {'application/json': {'schema': ref('Error')}}} for k, d in [
     ('BadRequest','Malformed request'),('Unauthenticated','Missing/invalid credentials'),('Forbidden','Role not permitted'),('NotFound','Not found (also used for out-of-scope portal ids)'),
     ('Conflict','Illegal transition, immutable record, idempotency key reuse, overlap, stale quote'),('Validation','Validation failed / statutory cap exceeded'),('RateLimited','Too many requests (Retry-After header)')]}
 }}

class D(yaml.SafeDumper): pass
D.ignore_aliases = lambda *a: True
out = yaml.dump(spec, Dumper=D, sort_keys=False, allow_unicode=True, width=200)
open(os.path.join(ROOT, 'openapi.yaml'), 'w').write('# GENERATED by tools/gen_openapi.py — edit the generator, not this file.\n' + out)

# endpoint index into API_CONTRACT.md
md = ['| Group | Method | Path | Auth (roles) | Idem | Rate limit | Summary |', '|---|---|---|---|---|---|---|']
for g, m, p, a, i, r, s in index_rows:
    md.append(f'| {g} | {m} | `{p}` | {a} | {i} | {r} | {s} |')
tbl = '\n'.join(md)
cp = os.path.join(REPO, 'docs', 'backend', 'API_CONTRACT.md')
if os.path.exists(cp):
    c = open(cp).read()
    c = re.sub(r'<!-- ENDPOINTS:BEGIN -->.*<!-- ENDPOINTS:END -->', '<!-- ENDPOINTS:BEGIN -->\n' + tbl.replace('\\', '\\\\') + '\n<!-- ENDPOINTS:END -->', c, flags=re.S)
    open(cp, 'w').write(c)
print(f'{len(index_rows)} operations, {len(schemas)} schemas')

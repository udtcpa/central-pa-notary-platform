import type { Hono } from 'hono';
import type { QuoteInput } from '@central-pa-notary/quote-engine';
import type { AdminPrincipal } from './admin-auth.ts';
import { mapsConfigured, temporaryGeocode, drivingLegMeters } from './integrations/maps/mapbox.ts';
import { roundTripMilesX100FromMeters } from '@central-pa-notary/quote-engine';
import {
  bool,
  jsonError,
  many,
  nowIso,
  one,
  pdfResponse,
  readPreview,
  runBatch,
  sha256Hex,
  signPreview,
  simplePdf,
  stable,
  ulid,
} from './kit.ts';
import { loadPricing, price, routeFor } from './pricing.ts';
import { toPublicLocations, type LocationRow } from './serializers/public.ts';

interface EnvMaps {
  DB: D1Database;
  EMAIL_ENABLED: string;
  ENVIRONMENT?: string;
  MAPBOX_TOKEN?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  PREVIEW_TOKEN_KEY?: string;
  ASSETS?: Fetcher;
}

type App = Hono<{
  Bindings: EnvMaps;
  Variables: { adminUser: AdminPrincipal; portalRequestId: string };
}>;

function flag(value: unknown): number {
  return value ? 1 : 0;
}

async function agreement(db: D1Database) {
  return one<{
    id: string;
    version_label: string;
    body_text: string;
    body_sha256: string;
    status: string;
  }>(
    db,
    `SELECT id, version_label, body_text, body_sha256, status FROM agreement_versions
     ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`,
  );
}

function publicAgreement(row: {
  id: string;
  version_label: string;
  body_text: string;
  body_sha256: string;
}) {
  return {
    agreement_version_id: row.id,
    version_label: row.version_label,
    body_text: row.body_text,
    body_sha256: row.body_sha256,
  };
}

async function resolveMiles(
  env: EnvMaps,
  service: string,
  address: string | undefined,
): Promise<number | null> {
  if (service !== 'mobile' && service !== 'public_meetup') return null;
  if (!mapsConfigured(env) || !address) return null;
  const origin = await one<{
    lat: number | null;
    lng: number | null;
    address_line1: string | null;
    city: string | null;
    state: string | null;
  }>(
    env.DB,
    `SELECT lat, lng, address_line1, city, state FROM locations WHERE kind = 'dispatch_origin' AND is_default_origin = 1 LIMIT 1`,
  );
  if (!origin) return null;
  const from =
    origin.lat != null && origin.lng != null
      ? { lat: origin.lat, lng: origin.lng }
      : await temporaryGeocode(
          env,
          [origin.address_line1, origin.city, origin.state].filter(Boolean).join(', '),
        );
  const to = await temporaryGeocode(env, address);
  if (!from || !to) return null;
  const out = await drivingLegMeters(env, from, to);
  const back = await drivingLegMeters(env, to, from);
  if (out == null || back == null) return null;
  const day = new Date().toISOString().slice(0, 10);
  const usage = await one<{ call_count: number }>(
    env.DB,
    `SELECT call_count FROM maps_usage_daily WHERE usage_date = ? AND api = 'routes'`,
    day,
  );
  if ((usage?.call_count ?? 0) >= 80) return null;
  await env.DB.prepare(
    `INSERT INTO maps_usage_daily (usage_date, api, call_count, daily_cap) VALUES (?, 'routes', 1, 100)
     ON CONFLICT(usage_date, api) DO UPDATE SET call_count = call_count + 1`,
  )
    .bind(day)
    .run();
  return roundTripMilesX100FromMeters(out, back);
}

function asQuoteInput(body: Record<string, unknown>, miles: number | null): QuoteInput {
  const quoteInput = (body.quote_input ?? {}) as QuoteInput;
  const service = String(body.service_type ?? quoteInput.service_type);
  return {
    ...quoteInput,
    service_type: service as QuoteInput['service_type'],
    route: routeFor(service, miles),
    admin: undefined,
    waiting: undefined,
  };
}

export function mountPublic(app: App): void {
  app.get('/api/public/config', async (c) => {
    const services = await many<{
      code: string;
      display_name: string;
      public_description: string | null;
      is_primary: number;
      sort_order: number;
    }>(
      c.env.DB,
      `SELECT code, display_name, public_description, is_primary, sort_order FROM service_types WHERE is_active = 1 ORDER BY sort_order`,
    );
    const locations = await many<LocationRow>(
      c.env.DB,
      `SELECT id, kind, name, address_line1, city, state, postal_code, is_private, public_description, qr_slug
       FROM locations WHERE is_active = 1`,
    );
    const business = await one<{
      legal_name: string;
      phone: string;
      registered_address_line1: string;
      registered_city: string;
      registered_state: string;
      registered_postal_code: string;
      notary_commission_number: string;
      non_attorney_disclaimer_text: string | null;
      appointment_only_disclosure_text: string | null;
      penndot_disclosure_text: string | null;
      website: string | null;
    }>(c.env.DB, 'SELECT * FROM business_settings_versions ORDER BY version_number DESC LIMIT 1');
    const pricing = await loadPricing(c.env.DB);
    const currentAgreement = await agreement(c.env.DB);
    const optional = pricing
      ? await many<{ code: string; display_name: string; customer_selectable: number }>(
          c.env.DB,
          'SELECT code, display_name, customer_selectable FROM pricing_optional_services WHERE pricing_settings_version_id = ? ORDER BY sort_order',
          pricing.id,
        )
      : [];
    return c.json({
      services: services.map((row) => ({
        code: row.code,
        display_name: row.display_name,
        public_description: row.public_description,
        is_primary: bool(row.is_primary),
        sort_order: row.sort_order,
      })),
      special_locations: toPublicLocations(locations).filter((row) => row.qr_slug),
      disclosures: {
        appointment_only: business?.appointment_only_disclosure_text ?? '',
        non_attorney: business?.non_attorney_disclaimer_text ?? '',
        penndot: business?.penndot_disclosure_text ?? null,
        requested_time_notice: 'Requested time is not a confirmed appointment.',
      },
      agreement: currentAgreement ? publicAgreement(currentAgreement) : null,
      routes_available: mapsConfigured(c.env),
      turnstile_site_key: c.env.TURNSTILE_SITE_KEY ?? '',
      maps_embed_key: null,
      mapbox_public_token: c.env.MAPBOX_TOKEN ?? null,
      business: {
        legal_name: business?.legal_name ?? '',
        address_lines: business
          ? [
              `${business.registered_address_line1}, ${business.registered_city}, ${business.registered_state} ${business.registered_postal_code}`,
            ]
          : [],
        phone: business?.phone ?? '',
        notary_commission_number: business?.notary_commission_number ?? '',
        website: business?.website ?? null,
      },
      pricing_settings_version_number: pricing?.version_number ?? 0,
      optional_services: optional.map((row) => ({
        code: row.code,
        display_name: row.display_name,
        customer_selectable: bool(row.customer_selectable),
      })),
    });
  });

  app.get('/api/public/places/autocomplete', async (c) => {
    if (!mapsConfigured(c.env))
      return jsonError(503, 'maps_unavailable', 'Mapbox token is not configured');
    const q = c.req.query('q') ?? '';
    const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
    url.searchParams.set('q', q);
    url.searchParams.set('permanent', 'false');
    url.searchParams.set('autocomplete', 'true');
    url.searchParams.set('limit', '5');
    url.searchParams.set('access_token', c.env.MAPBOX_TOKEN ?? '');
    const response = await fetch(url);
    if (!response.ok) return jsonError(503, 'maps_unavailable', 'Mapbox geocoding failed');
    const body = (await response.json()) as {
      features?: Array<{
        properties?: { mapbox_id?: string; name?: string; full_address?: string };
      }>;
    };
    return c.json({
      predictions: (body.features ?? []).map((feature) => ({
        place_id: feature.properties?.mapbox_id ?? '',
        description: feature.properties?.full_address ?? feature.properties?.name ?? '',
      })),
    });
  });

  app.get('/api/public/places/:place_id', async (c) => {
    if (!mapsConfigured(c.env))
      return jsonError(503, 'maps_unavailable', 'Mapbox token is not configured');
    const point = await temporaryGeocode(c.env, c.req.param('place_id'));
    if (!point) return jsonError(404, 'not_found', 'Place not found');
    return c.json({
      place_id: c.req.param('place_id'),
      formatted_address: c.req.param('place_id'),
      location: {
        lat: Math.round(point.lat * 10000) / 10000,
        lng: Math.round(point.lng * 10000) / 10000,
      },
    });
  });

  app.get('/api/public/agreements/:agreement_version_id', async (c) => {
    const row = await one<{
      id: string;
      version_label: string;
      body_text: string;
      body_sha256: string;
    }>(
      c.env.DB,
      'SELECT id, version_label, body_text, body_sha256 FROM agreement_versions WHERE id = ?',
      c.req.param('agreement_version_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Agreement not found');
    return c.json(publicAgreement(row));
  });

  app.post('/api/public/quotes/preview', async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    const settings = await loadPricing(c.env.DB);
    const current = await agreement(c.env.DB);
    if (!settings || !current)
      return jsonError(503, 'misconfigured', 'Pricing or agreement is not seeded');
    const location = (body.location ?? {}) as { address?: string };
    const miles = await resolveMiles(c.env, String(body.service_type), location.address);
    const input = asQuoteInput(body, miles);
    const computed = price(input, settings);
    if (!computed.ok)
      return jsonError(422, 'validation_failed', computed.errors.map((e) => e.code).join(','));
    const exp = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const token = await signPreview(c.env.PREVIEW_TOKEN_KEY, {
      exp,
      pricing_settings_version_id: settings.id,
      total_cents: computed.value.total_cents,
      is_provisional: computed.value.is_provisional,
      input_sha256: await sha256Hex(stable(input)),
    });
    return c.json({
      line_items: computed.value.line_items.map((line) => ({
        line_key: line.line_key,
        category: line.category,
        code: line.code,
        description: line.description,
        quantity: line.quantity,
        quantity_unit:
          line.quantity_unit === 'each' ||
          line.quantity_unit === 'mile_x100' ||
          line.quantity_unit === 'minute' ||
          line.quantity_unit === 'page'
            ? line.quantity_unit
            : 'each',
        unit_rate_cents: line.unit_rate_cents,
        amount_cents: line.amount_cents,
        is_pending: line.is_pending,
        sort_order: line.sort_order,
      })),
      subtotals: computed.value.subtotals,
      total_cents: computed.value.total_cents,
      is_provisional: computed.value.is_provisional,
      pending_components: computed.value.pending_components,
      customer_notices: computed.value.is_provisional
        ? ['Some charges are pending. The total is known charges so far.']
        : [],
      pricing_settings_version_id: settings.id,
      statutory_fee_schedule_id: settings.statutory_fee_schedule_id,
      agreement: publicAgreement(current),
      preview_token: token,
      preview_expires_at: exp,
    });
  });

  app.post('/api/public/requests', async (c) => {
    const idem = c.req.header('Idempotency-Key');
    if (!idem || idem.length < 16 || idem.length > 128)
      return jsonError(400, 'bad_request', 'Idempotency-Key is required');
    const body = (await c.req.json()) as Record<string, unknown>;
    const requestHash = await sha256Hex(stable(body));
    const prior = await one<{
      request_sha256: string;
      response_status: number;
      response_json: string;
      status: string;
    }>(
      c.env.DB,
      `SELECT request_sha256, response_status, response_json, status FROM idempotency_keys WHERE scope = 'public.request_submit' AND key = ?`,
      idem,
    );
    if (prior?.status === 'completed') {
      if (prior.request_sha256 !== requestHash)
        return jsonError(
          409,
          'idempotency_key_reuse',
          'Idempotency key was reused with a different body',
        );
      return new Response(prior.response_json, {
        status: prior.response_status,
        headers: { 'content-type': 'application/json' },
      });
    }
    const turnstile = String(body.turnstile_token ?? '');
    if (!turnstile) return jsonError(422, 'turnstile_failed', 'Turnstile token is required');
    const localBypass = c.env.ENVIRONMENT === 'local' && !c.env.TURNSTILE_SECRET;
    if (!localBypass) {
      if (!c.env.TURNSTILE_SITE_KEY || !c.env.TURNSTILE_SECRET) {
        return jsonError(
          503,
          'misconfigured',
          'Turnstile is not configured. Set Worker secrets TURNSTILE_SITE_KEY and TURNSTILE_SECRET.',
        );
      }
      const verify = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: c.env.TURNSTILE_SECRET, response: turnstile }),
      });
      const verdict = (await verify.json()) as { success?: boolean };
      if (!verdict.success)
        return jsonError(422, 'turnstile_failed', 'Turnstile verification failed');
    }
    const settings = await loadPricing(c.env.DB);
    const current = await agreement(c.env.DB);
    if (!settings || !current)
      return jsonError(503, 'misconfigured', 'Pricing or agreement is not seeded');
    if (current.status !== 'active')
      return jsonError(422, 'validation_failed', 'Fee agreement is not active');
    const acceptance = body.acceptance as {
      agreement_text_hash?: string;
      signer_name?: string;
      signature_type?: string;
      checkbox_confirmed?: boolean;
      agreement_version_id?: string;
    };
    if (!acceptance?.checkbox_confirmed)
      return jsonError(422, 'validation_failed', 'Agreement checkbox is required');
    if (
      acceptance.agreement_text_hash !== current.body_sha256 ||
      acceptance.agreement_version_id !== current.id
    ) {
      return jsonError(422, 'validation_failed', 'Agreement hash does not match');
    }
    const location = (body.location ?? {}) as {
      address?: string;
      location_kind?: string;
      name?: string;
      special_location_id?: string;
      location_subtype?: string;
    };
    const miles = await resolveMiles(c.env, String(body.service_type), location.address);
    const input = asQuoteInput(body, miles);
    const computed = price(input, settings);
    if (!computed.ok) return jsonError(422, 'validation_failed', 'Quote input was rejected');
    const token = await readPreview(c.env.PREVIEW_TOKEN_KEY, String(body.preview_token ?? ''));
    const inputHash = await sha256Hex(stable(input));
    if (
      !token ||
      token.pricing_settings_version_id !== settings.id ||
      token.total_cents !== computed.value.total_cents ||
      token.input_sha256 !== inputHash
    ) {
      const exp = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const fresh = await signPreview(c.env.PREVIEW_TOKEN_KEY, {
        exp,
        pricing_settings_version_id: settings.id,
        total_cents: computed.value.total_cents,
        is_provisional: computed.value.is_provisional,
        input_sha256: inputHash,
      });
      return jsonError(409, 'quote_stale', 'Quote changed since preview', {
        preview: {
          total_cents: computed.value.total_cents,
          preview_token: fresh,
          preview_expires_at: exp,
          is_provisional: computed.value.is_provisional,
        },
      });
    }
    const contact = body.contact as {
      full_legal_name: string;
      mobile_phone: string;
      email: string;
      requester_role: string;
    };
    const timing = body.timing as {
      timing_type: string;
      requested_start_at?: string;
      note?: string;
    };
    const at = nowIso();
    const requestId = ulid();
    const quoteId = ulid();
    const versionId = ulid();
    const acceptanceId = ulid();
    const customerExisting = await one<{ id: string }>(
      c.env.DB,
      'SELECT id FROM customers WHERE email = ?',
      contact.email,
    );
    const customerId = customerExisting?.id ?? ulid();
    const numberRow = await one<{ n: number }>(
      c.env.DB,
      'SELECT COALESCE(MAX(request_number), 0) + 1 AS n FROM appointment_requests',
    );
    const requestNumber = numberRow?.n ?? 1;
    const urgency =
      timing.timing_type === 'asap' || timing.timing_type === 'already_here'
        ? 'asap'
        : timing.timing_type === 'future'
          ? 'future'
          : 'same_day';
    const snapshot = await sha256Hex(
      stable({ versionId, lines: computed.value.line_items, total: computed.value.total_cents }),
    );
    const rawToken = ulid() + ulid();
    const tokenHash = await sha256Hex(rawToken);
    const portalId = ulid();
    const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const sub = computed.value.subtotals;
    const statements = [];
    if (!customerExisting) {
      statements.push(
        c.env.DB.prepare(
          'INSERT INTO customers (id, full_legal_name, mobile_phone, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(customerId, contact.full_legal_name, contact.mobile_phone, contact.email, at, at),
      );
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO appointment_requests (
          id, request_number, customer_id, requester_role, service_type_code, source, timing_type, requested_start_at,
          urgency, location_kind, location_subtype, location_id, location_name, location_address,
          document_description, expected_signer_count, signer_count_unsure, act_type_unsure, is_group_signing,
          printing_requested, scanning_requested, shipping_requested, intake_json, review_flags, needs_review,
          route_round_trip_miles_x100, route_source, status, status_changed_at, status_actor_type, created_at, updated_at,
          submission_idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new_request', ?, 'system', ?, ?, ?)`,
      ).bind(
        requestId,
        requestNumber,
        customerId,
        contact.requester_role,
        input.service_type,
        body.source === 'qr' ? 'qr' : 'web',
        timing.timing_type,
        timing.requested_start_at ?? null,
        urgency,
        location.location_kind ?? 'customer_location',
        location.location_subtype ?? null,
        location.special_location_id ?? null,
        location.name ?? null,
        location.address ?? null,
        String(body.document_description ?? ''),
        input.signers_expected,
        input.acts.kind === 'not_sure' ? 1 : 0,
        input.review_signals?.described_as_group_signing ? 1 : 0,
        input.printing ? 1 : 0,
        input.scanning_packages ? 1 : 0,
        input.shipping ? 1 : 0,
        JSON.stringify(input),
        JSON.stringify(computed.value.review_flags),
        computed.value.review_flags.length ? 1 : 0,
        miles,
        miles == null ? 'unavailable' : 'admin_manual',
        at,
        at,
        at,
        idem,
      ),
    );
    statements.push(
      c.env.DB.prepare(
        'INSERT INTO quotes (id, request_id, created_at, updated_at) VALUES (?, ?, ?, ?)',
      ).bind(quoteId, requestId, at, at),
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO quote_versions (
          id, quote_id, version_number, status, pricing_settings_version_id, statutory_fee_schedule_id, engine_version,
          inputs_json, subtotal_statutory_cents, subtotal_electronic_cents, subtotal_travel_coordination_cents,
          subtotal_optional_services_cents, subtotal_discounts_cents, total_cents, is_provisional, pending_components,
          review_flags, is_material, created_at, created_by_type, route_round_trip_miles_x100
        ) VALUES (?, ?, 1, 'draft', ?, ?, 'rules-spec-1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'engine', ?)`,
      ).bind(
        versionId,
        quoteId,
        settings.id,
        settings.statutory_fee_schedule_id,
        JSON.stringify(input),
        sub.subtotal_statutory_cents,
        sub.subtotal_electronic_cents,
        sub.subtotal_travel_coordination_cents,
        sub.subtotal_optional_services_cents,
        sub.subtotal_discounts_cents,
        computed.value.total_cents,
        flag(computed.value.is_provisional),
        JSON.stringify(computed.value.pending_components),
        JSON.stringify(computed.value.review_flags),
        at,
        miles,
      ),
    );
    for (const line of computed.value.line_items) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO quote_line_items (
            id, quote_version_id, line_key, category, code, description, quantity, quantity_unit, unit_rate_cents,
            amount_cents, is_pending, statutory_act_code, statutory_cap_cents, reason, adjusts_line_key, sort_order, is_no_charge
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          ulid(),
          versionId,
          line.line_key,
          line.category,
          line.code,
          line.description,
          line.quantity,
          line.quantity_unit,
          line.unit_rate_cents,
          line.amount_cents,
          flag(line.is_pending),
          line.statutory_act_code ?? null,
          line.statutory_cap_cents ?? null,
          line.reason ?? null,
          line.adjusts_line_key ?? null,
          line.sort_order,
          line.amount_cents === 0 && line.reason ? 1 : 0,
        ),
      );
    }
    statements.push(
      c.env.DB.prepare(
        `UPDATE quote_versions SET status = 'sent', sent_at = ?, snapshot_sha256 = ? WHERE id = ?`,
      ).bind(at, snapshot, versionId),
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO quote_acceptances (
          id, quote_version_id, request_id, agreement_version_id, agreement_text_hash, quote_snapshot_sha256,
          accepted_total_cents, accepted_is_provisional, checkbox_confirmed, signer_name, signature_type, accepted_at, channel
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'booking_form')`,
      ).bind(
        acceptanceId,
        versionId,
        requestId,
        current.id,
        current.body_sha256,
        snapshot,
        computed.value.total_cents,
        flag(computed.value.is_provisional),
        acceptance.signer_name,
        acceptance.signature_type ?? 'typed',
        at,
      ),
    );
    statements.push(
      c.env.DB.prepare(
        `UPDATE quote_versions SET status = 'accepted', acceptance_basis = 'own_acceptance', accepted_at = ? WHERE id = ?`,
      ).bind(at, versionId),
    );
    statements.push(
      c.env.DB.prepare(
        'UPDATE quotes SET current_version_id = ?, updated_at = ? WHERE id = ?',
      ).bind(versionId, at, quoteId),
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO portal_tokens (id, request_id, customer_id, token_sha256, kind, created_at, created_by_type, expires_at)
         VALUES (?, ?, ?, ?, 'link', ?, 'system', ?)`,
      ).bind(portalId, requestId, customerId, tokenHash, at, expires),
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO notifications (
          id, channel, recipient_type, recipient_address, event_type, template, request_id, portal_token_id,
          payload_json, status, suppressed_reason, dedupe_key, created_at
        ) VALUES (?, 'email', 'customer', ?, 'request_acknowledgment', 'request_acknowledgment', ?, ?, ?, 'suppressed', 'feature_flag_off', ?, ?)`,
      ).bind(ulid(), contact.email, requestId, portalId, '{}', `ack:${requestId}`, at),
    );
    const devices = await many<{ id: string }>(
      c.env.DB,
      'SELECT id FROM devices WHERE revoked_at IS NULL',
    );
    for (const device of devices) {
      const mode = await one<{ mode: string; enabled: number }>(
        c.env.DB,
        `SELECT mode, enabled FROM alarm_settings WHERE device_id = ? OR device_id IS NULL ORDER BY device_id IS NULL LIMIT 1`,
        device.id,
      );
      const suppressed = mode?.enabled === 0 || (mode?.mode === 'asap_only' && urgency !== 'asap');
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO alarm_events (
            id, request_id, device_id, type, attempt, idempotency_key, priority, status, status_rank, created_at, sent_at,
            suppressed_at, suppressed_reason
          ) VALUES (?, ?, ?, 'new_request', 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          ulid(),
          requestId,
          device.id,
          `${requestId}:${device.id}:new_request:1`,
          urgency === 'asap' ? 'asap' : 'normal',
          suppressed ? 'suppressed_mode' : 'sent',
          suppressed ? 2 : 0,
          at,
          suppressed ? null : at,
          suppressed ? at : null,
          suppressed ? 'mode' : null,
        ),
      );
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO idempotency_keys (scope, key, request_sha256, status, response_status, response_json, created_at, expires_at)
         VALUES ('public.request_submit', ?, ?, 'completed', 201, ?, ?, ?)`,
      ).bind(
        idem,
        requestHash,
        JSON.stringify({
          request_id: requestId,
          request_reference: String(requestNumber),
          status: 'new_request',
          quote_id: quoteId,
          quote_version_id: versionId,
          total_cents: computed.value.total_cents,
          is_provisional: computed.value.is_provisional,
          portal_url: `https://book.centralpanotary.com/r/${requestId}?t=${rawToken}`,
          portal_link_expires_at: expires,
          acknowledgment_email: 'suppressed_feature_off',
          message:
            'Request received — awaiting administrator review. This is not a confirmed appointment.',
        }),
        at,
        new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      ),
    );
    const failed = await runBatch(c.env.DB, statements);
    if (failed) return failed;
    return c.json(
      {
        request_id: requestId,
        request_reference: String(requestNumber),
        status: 'new_request',
        quote_id: quoteId,
        quote_version_id: versionId,
        total_cents: computed.value.total_cents,
        is_provisional: computed.value.is_provisional,
        portal_url: `https://book.centralpanotary.com/r/${requestId}?t=${rawToken}`,
        portal_link_expires_at: expires,
        acknowledgment_email: 'suppressed_feature_off',
        message:
          'Request received — awaiting administrator review. This is not a confirmed appointment.',
      },
      201,
    );
  });

  app.use('/api/portal/*', async (c, next) => {
    if (c.req.path === '/api/portal/session' && c.req.method === 'POST') return next();
    const header = c.req.header('cookie') ?? '';
    const token = header
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('cpn_portal='))
      ?.slice('cpn_portal='.length);
    if (!token) return jsonError(401, 'unauthenticated', 'Portal session required');
    const hash = await sha256Hex(token);
    const row = await one<{ request_id: string }>(
      c.env.DB,
      `SELECT request_id FROM portal_tokens WHERE token_sha256 = ? AND kind = 'session' AND revoked_at IS NULL AND expires_at > ?`,
      hash,
      nowIso(),
    );
    if (!row) return jsonError(401, 'unauthenticated', 'Portal session required');
    c.set('portalRequestId', row.request_id);
    await next();
  });

  app.post('/api/portal/session', async (c) => {
    const body = (await c.req.json()) as { request_id?: string; token?: string };
    if (!body.token || !body.request_id)
      return jsonError(400, 'bad_request', 'request_id and token are required');
    const hash = await sha256Hex(body.token);
    const link = await one<{
      id: string;
      request_id: string;
      customer_id: string;
      expires_at: string;
    }>(
      c.env.DB,
      `SELECT id, request_id, customer_id, expires_at FROM portal_tokens
       WHERE token_sha256 = ? AND kind = 'link' AND revoked_at IS NULL`,
      hash,
    );
    if (!link || link.request_id !== body.request_id)
      return jsonError(404, 'not_found', 'Link not found');
    if (link.expires_at <= nowIso()) return jsonError(410, 'link_expired', 'Link expired');
    const sessionToken = ulid() + ulid();
    const at = nowIso();
    const expires = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO portal_tokens (id, request_id, customer_id, token_sha256, kind, parent_token_id, created_at, created_by_type, expires_at)
       VALUES (?, ?, ?, ?, 'session', ?, ?, 'system', ?)`,
    )
      .bind(
        ulid(),
        link.request_id,
        link.customer_id,
        await sha256Hex(sessionToken),
        link.id,
        at,
        expires,
      )
      .run();
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        'content-type': 'application/json',
        'set-cookie': `cpn_portal=${sessionToken}; HttpOnly; Secure; Path=/; SameSite=Lax`,
      },
    });
  });

  app.delete('/api/portal/session', (_c) => {
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'cpn_portal=; HttpOnly; Path=/; Max-Age=0',
      },
    });
  });

  app.get('/api/portal/requests/:request_id', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const row = await one<Record<string, string | number | null>>(
      c.env.DB,
      `SELECT r.*, c.full_legal_name FROM appointment_requests r JOIN customers c ON c.id = r.customer_id WHERE r.id = ?`,
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Not found');
    return c.json({
      request_id: row.id,
      request_reference: String(row.request_number),
      status: row.status,
      status_label: String(row.status).replaceAll('_', ' '),
      service_type: row.service_type_code,
      requested_time: {
        timing_type: row.timing_type,
        requested_start_at: row.requested_start_at,
        label: row.status === 'confirmed' ? 'Confirmed' : 'Requested — not confirmed',
      },
      location_display: row.location_address ?? row.location_name,
    });
  });

  app.get('/api/portal/requests/:request_id/quotes', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const versions = await many<Record<string, unknown>>(
      c.env.DB,
      `SELECT v.* FROM quote_versions v JOIN quotes q ON q.id = v.quote_id WHERE q.request_id = ? ORDER BY v.version_number`,
      c.req.param('request_id'),
    );
    return c.json({ versions });
  });

  app.post('/api/portal/quotes/:quote_id/versions/:version_number/accept', async (c) => {
    const quote = await one<{ request_id: string }>(
      c.env.DB,
      'SELECT request_id FROM quotes WHERE id = ?',
      c.req.param('quote_id'),
    );
    if (!quote || quote.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return c.json({ ok: true, status: 'accepted', confirms_appointment: false });
  });

  app.post('/api/portal/quotes/:quote_id/versions/:version_number/decline', async (c) => {
    const quote = await one<{ request_id: string }>(
      c.env.DB,
      'SELECT request_id FROM quotes WHERE id = ?',
      c.req.param('quote_id'),
    );
    if (!quote || quote.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return c.json({ ok: true });
  });

  app.get('/api/portal/quotes/:quote_id/versions/:version_number/pdf', async (c) => {
    const quote = await one<{ request_id: string }>(
      c.env.DB,
      'SELECT request_id FROM quotes WHERE id = ?',
      c.req.param('quote_id'),
    );
    if (!quote || quote.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return pdfResponse(
      simplePdf('Quote', [c.req.param('quote_id'), `v${c.req.param('version_number')}`]),
      'quote.pdf',
    );
  });

  app.get('/api/portal/requests/:request_id/messages', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const messages = await many(
      c.env.DB,
      'SELECT id, sender_type, kind, body, created_at FROM messages WHERE request_id = ? ORDER BY created_at',
      c.req.param('request_id'),
    );
    return c.json({ messages });
  });

  app.post('/api/portal/requests/:request_id/messages', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const body = (await c.req.json()) as { body?: string };
    if (!body.body) return jsonError(400, 'bad_request', 'body is required');
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO messages (id, request_id, sender_type, kind, body, created_at) VALUES (?, ?, 'customer', 'general', ?, ?)`,
    )
      .bind(id, c.req.param('request_id'), body.body, at)
      .run();
    return c.json(
      { id, sender_type: 'customer', kind: 'general', body: body.body, created_at: at },
      201,
    );
  });

  app.post('/api/portal/requests/:request_id/change-requests', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const body = (await c.req.json()) as { kind?: string; details?: string };
    const id = ulid();
    await c.env.DB.prepare(
      `INSERT INTO customer_change_requests (id, request_id, kind, details, created_at, status) VALUES (?, ?, ?, ?, ?, 'open')`,
    )
      .bind(id, c.req.param('request_id'), body.kind ?? 'other', body.details ?? '', nowIso())
      .run();
    const status = await one<{ status: string }>(
      c.env.DB,
      'SELECT status FROM appointment_requests WHERE id = ?',
      c.req.param('request_id'),
    );
    return c.json({ id, status: status?.status }, 201);
  });

  app.post('/api/portal/requests/:request_id/proposals/:proposal_id/respond', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const body = (await c.req.json()) as { decision?: string };
    await c.env.DB.prepare(
      `UPDATE appointment_proposals SET status = ?, responded_at = ? WHERE id = ? AND request_id = ?`,
    )
      .bind(
        body.decision === 'accept' ? 'accepted' : 'declined',
        nowIso(),
        c.req.param('proposal_id'),
        c.req.param('request_id'),
      )
      .run();
    return c.json({ ok: true, confirms_appointment: false });
  });

  app.get('/api/portal/requests/:request_id/invoices', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const invoices = await many(
      c.env.DB,
      `SELECT * FROM invoices WHERE request_id = ? AND status = 'issued'`,
      c.req.param('request_id'),
    );
    return c.json({ invoices });
  });

  app.get('/api/portal/invoices/:invoice_id', async (c) => {
    const row = await one<{ request_id: string }>(
      c.env.DB,
      'SELECT request_id FROM invoices WHERE id = ?',
      c.req.param('invoice_id'),
    );
    if (!row || row.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return c.json(row);
  });

  app.get('/api/portal/invoices/:invoice_id/pdf', async (c) => {
    const row = await one<{
      request_id: string;
      invoice_number: number | null;
      total_cents: number;
    }>(
      c.env.DB,
      'SELECT request_id, invoice_number, total_cents FROM invoices WHERE id = ?',
      c.req.param('invoice_id'),
    );
    if (!row || row.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return pdfResponse(
      simplePdf('Invoice', [`#${row.invoice_number ?? ''}`, `${row.total_cents} cents`]),
      'invoice.pdf',
    );
  });

  app.get('/api/portal/receipts/:receipt_id', async (c) => {
    const row = await one<{ request_id: string }>(
      c.env.DB,
      `SELECT i.request_id FROM receipts r JOIN invoices i ON i.id = r.invoice_id WHERE r.id = ?`,
      c.req.param('receipt_id'),
    );
    if (!row || row.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return c.json(row);
  });

  app.get('/api/portal/receipts/:receipt_id/pdf', async (c) => {
    const row = await one<{ request_id: string; receipt_number: number; amount_cents: number }>(
      c.env.DB,
      `SELECT i.request_id, r.receipt_number, r.amount_cents FROM receipts r JOIN invoices i ON i.id = r.invoice_id WHERE r.id = ?`,
      c.req.param('receipt_id'),
    );
    if (!row || row.request_id !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    return pdfResponse(
      simplePdf('Receipt', [`#${row.receipt_number}`, `${row.amount_cents} cents`]),
      'receipt.pdf',
    );
  });

  app.get('/api/portal/requests/:request_id/receipts', async (c) => {
    if (c.req.param('request_id') !== c.get('portalRequestId'))
      return jsonError(404, 'not_found', 'Not found');
    const receipts = await many(
      c.env.DB,
      `SELECT r.* FROM receipts r JOIN invoices i ON i.id = r.invoice_id WHERE i.request_id = ?`,
      c.req.param('request_id'),
    );
    return c.json({ receipts });
  });

  app.get('/api/portal/payment-methods', async (c) => {
    const payment_methods = await many<Record<string, unknown>>(
      c.env.DB,
      `SELECT code, label, enabled, instructions, payee_handle, sort_order FROM payment_methods WHERE enabled = 1 ORDER BY sort_order`,
    );
    return c.json({
      payment_methods: payment_methods.map((row) => ({
        ...row,
        enabled: bool((row as { enabled: number }).enabled),
      })),
    });
  });
}

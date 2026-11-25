import { isNonEmpty } from './guards.ts';
import { roundTripMilesX100FromMeters } from './money.ts';
import { computeQuote } from './quote.ts';
import type {
  LineDiff,
  PricingSettingsVersion,
  QuoteInput,
  QuoteLineItem,
  QuoteResult,
  Result,
  RevisionClass,
  RevisionContext,
  RevisionPayload,
  VersionSnapshot,
} from './types.ts';

function snapshotOf(line: QuoteLineItem): NonNullable<LineDiff['before']> {
  return {
    quantity: line.quantity,
    unit_rate_cents: line.unit_rate_cents,
    amount_cents: line.amount_cents,
    is_pending: line.is_pending,
  };
}

function sameMoney(before: QuoteLineItem, after: QuoteLineItem): boolean {
  return (
    before.quantity === after.quantity &&
    before.unit_rate_cents === after.unit_rate_cents &&
    before.amount_cents === after.amount_cents &&
    before.is_pending === after.is_pending
  );
}

export function diffLines(before: QuoteLineItem[], after: QuoteLineItem[]): LineDiff[] {
  const afterByKey = new Map(after.map((line) => [line.line_key, line]));
  const diffs: LineDiff[] = [];
  const seen = new Set<string>();
  for (const line of [...before].sort((a, b) => a.sort_order - b.sort_order)) {
    seen.add(line.line_key);
    const next = afterByKey.get(line.line_key);
    if (!next) {
      diffs.push({ line_key: line.line_key, change: 'removed', before: snapshotOf(line) });
      continue;
    }
    if (!sameMoney(line, next)) {
      diffs.push({
        line_key: line.line_key,
        change: 'changed',
        before: snapshotOf(line),
        after: snapshotOf(next),
      });
    }
  }
  for (const line of [...after].sort((a, b) => a.sort_order - b.sort_order)) {
    if (seen.has(line.line_key)) continue;
    diffs.push({ line_key: line.line_key, change: 'added', after: snapshotOf(line) });
  }
  return diffs;
}

function canon(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canon(item));
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      if (source[key] === undefined) continue;
      out[key] = canon(source[key]);
    }
    return out;
  }
  return value;
}

function routeMiles(input: QuoteInput): number | null {
  const route = input.route;
  if (!route || route.status === 'unavailable') return null;
  if (route.status === 'admin_corrected') return route.round_trip_miles_x100;
  return roundTripMilesX100FromMeters(route.outbound_meters, route.return_meters);
}

function scopeKey(input: QuoteInput): string {
  return JSON.stringify(
    canon({
      service_type: input.service_type,
      acts: input.acts,
      documents_count: input.documents_count,
      signers_expected: input.signers_expected,
      attendees_expected: input.attendees_expected ?? null,
      printing: input.printing ?? null,
      scanning_packages: input.scanning_packages ?? 0,
      shipping: input.shipping
        ? {
            destination: input.shipping.destination,
            carrier: input.shipping.carrier ?? null,
            service_level: input.shipping.service_level ?? null,
          }
        : null,
      waiting: input.waiting
        ? { minutes: input.waiting.minutes, approved: input.waiting.admin_approved_charge }
        : null,
      ron_platform_status: input.ron?.platform_charge.status ?? null,
      route_miles_x100: routeMiles(input),
    }),
  );
}

function notHigher(next: number | null, prev: number | null): boolean {
  if (next === null || prev === null) return next === prev;
  return next <= prev;
}

function isLower(next: number | null, prev: number | null): boolean {
  if (next === null || prev === null) return false;
  return next < prev;
}

function priceDecreaseOnly(before: QuoteLineItem[], after: QuoteLineItem[]): boolean {
  const beforeByKey = new Map(before.map((line) => [line.line_key, line]));
  const afterByKey = new Map(after.map((line) => [line.line_key, line]));
  for (const change of diffLines(before, after)) {
    if (change.change === 'added') {
      const line = afterByKey.get(change.line_key);
      if (!line || line.category !== 'E' || line.amount_cents === null || line.amount_cents >= 0)
        return false;
      continue;
    }
    if (change.change === 'removed') {
      const line = beforeByKey.get(change.line_key);
      if (!line || line.category !== 'E') return false;
      continue;
    }
    const previous = beforeByKey.get(change.line_key);
    const next = afterByKey.get(change.line_key);
    if (!previous || !next || !change.before || !change.after) return false;
    if (change.before.is_pending !== change.after.is_pending) return false;
    if (change.before.quantity !== change.after.quantity) return false;
    if (previous.category === 'E' || next.category === 'E') {
      if (previous.category !== 'E' || next.category !== 'E') return false;
      if (!isLower(change.after.amount_cents, change.before.amount_cents)) return false;
      continue;
    }
    if (!notHigher(change.after.unit_rate_cents, change.before.unit_rate_cents)) return false;
    if (!notHigher(change.after.amount_cents, change.before.amount_cents)) return false;
    const rateDown = isLower(change.after.unit_rate_cents, change.before.unit_rate_cents);
    const amountDown = isLower(change.after.amount_cents, change.before.amount_cents);
    if (!rateDown && !amountDown) return false;
  }
  return true;
}

export function classifyRevision(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  next: QuoteResult,
  nextInput: QuoteInput,
  nextCtx: RevisionContext,
): RevisionClass {
  if (prev.input.service_type !== nextInput.service_type) return 'material';
  if (prevCtx.location_ref !== nextCtx.location_ref) return 'material';
  if (prevCtx.appointment_at !== nextCtx.appointment_at) return 'material';
  if (next.total_cents >= prev.result.total_cents) return 'material';
  if (scopeKey(prev.input) !== scopeKey(nextInput)) return 'material';
  if (!priceDecreaseOnly(prev.result.line_items, next.line_items)) return 'material';
  return 'decrease_only';
}

export function reviseQuote(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  newInput: QuoteInput,
  newCtx: RevisionContext,
  settings: PricingSettingsVersion,
  reason: string,
): Result<RevisionPayload> {
  if (!isNonEmpty(reason)) {
    return {
      ok: false,
      errors: [{ code: 'REASON_REQUIRED', detail: 'A revised quote needs a non-empty reason.' }],
    };
  }
  if (prev.status !== 'accepted') {
    return {
      ok: false,
      errors: [
        {
          code: 'INVALID_SETTINGS',
          detail: 'A revision is classified against the effective accepted version.',
        },
      ],
    };
  }
  const computed = computeQuote(newInput, settings);
  if (!computed.ok) return computed;
  const revisionClass = classifyRevision(prev, prevCtx, computed.value, newInput, newCtx);
  const material = revisionClass === 'material';
  if (!material && !isNonEmpty(prev.acceptance_id)) {
    return {
      ok: false,
      errors: [
        {
          code: 'INVALID_SETTINGS',
          detail:
            'A decrease-only revision needs acceptance_id on the accepted version: the quote_acceptances row that version rests on.',
        },
      ],
    };
  }
  const payload: RevisionPayload = {
    quote_id: prev.quote_id,
    version_number: prev.version_number + 1,
    supersedes_version_id: prev.id,
    pricing_settings_version_id: settings.id,
    result: computed.value,
    revision_reason: reason,
    previous_total_cents: prev.result.total_cents,
    revised_total_cents: computed.value.total_cents,
    diff: diffLines(prev.result.line_items, computed.value.line_items),
    revision_class: revisionClass,
    is_material: material,
    requires_reacceptance: material,
    customer_notification_required: true,
    initial_status: material ? 'sent' : 'accepted',
    acceptance_basis: material ? null : 'decrease_only_prior_acceptance',
    supersede_previous_on: material ? 'this_version_accepted' : 'this_version_issued',
  };
  if (!material && prev.acceptance_id) payload.relies_on_acceptance_id = prev.acceptance_id;
  return { ok: true, value: payload };
}

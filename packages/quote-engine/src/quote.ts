import { applyAdminEdits } from './admin.ts';
import { electronicFeeLines, statutoryLines } from './acts.ts';
import { assignSort, component, summarize } from './build.ts';
import {
  printingLine,
  ronPlatformLine,
  scanningLine,
  shippingLine,
  waitingTimeLine,
} from './optional.ts';
import { detectReviewFlags } from './review.ts';
import { validatePricingSettings } from './settings.ts';
import { meetupTravelLines, mobileTravelLines, udCoordinationLine } from './travel.ts';
import type {
  PendingComponent,
  PricingSettingsVersion,
  QuoteInput,
  QuoteLineItem,
  QuoteResult,
  Result,
  ReviewFlag,
} from './types.ts';
import { validateQuoteInput } from './validate.ts';

function assumptionsFor(
  input: QuoteInput,
  lines: QuoteLineItem[],
  pending: PendingComponent[],
  flags: ReviewFlag[],
): string[] {
  const notes: string[] = [];
  if (pending.length > 0 || flags.length > 0) {
    notes.push('Known charges so far. This is not a final total.');
  }
  if (input.service_type === 'mobile') {
    notes.push(
      'Mobile pricing applies to the whole round trip. The trip is not repriced as a public meetup.',
    );
  }
  if (
    input.service_type === 'public_meetup' &&
    input.route &&
    input.route.status !== 'unavailable'
  ) {
    notes.push(
      'Meetup tiers use round-trip driving distance. Above the last tier, the base and the per-mile rate apply to every round-trip mile.',
    );
  }
  if (input.route?.status === 'ok') {
    notes.push(
      'Round-trip meters were summed and rounded half-up to 0.01 mile. That rounded distance is used for the tier and the mileage charge.',
    );
  }
  if (input.route?.status === 'admin_corrected') {
    notes.push('Round-trip distance was entered by an administrator and was not estimated.');
  }
  if (input.route?.status === 'unavailable') {
    notes.push('No mileage was estimated because the route was unavailable.');
  }
  if (lines.some((line) => line.code === 'efee')) {
    notes.push(
      'The electronic notarial fee is one per qualifying act: per acknowledgment certificate, per oath or verification individual, per signature, per certified copy, and one per protest rather than per page.',
    );
  }
  if (input.service_type === 'ultimate_detailing') {
    notes.push('The Ultimate Detailing coordination fee comes from this pricing-settings version.');
  }
  if (input.documents_count !== null) {
    notes.push('Document count is informational and is not a unit price.');
  }
  return notes;
}

function rememberPending(line: QuoteLineItem, pending: PendingComponent[]): void {
  if (!line.is_pending) return;
  pending.push(
    component(
      'rate_not_configured',
      line.category,
      line.pending_reason ?? 'This rate is not configured on the pricing version.',
      line.line_key,
    ),
  );
}

export function computeQuote(
  input: QuoteInput,
  settings: PricingSettingsVersion,
): Result<QuoteResult> {
  const settingsResult = validatePricingSettings(settings);
  if (!settingsResult.ok) return settingsResult;
  const inputErrors = validateQuoteInput(input);
  if (inputErrors.length > 0) return { ok: false, errors: inputErrors };

  const lines: QuoteLineItem[] = [];
  const pending: PendingComponent[] = [];
  const statutory = statutoryLines(input.acts, settings);
  lines.push(...statutory.lines);
  pending.push(...statutory.pending);
  const electronic = electronicFeeLines(input.acts, settings);
  lines.push(...electronic.lines);
  pending.push(...electronic.pending);

  if (input.service_type === 'mobile' && input.route) {
    const travel = mobileTravelLines(input.route, settings);
    lines.push(...travel.lines);
    pending.push(...travel.pending);
  } else if (input.service_type === 'public_meetup' && input.route) {
    const travel = meetupTravelLines(input.route, settings);
    lines.push(...travel.lines);
    pending.push(...travel.pending);
  } else if (input.service_type === 'ultimate_detailing') {
    const coordination = udCoordinationLine(settings);
    lines.push(coordination);
    rememberPending(coordination, pending);
  }

  if (input.waiting) {
    const waiting = waitingTimeLine(input.waiting, settings);
    if (waiting) {
      lines.push(waiting);
      rememberPending(waiting, pending);
    }
  }
  if (input.printing) {
    const printing = printingLine(input.printing, settings);
    if (printing.line) lines.push(printing.line);
    pending.push(...printing.pending);
  }
  if (input.scanning_packages) {
    const scanning = scanningLine(input.scanning_packages, settings);
    if (scanning) {
      lines.push(scanning);
      rememberPending(scanning, pending);
    }
  }
  if (input.shipping) {
    const shipping = shippingLine(input.shipping);
    lines.push(shipping.line);
    pending.push(...shipping.pending);
  }
  if (input.ron || input.service_type === 'ron') {
    const ron = input.ron ?? { platform_charge: { status: 'unknown' as const } };
    const platform = ronPlatformLine(ron);
    if (platform.line) lines.push(platform.line);
    pending.push(...platform.pending);
  }

  let priced = lines;
  let open = pending;
  if (input.admin) {
    const edited = applyAdminEdits(priced, input.admin, settings);
    if (!edited.ok) return edited;
    priced = edited.value;
    const keys = new Set(priced.map((line) => line.line_key));
    open = open.filter((item) => item.line_key === undefined || keys.has(item.line_key));
  }

  assignSort(priced);
  const pendingIndex = (key: string | undefined): number => {
    if (key === undefined) return priced.length;
    const index = priced.findIndex((line) => line.line_key === key);
    return index < 0 ? priced.length : index;
  };
  open.sort((a, b) => pendingIndex(a.line_key) - pendingIndex(b.line_key));

  const seen = new Set<string>();
  for (const line of priced) {
    if (seen.has(line.line_key)) {
      return {
        ok: false,
        errors: [{ code: 'INVALID_SETTINGS', detail: `Duplicate line_key ${line.line_key}.` }],
      };
    }
    seen.add(line.line_key);
    if (line.is_pending !== (line.amount_cents === null)) {
      return {
        ok: false,
        errors: [
          {
            code: 'INVALID_SETTINGS',
            detail: `Line ${line.line_key} has an inconsistent pending amount.`,
          },
        ],
      };
    }
  }

  const flags = detectReviewFlags(input, settings);
  const summary = summarize(priced);
  const result: QuoteResult = {
    line_items: priced,
    subtotals: summary.subtotals,
    total_cents: summary.total_cents,
    is_provisional: open.length > 0 || flags.length > 0,
    pending_components: open,
    review_flags: flags,
    assumptions: assumptionsFor(input, priced, open, flags),
    pricing_settings_version_id: settings.id,
    statutory_fee_schedule_id: settings.statutory_fee_schedule_id,
  };
  return { ok: true, value: result };
}

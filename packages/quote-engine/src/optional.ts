import { component, knownLine, pendingLine, product } from './build.ts';
import { wholeMinutes } from './guards.ts';
import type {
  PendingComponent,
  PricingSettingsVersion,
  QuoteInput,
  QuoteLineItem,
} from './types.ts';

export function printingLine(
  printing: NonNullable<QuoteInput['printing']>,
  s: PricingSettingsVersion,
): { line: QuoteLineItem | null; pending: PendingComponent[] } {
  if (printing.jobs.length === 0) return { line: null, pending: [] };
  let pageCopies = 0;
  let quantityUnknown = false;
  for (const job of printing.jobs) {
    if (job.pages === null || job.copies === null) {
      quantityUnknown = true;
      continue;
    }
    pageCopies += job.pages * job.copies;
  }
  const rate = s.printing_per_page_per_copy_cents;
  if (quantityUnknown) {
    const message =
      'Printing was requested, but a page count or a copy count is missing, so no quantity was assumed.';
    const line = pendingLine({
      line_key: 'D:printing',
      sort_order: 0,
      category: 'D',
      code: 'printing',
      description: 'Printing (quantity not yet known)',
      quantity: null,
      quantity_unit: 'page_copy',
      unit_rate_cents: rate,
      message,
    });
    return { line, pending: [component('printing_quantity_unknown', 'D', message, line.line_key)] };
  }
  if (rate === null) {
    const message = 'The printing rate is not configured on this pricing version.';
    const line = pendingLine({
      line_key: 'D:printing',
      sort_order: 0,
      category: 'D',
      code: 'printing',
      description: `Printing, ${pageCopies} page-copies (rate not configured)`,
      quantity: pageCopies,
      quantity_unit: 'page_copy',
      unit_rate_cents: null,
      message,
    });
    return { line, pending: [component('rate_not_configured', 'D', message, line.line_key)] };
  }
  return {
    line: knownLine({
      line_key: 'D:printing',
      sort_order: 0,
      category: 'D',
      code: 'printing',
      description: `Printing, ${pageCopies} page-copies`,
      quantity: pageCopies,
      quantity_unit: 'page_copy',
      unit_rate_cents: rate,
      amount_cents: product(pageCopies, rate),
    }),
    pending: [],
  };
}

export function scanningLine(packages: number, s: PricingSettingsVersion): QuoteLineItem | null {
  if (packages === 0) return null;
  const rate = s.scanning_package_cents;
  if (rate === null) {
    return pendingLine({
      line_key: 'D:scanning',
      sort_order: 1,
      category: 'D',
      code: 'scanning',
      description: `Scanning, ${packages} package${packages === 1 ? '' : 's'} (rate not configured)`,
      quantity: packages,
      quantity_unit: 'package',
      unit_rate_cents: null,
      message: 'The scanning package rate is not configured on this pricing version.',
    });
  }
  return knownLine({
    line_key: 'D:scanning',
    sort_order: 1,
    category: 'D',
    code: 'scanning',
    description: `Scanning, ${packages} package${packages === 1 ? '' : 's'}`,
    quantity: packages,
    quantity_unit: 'package',
    unit_rate_cents: rate,
    amount_cents: product(packages, rate),
  });
}

export function shippingLine(sh: NonNullable<QuoteInput['shipping']>): {
  line: QuoteLineItem;
  pending: PendingComponent[];
} {
  const where = sh.destination ? ` to ${sh.destination}` : '';
  const carrier = sh.carrier ? `, ${sh.carrier}` : '';
  const level = sh.service_level ? ` ${sh.service_level}` : '';
  if (sh.actual_rate_cents !== undefined) {
    return {
      line: knownLine({
        line_key: 'D:shipping',
        sort_order: 2,
        category: 'D',
        code: 'shipping',
        description: `Shipping${where}${carrier}${level}`,
        quantity: 1,
        quantity_unit: 'flat',
        unit_rate_cents: sh.actual_rate_cents,
        amount_cents: sh.actual_rate_cents,
      }),
      pending: [],
    };
  }
  const message =
    'Shipping stays pending until an administrator enters the actual carrier rate. No shipping price was estimated.';
  const line = pendingLine({
    line_key: 'D:shipping',
    sort_order: 2,
    category: 'D',
    code: 'shipping',
    description: `Shipping${where}${carrier}${level} (carrier rate pending)`,
    quantity: 1,
    quantity_unit: 'flat',
    unit_rate_cents: null,
    message,
  });
  return { line, pending: [component('shipping_rate_pending', 'D', message, line.line_key)] };
}

export function ronPlatformLine(ron: NonNullable<QuoteInput['ron']>): {
  line: QuoteLineItem | null;
  pending: PendingComponent[];
} {
  if (ron.platform_charge.status === 'none') return { line: null, pending: [] };
  if (ron.platform_charge.status === 'known') {
    return {
      line: knownLine({
        line_key: 'D:ron_platform',
        sort_order: 3,
        category: 'D',
        code: 'ron_platform',
        description: 'Remote online notarization platform charge',
        quantity: 1,
        quantity_unit: 'flat',
        unit_rate_cents: ron.platform_charge.amount_cents,
        amount_cents: ron.platform_charge.amount_cents,
      }),
      pending: [],
    };
  }
  const message =
    'The remote online notarization platform charge is not known yet and was not estimated.';
  const line = pendingLine({
    line_key: 'D:ron_platform',
    sort_order: 3,
    category: 'D',
    code: 'ron_platform',
    description: 'Remote online notarization platform charge (pending)',
    quantity: 1,
    quantity_unit: 'flat',
    unit_rate_cents: null,
    message,
  });
  return { line, pending: [component('ron_platform_charge_unknown', 'D', message, line.line_key)] };
}

export function waitingTimeLine(
  waiting: NonNullable<QuoteInput['waiting']>,
  s: PricingSettingsVersion,
): QuoteLineItem | null {
  if (!waiting.admin_approved_charge) return null;
  const minutes = wholeMinutes(waiting.minutes);
  if (minutes === null) return null;
  const included = s.waiting_included_minutes;
  const rate = s.waiting_per_minute_cents;
  if (included === null || rate === null) {
    return pendingLine({
      line_key: 'C:waiting',
      sort_order: 4,
      category: 'C',
      code: 'waiting',
      description: `Waiting time, ${minutes} min recorded (rate not configured)`,
      quantity: minutes,
      quantity_unit: 'minute',
      unit_rate_cents: null,
      message:
        'Waiting time was approved, but the included minutes or the per-minute rate is not configured.',
      reason: waiting.reason,
    });
  }
  const billable = Math.max(0, minutes - included);
  if (billable === 0) return null;
  return knownLine({
    line_key: 'C:waiting',
    sort_order: 4,
    category: 'C',
    code: 'waiting',
    description: `Waiting time, ${billable} min after ${included} included`,
    quantity: billable,
    quantity_unit: 'minute',
    unit_rate_cents: rate,
    amount_cents: product(billable, rate),
    reason: waiting.reason,
  });
}

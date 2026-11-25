import { knownLine, product } from './build.ts';
import { isNonEmpty, isNonNegInt } from './guards.ts';
import { mileageCents } from './money.ts';
import type {
  AdminEdits,
  Cents,
  EngineError,
  PricingSettingsVersion,
  QuoteLineItem,
  Result,
  StatutoryFeeSchedule,
} from './types.ts';

function detail(
  code:
    | 'ADJUSTMENT_NOT_NEGATIVE'
    | 'ADJUSTMENT_EXCEEDS_LINE'
    | 'UNKNOWN_LINE_KEY'
    | 'REASON_REQUIRED'
    | 'INVALID_QUANTITY',
  message: string,
): EngineError {
  return { code, detail: message };
}

function capError(line: QuoteLineItem, attempted: Cents, cap: Cents): EngineError {
  if (line.category === 'B' || line.statutory_act_code === 'electronic_notarial_additional') {
    return { code: 'ELECTRONIC_FEE_CAP_EXCEEDED', attempted_cents: attempted, cap_cents: cap };
  }
  return {
    code: 'STATUTORY_CAP_EXCEEDED',
    line_key: line.line_key,
    attempted_cents: attempted,
    cap_cents: cap,
  };
}

function lineCap(line: QuoteLineItem, schedule: StatutoryFeeSchedule): Cents | null {
  const code = line.statutory_act_code;
  if (!code) return null;
  const cap = schedule.max_fee_cents[code];
  return isNonNegInt(cap) ? cap : null;
}

export function chargeNet(line: QuoteLineItem, lines: QuoteLineItem[]): number | null {
  if (line.amount_cents === null) return null;
  let net = line.amount_cents;
  for (const other of lines) {
    if (other.category !== 'E' || other.adjusts_line_key !== line.line_key) continue;
    if (other.amount_cents === null) return null;
    net += other.amount_cents;
  }
  return net;
}

export function enforceStatutoryCaps(
  lines: QuoteLineItem[],
  schedule: StatutoryFeeSchedule,
): EngineError[] {
  const errors: EngineError[] = [];
  for (const line of lines) {
    if ((line.category !== 'A' && line.category !== 'B') || line.is_pending) continue;
    const cap = lineCap(line, schedule);
    if (cap === null || !line.statutory_act_code) {
      errors.push({
        code: 'INVALID_SETTINGS',
        detail: `Line ${line.line_key} has no statutory cap to enforce.`,
      });
      continue;
    }
    if (line.unit_rate_cents !== null && line.unit_rate_cents > cap) {
      errors.push(capError(line, line.unit_rate_cents, cap));
      continue;
    }
    if (
      line.amount_cents !== null &&
      line.quantity !== null &&
      line.amount_cents > product(line.quantity, cap)
    ) {
      errors.push(capError(line, line.amount_cents, cap));
      continue;
    }
    const net = chargeNet(line, lines);
    if (net !== null && net < 0) {
      errors.push(
        detail(
          'ADJUSTMENT_EXCEEDS_LINE',
          `Adjustments take ${line.line_key} below $0.00. A line cannot be negative.`,
        ),
      );
    }
  }
  return errors;
}

function reprice(line: QuoteLineItem, rate: Cents): void {
  line.unit_rate_cents = rate;
  if (line.is_pending || line.quantity === null) {
    line.amount_cents = null;
    line.is_pending = true;
    return;
  }
  line.amount_cents =
    line.quantity_unit === 'mile_x100'
      ? mileageCents(line.quantity, rate)
      : product(line.quantity, rate);
  line.is_pending = false;
  if (line.amount_cents !== 0) line.is_no_charge = false;
}

function netsBelowZero(lines: QuoteLineItem[]): EngineError[] {
  const errors: EngineError[] = [];
  for (const line of lines) {
    if (line.category === 'A' || line.category === 'B' || line.category === 'E' || line.is_pending)
      continue;
    const net = chargeNet(line, lines);
    if (net !== null && net < 0) {
      errors.push(
        detail(
          'ADJUSTMENT_EXCEEDS_LINE',
          `Adjustments take ${line.line_key} below $0.00. A line cannot be negative.`,
        ),
      );
    }
  }
  return errors;
}

export function applyAdminEdits(
  lines: QuoteLineItem[],
  edits: AdminEdits,
  s: PricingSettingsVersion,
): Result<QuoteLineItem[]> {
  const errors: EngineError[] = [];
  const removed = new Set((edits.removed_line_keys ?? []).map((item) => item.line_key));
  const present = new Set(lines.map((line) => line.line_key));

  for (const item of edits.removed_line_keys ?? []) {
    if (!isNonEmpty(item.reason)) {
      errors.push(detail('REASON_REQUIRED', `Removing ${item.line_key} needs a reason.`));
    }
    if (!present.has(item.line_key)) {
      errors.push(detail('UNKNOWN_LINE_KEY', `No line ${item.line_key} to remove.`));
    }
  }
  for (const item of edits.rate_overrides ?? []) {
    if (!isNonEmpty(item.reason)) {
      errors.push(detail('REASON_REQUIRED', `Overriding ${item.line_key} needs a reason.`));
    }
    if (!isNonNegInt(item.unit_rate_cents)) {
      errors.push(
        detail(
          'INVALID_QUANTITY',
          `Override rate for ${item.line_key} must be a non-negative integer.`,
        ),
      );
    }
    if (!present.has(item.line_key) || removed.has(item.line_key)) {
      errors.push(detail('UNKNOWN_LINE_KEY', `No line ${item.line_key} to override.`));
    }
  }
  for (const item of edits.adjustments ?? []) {
    if (!isNonEmpty(item.reason)) {
      errors.push(
        detail('REASON_REQUIRED', `An adjustment on ${item.adjusts_line_key} needs a reason.`),
      );
    }
    if (
      !isNonNegInt(-item.amount_cents) ||
      item.amount_cents >= 0 ||
      !Number.isSafeInteger(item.amount_cents)
    ) {
      errors.push(
        detail(
          'ADJUSTMENT_NOT_NEGATIVE',
          `Adjustment on ${item.adjusts_line_key} must be a negative cent amount.`,
        ),
      );
    }
    if (!present.has(item.adjusts_line_key) || removed.has(item.adjusts_line_key)) {
      errors.push(detail('UNKNOWN_LINE_KEY', `No line ${item.adjusts_line_key} to adjust.`));
    } else {
      const target = lines.find((line) => line.line_key === item.adjusts_line_key);
      if (target?.category === 'E') {
        errors.push(
          detail(
            'ADJUSTMENT_EXCEEDS_LINE',
            'An adjustment has to reference the charge it changes, not another adjustment.',
          ),
        );
      }
      if (target?.is_pending) {
        errors.push(
          detail('ADJUSTMENT_EXCEEDS_LINE', `Cannot adjust pending line ${item.adjusts_line_key}.`),
        );
      }
    }
  }
  for (const item of edits.added_services ?? []) {
    if (!isNonEmpty(item.reason))
      errors.push(detail('REASON_REQUIRED', `Added service ${item.code} needs a reason.`));
    if (!isNonEmpty(item.description)) {
      errors.push(detail('REASON_REQUIRED', `Added service ${item.code} needs a description.`));
    }
    if (!isNonNegInt(item.quantity) || !isNonNegInt(item.unit_rate_cents)) {
      errors.push(
        detail(
          'INVALID_QUANTITY',
          `Added service ${item.code} needs a non-negative integer quantity and rate.`,
        ),
      );
    } else if (!Number.isSafeInteger(product(item.quantity, item.unit_rate_cents))) {
      errors.push(detail('INVALID_QUANTITY', `Added service ${item.code} amount is out of range.`));
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const next = lines
    .filter((line) => !removed.has(line.line_key))
    .filter((line) => line.adjusts_line_key === undefined || !removed.has(line.adjusts_line_key))
    .map((line) => ({ ...line }));

  for (const item of edits.rate_overrides ?? []) {
    const line = next.find((candidate) => candidate.line_key === item.line_key);
    if (!line) continue;
    reprice(line, item.unit_rate_cents);
    line.reason = item.reason;
  }

  const keys = new Set(next.map((line) => line.line_key));
  let sort = next.reduce((max, line) => Math.max(max, line.sort_order), -1) + 1;
  for (const item of edits.adjustments ?? []) {
    const target = next.find((line) => line.line_key === item.adjusts_line_key);
    if (!target) continue;
    let index = 0;
    let lineKey = `E:${item.kind}:${item.adjusts_line_key}:${index}`;
    while (keys.has(lineKey)) {
      index += 1;
      lineKey = `E:${item.kind}:${item.adjusts_line_key}:${index}`;
    }
    keys.add(lineKey);
    const label =
      item.kind === 'waiver' ? 'Waiver' : item.kind === 'reduction' ? 'Reduction' : 'Discount';
    next.push(
      knownLine({
        line_key: lineKey,
        sort_order: sort,
        category: 'E',
        code: 'adjustment',
        description: `${label} — ${target.description}`,
        quantity: 1,
        quantity_unit: 'flat',
        unit_rate_cents: -item.amount_cents,
        amount_cents: item.amount_cents,
        adjusts_line_key: item.adjusts_line_key,
        reason: item.reason,
      }),
    );
    sort += 1;
  }

  for (const item of edits.added_services ?? []) {
    let index = 0;
    let lineKey = `${item.category}:added:${item.code}:${index}`;
    while (keys.has(lineKey)) {
      index += 1;
      lineKey = `${item.category}:added:${item.code}:${index}`;
    }
    keys.add(lineKey);
    next.push(
      knownLine({
        line_key: lineKey,
        sort_order: sort,
        category: item.category,
        code: item.code,
        description: item.description,
        quantity: item.quantity,
        quantity_unit: 'each',
        unit_rate_cents: item.unit_rate_cents,
        amount_cents: product(item.quantity, item.unit_rate_cents),
        reason: item.reason,
      }),
    );
    sort += 1;
  }

  errors.push(...netsBelowZero(next));
  errors.push(...enforceStatutoryCaps(next, s.statutory_schedule));
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: next };
}

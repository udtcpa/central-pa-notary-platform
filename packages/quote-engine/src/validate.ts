import { isNonEmpty, isNonNegInt, wholeMinutes } from './guards.ts';
import { product } from './build.ts';
import { resolveRoundTrip } from './travel.ts';
import type { ActEntry, ActsInput, EngineError, QuoteInput } from './types.ts';

function qtyError(detail: string): EngineError {
  return { code: 'INVALID_QUANTITY', detail };
}

function checkOptionalCount(
  value: number | null | undefined,
  label: string,
  errors: EngineError[],
): void {
  if (value === undefined || value === null) return;
  if (!isNonNegInt(value))
    errors.push(qtyError(`${label} must be null or a non-negative integer.`));
}

function checkActQuantity(quantity: number | null, label: string, errors: EngineError[]): void {
  if (quantity === null) return;
  if (!isNonNegInt(quantity) || quantity < 1) {
    errors.push(qtyError(`${label} must be a positive integer, or null when it is unknown.`));
  }
}

function checkAct(act: ActEntry, index: number, errors: EngineError[]): void {
  if (act.no_charge_reason !== undefined && !isNonEmpty(act.no_charge_reason)) {
    errors.push({
      code: 'REASON_REQUIRED',
      detail: `Act ${index + 1} has an empty no-charge reason.`,
    });
  }
  if (act.act_type === 'acknowledgment') {
    if (act.certificates === null) return;
    act.certificates.forEach((cert, certIndex) => {
      checkActQuantity(
        cert.individuals,
        `Acknowledgment ${index + 1} certificate ${certIndex + 1}`,
        errors,
      );
    });
    return;
  }
  if (act.act_type === 'oath_affirmation' || act.act_type === 'verification_on_oath') {
    checkActQuantity(act.individuals, act.act_type, errors);
    return;
  }
  if (act.act_type === 'witness_signature') {
    checkActQuantity(act.signatures, 'Witness signatures', errors);
    return;
  }
  if (act.act_type === 'certified_copy') {
    checkActQuantity(act.copies, 'Certified copies', errors);
    return;
  }
  if (act.act_type === 'protest_negotiable_instrument') {
    checkActQuantity(act.pages, 'Protest pages', errors);
  }
}

export function validateActs(acts: ActsInput): EngineError[] {
  if (acts.kind === 'not_sure') return [];
  const errors: EngineError[] = [];
  acts.acts.forEach((act, index) => checkAct(act, index, errors));
  return errors;
}

export function validateQuoteInput(input: QuoteInput): EngineError[] {
  const errors: EngineError[] = [];
  const needsRoute = input.service_type === 'mobile' || input.service_type === 'public_meetup';
  if (needsRoute && !input.route) {
    errors.push({
      code: 'ROUTE_REQUIRED',
      detail: `${input.service_type} quotes need a route. Use status unavailable when the distance cannot be calculated. Do not invent mileage.`,
    });
  } else if (input.route) {
    const resolved = resolveRoundTrip(input.route);
    if ('errors' in resolved) errors.push(...resolved.errors);
  }

  errors.push(...validateActs(input.acts));
  checkOptionalCount(input.documents_count, 'Document count', errors);
  checkOptionalCount(input.signers_expected, 'Expected signers', errors);
  checkOptionalCount(input.attendees_expected, 'Expected attendees', errors);

  if (input.printing) {
    for (const job of input.printing.jobs) {
      if (job.pages !== null && !isNonNegInt(job.pages)) {
        errors.push(qtyError('Printing page count must be null or a non-negative integer.'));
      }
      if (job.copies !== null && !isNonNegInt(job.copies)) {
        errors.push(qtyError('Printing copy count must be null or a non-negative integer.'));
      }
      if (
        isNonNegInt(job.pages) &&
        isNonNegInt(job.copies) &&
        !Number.isSafeInteger(product(job.pages, job.copies))
      ) {
        errors.push(qtyError('Printing page-copies are out of range.'));
      }
    }
  }

  if (input.scanning_packages !== undefined && !isNonNegInt(input.scanning_packages)) {
    errors.push(qtyError('Scanning packages must be a non-negative integer.'));
  }

  if (
    input.shipping &&
    input.shipping.actual_rate_cents !== undefined &&
    !isNonNegInt(input.shipping.actual_rate_cents)
  ) {
    errors.push(
      qtyError('A carrier shipping rate must be a non-negative integer number of cents.'),
    );
  }

  if (
    input.ron?.platform_charge.status === 'known' &&
    !isNonNegInt(input.ron.platform_charge.amount_cents)
  ) {
    errors.push(
      qtyError('A known RON platform charge must be a non-negative integer number of cents.'),
    );
  }

  if (input.waiting) {
    if (wholeMinutes(input.waiting.minutes) === null) {
      errors.push(qtyError('Waiting time must be a non-negative number of minutes.'));
    }
    if (input.waiting.admin_approved_charge && !isNonEmpty(input.waiting.reason)) {
      errors.push({
        code: 'REASON_REQUIRED',
        detail: 'An approved waiting-time charge needs a reason.',
      });
    }
  }
  return errors;
}

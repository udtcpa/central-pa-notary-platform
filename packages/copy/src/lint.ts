import { APPOINTMENT_ONLY_DISCLOSURE, ULTIMATE_DETAILING_DISCLOSURE } from './disclosures';
import { REQUEST_RECEIVED, REQUESTED_TIME_NOTICE } from './strings';

const CONFIRMATION = /\b(confirmed|booked|reserved|guaranteed|scheduled)\b/gi;

const PENNDOT =
  /registration processing|title transfer|license plates?|tag service|penndot agent/gi;

/** Full sentences the spec allows even though they contain a flagged word. */
export const COPY_ALLOWLIST = [
  REQUESTED_TIME_NOTICE,
  'All appointments require confirmation.',
  'All appointments are subject to confirmation.',
  APPOINTMENT_ONLY_DISCLOSURE,
  REQUEST_RECEIVED.notConfirmed,
  ULTIMATE_DETAILING_DISCLOSURE,
  'Being at the shop does not guarantee service. Every appointment requires confirmation.',
] as const;

export interface CopyLintViolation {
  rule: 'confirmation' | 'penndot';
  match: string;
  index: number;
}

function stripAllowlist(input: string): string {
  let text = input;
  for (const phrase of COPY_ALLOWLIST) {
    text = text.split(phrase).join(' ');
  }
  return text;
}

export function lintCustomerCopy(input: string): CopyLintViolation[] {
  const text = stripAllowlist(input);
  const violations: CopyLintViolation[] = [];
  for (const match of text.matchAll(CONFIRMATION)) {
    if (match.index === undefined) continue;
    violations.push({ rule: 'confirmation', match: match[0], index: match.index });
  }
  const penndotSource = input.split(ULTIMATE_DETAILING_DISCLOSURE).join(' ');
  for (const match of penndotSource.matchAll(PENNDOT)) {
    if (match.index === undefined) continue;
    violations.push({ rule: 'penndot', match: match[0], index: match.index });
  }
  return violations;
}

export function assertCustomerCopy(input: string): void {
  const violations = lintCustomerCopy(input);
  if (violations.length > 0) {
    const detail = violations.map((item) => `${item.rule}:${item.match}`).join(', ');
    throw new Error(`Customer copy failed wording lint: ${detail}`);
  }
}

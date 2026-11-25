/** Integer guards. Pricing never accepts a float, a string, or a value outside the safe integer range. */

export function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Whole minutes, floored. Null when the input is not a finite non-negative number. */
export function wholeMinutes(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  if (value > Number.MAX_SAFE_INTEGER) return null;
  return Math.floor(value);
}

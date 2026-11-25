/**
 * Normalize a payment-method payee handle before it is stored.
 * PUT /api/admin/settings/payment-methods uses this. Empty becomes null.
 * 10–11 digit phone numbers (Zelle, Venmo) are allowed. Longer digit runs are not.
 */

export type PayeeHandleCode = 'validation_failed' | 'payee_handle_looks_like_account';

export type PayeeHandleResult =
  { ok: true; value: string | null } | { ok: false; status: 422; code: PayeeHandleCode };

export function luhnOk(digits: string): boolean {
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (doubleIt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

export function normalizePayeeHandle(input: string | null | undefined): PayeeHandleResult {
  if (input == null) return { ok: true, value: null };
  const trimmed = input.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > 120) return { ok: false, status: 422, code: 'validation_failed' };
  const stripped = trimmed.replace(/[\s.-]/g, '');
  const runs = stripped.match(/\d+/g) ?? [];
  for (const run of runs) {
    const cardLike = run.length >= 13 && run.length <= 19 && luhnOk(run);
    const accountLike = run.length >= 12;
    if (cardLike || accountLike)
      return { ok: false, status: 422, code: 'payee_handle_looks_like_account' };
  }
  return { ok: true, value: trimmed };
}

import { electronicFeeLines, statutoryLines } from './acts.ts';
import { assignSort } from './build.ts';
import { validatePricingSettings } from './settings.ts';
import type {
  ActEntry,
  PricingSettingsVersion,
  QuoteLineItem,
  Result,
  VersionSnapshot,
} from './types.ts';
import { validateActs } from './validate.ts';

const REVIEW_REASON =
  'Returned for admin review; not auto-billed. Coordination, travel, and other non-statutory charges are not invoiced from this result.';

function forAdminReview(line: QuoteLineItem, lines: QuoteLineItem[]): boolean {
  if (line.category === 'C' || line.category === 'D') return true;
  if (line.category !== 'E') return false;
  const target = lines.find((candidate) => candidate.line_key === line.adjusts_line_key);
  if (!target) return true;
  return target.category !== 'A' && target.category !== 'B';
}

/**
 * Statutory lines come only from the acts that were performed and from the pricing snapshot.
 * They are not copied from the accepted quote. Category C, D, and non-statutory E lines are
 * returned beside them so an administrator can decide; this function does not bill those lines.
 */
export function billableStatutoryLines(
  performed: ActEntry[],
  settings: PricingSettingsVersion,
  acceptedVersion: VersionSnapshot,
): Result<QuoteLineItem[]> {
  const settingsResult = validatePricingSettings(settings);
  if (!settingsResult.ok) return settingsResult;
  const actErrors = validateActs({ kind: 'known', acts: performed });
  if (actErrors.length > 0) return { ok: false, errors: actErrors };

  const acts = { kind: 'known' as const, acts: performed };
  const statutory = statutoryLines(acts, settings);
  const electronic = electronicFeeLines(acts, settings);
  const quoted = acceptedVersion.result.line_items;
  const review = quoted
    .filter((line) => forAdminReview(line, quoted))
    .map((line) => ({
      ...line,
      reason: line.reason ? `${line.reason} ${REVIEW_REASON}` : REVIEW_REASON,
    }));
  const lines = [...statutory.lines, ...electronic.lines, ...review];
  assignSort(lines);
  return { ok: true, value: lines };
}

import type { PricingSettingsVersion, QuoteInput, ReviewFlag } from './types.ts';

const FLAG_ORDER: readonly ReviewFlag[] = [
  'act_not_sure',
  'signers_over_threshold',
  'group_signing',
  'many_attendees',
  'document_requirements_unclear',
  'payer_unidentified',
  'signer_readiness_uncertain',
  'witness_arrangements_incomplete',
  'acts_not_reliably_calculable',
  'travel_pending_review',
];

/**
 * "Many attendees" uses review_signer_threshold. Section 8 states "more than three" only for
 * signers, and the settings snapshot has no separate attendee threshold. A null threshold
 * does not fall back to 3.
 */
export function detectReviewFlags(input: QuoteInput, s: PricingSettingsVersion): ReviewFlag[] {
  const flags = new Set<ReviewFlag>();
  if (input.acts.kind === 'not_sure') flags.add('act_not_sure');

  const threshold = s.review_signer_threshold;
  if (threshold !== null && input.signers_expected !== null && input.signers_expected > threshold) {
    flags.add('signers_over_threshold');
  }
  if (input.review_signals?.described_as_group_signing) flags.add('group_signing');
  if (
    threshold !== null &&
    input.attendees_expected !== null &&
    input.attendees_expected !== undefined &&
    input.attendees_expected > threshold
  ) {
    flags.add('many_attendees');
  }
  if (input.review_signals?.document_requirements_unclear)
    flags.add('document_requirements_unclear');
  if (input.review_signals?.payer_unidentified) flags.add('payer_unidentified');
  if (input.review_signals?.signer_readiness_uncertain) flags.add('signer_readiness_uncertain');
  if (input.review_signals?.witness_arrangements_incomplete)
    flags.add('witness_arrangements_incomplete');

  if (input.acts.kind === 'known') {
    for (const act of input.acts.acts) {
      if (act.act_type === 'acknowledgment' && act.certificates === null) {
        flags.add('acts_not_reliably_calculable');
        break;
      }
    }
  }

  if (
    (input.service_type === 'mobile' || input.service_type === 'public_meetup') &&
    input.route?.status === 'unavailable'
  ) {
    flags.add('travel_pending_review');
  }

  return FLAG_ORDER.filter((flag) => flags.has(flag));
}

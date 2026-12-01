import type { Schemas } from '@central-pa-notary/api-client/public';

/** Quote API ActEntry.act_type, in spec §6 wording. */
export const NOTARIAL_ACTS = [
  { id: 'acknowledgment', label: 'Acknowledgment' },
  { id: 'oath_affirmation', label: 'Administering oath or affirmation' },
  { id: 'verification_on_oath', label: 'Verification on oath or affirmation' },
  { id: 'witness_signature', label: 'Witnessing or attesting signature' },
  { id: 'certified_copy', label: 'Certifying or attesting copy or deposition' },
  { id: 'protest_negotiable_instrument', label: 'Protest of negotiable instrument' },
] as const;

export type ActId = (typeof NOTARIAL_ACTS)[number]['id'];

export function actEntries(
  acts: ActId[],
  signers: number | null,
  electronic: boolean,
): Schemas['ActEntry'][] {
  return NOTARIAL_ACTS.filter((act) => acts.includes(act.id)).map((act) => {
    const entry: Schemas['ActEntry'] = { act_type: act.id };
    if (electronic) entry.electronic = true;
    if (act.id === 'acknowledgment') entry.certificates = [{ individuals: signers }];
    if (act.id === 'oath_affirmation' || act.id === 'verification_on_oath')
      entry.individuals = signers;
    if (act.id === 'witness_signature') entry.signatures = signers;
    if (act.id === 'certified_copy') entry.copies = null;
    if (act.id === 'protest_negotiable_instrument') entry.pages = null;
    return entry;
  });
}

export function toggleAct<T extends { acts: ActId[]; act_unsure: boolean }>(
  draft: T,
  id: ActId | 'not_sure',
): Pick<T, 'acts' | 'act_unsure'> {
  if (id === 'not_sure') {
    const act_unsure = !draft.act_unsure;
    return { acts: act_unsure ? [] : draft.acts, act_unsure };
  }
  const acts = draft.acts.includes(id)
    ? draft.acts.filter((act) => act !== id)
    : [...draft.acts, id];
  return { acts, act_unsure: false };
}

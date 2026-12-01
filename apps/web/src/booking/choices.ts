import type { Schemas } from '@central-pa-notary/api-client/public';

/** Spec §6 fee-schedule records and the §21 title notarization. No prices live here. */
export const DOCUMENT_CHOICES = [
  { id: 'acknowledgment', label: 'Acknowledgment' },
  { id: 'oath_affirmation', label: 'Oath or affirmation' },
  { id: 'verification_on_oath', label: 'Verification on oath or affirmation' },
  { id: 'witness_signature', label: 'Witnessing or attesting signature' },
  { id: 'certified_copy', label: 'Certified copy or deposition' },
  { id: 'protest', label: 'Protest of negotiable instrument' },
  { id: 'title_notarization', label: 'Title notarization' },
  { id: 'custom', label: 'Something else' },
] as const;

/** Quote API ActEntry.act_type, in spec §6 wording. */
export const NOTARIAL_ACTS = [
  { id: 'acknowledgment', label: 'Acknowledgment' },
  { id: 'oath_affirmation', label: 'Administering oath or affirmation' },
  { id: 'verification_on_oath', label: 'Verification on oath or affirmation' },
  { id: 'witness_signature', label: 'Witnessing or attesting signature' },
  { id: 'certified_copy', label: 'Certifying or attesting copy or deposition' },
  { id: 'protest_negotiable_instrument', label: 'Protest of negotiable instrument' },
] as const;

export type DocumentId = (typeof DOCUMENT_CHOICES)[number]['id'];
export type ActId = (typeof NOTARIAL_ACTS)[number]['id'];

const ACT_FOR_DOCUMENT: Partial<Record<DocumentId, ActId>> = {
  acknowledgment: 'acknowledgment',
  oath_affirmation: 'oath_affirmation',
  verification_on_oath: 'verification_on_oath',
  witness_signature: 'witness_signature',
  certified_copy: 'certified_copy',
  protest: 'protest_negotiable_instrument',
};

export function documentDescription(draft: {
  documents: DocumentId[];
  custom_document: string;
}): string {
  const labels: string[] = draft.documents
    .filter((id) => id !== 'custom')
    .map((id) => DOCUMENT_CHOICES.find((choice) => choice.id === id)?.label ?? '');
  if (draft.documents.includes('custom') && draft.custom_document.trim()) {
    labels.push(draft.custom_document.trim());
  }
  return labels.filter(Boolean).join('; ');
}

export function documentsCount(draft: {
  documents: DocumentId[];
  custom_document: string;
}): number | null {
  const named = draft.documents.filter((id) => id !== 'custom').length;
  const custom = draft.documents.includes('custom') && draft.custom_document.trim() ? 1 : 0;
  const count = named + custom;
  return count > 0 ? count : null;
}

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

export function toggleDocument<
  T extends {
    documents: DocumentId[];
    acts: ActId[];
    act_unsure: boolean;
    custom_document: string;
  },
>(
  draft: T,
  id: DocumentId,
): Pick<T, 'documents' | 'acts' | 'act_unsure' | 'custom_document'> & {
  document_description: string;
} {
  const removing = draft.documents.includes(id);
  const documents = removing
    ? draft.documents.filter((item) => item !== id)
    : [...draft.documents, id];
  const mapped = ACT_FOR_DOCUMENT[id];
  let acts = draft.acts;
  if (mapped && removing) acts = acts.filter((act) => act !== mapped);
  if (mapped && !removing && !acts.includes(mapped)) acts = [...acts, mapped];
  return {
    documents,
    acts,
    act_unsure: acts.length > 0 ? false : draft.act_unsure,
    custom_document: draft.custom_document,
    document_description: documentDescription({
      documents,
      custom_document: draft.custom_document,
    }),
  };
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

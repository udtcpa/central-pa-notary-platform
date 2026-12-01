import type { Schemas } from '@central-pa-notary/api-client/public';

/** The four acts the customer can count. Other ActEntry types stay off this picker. */
export const NOTARIAL_ACTS = [
  { id: 'acknowledgment', label: 'Acknowledgment' },
  { id: 'verification_on_oath', label: 'Verification on oath or affirmation' },
  { id: 'witness_signature', label: 'Witnessing or attesting a signature' },
  { id: 'certified_copy', label: 'Certifying or attesting a copy' },
] as const;

export type ActId = (typeof NOTARIAL_ACTS)[number]['id'];
export type ActQuantities = Record<ActId, number>;
export type ActSigners = Record<ActId, number[]>;

export function emptyActQuantities(): ActQuantities {
  return {
    acknowledgment: 1,
    verification_on_oath: 1,
    witness_signature: 1,
    certified_copy: 1,
  };
}

export function emptyActSigners(): ActSigners {
  return {
    acknowledgment: [],
    verification_on_oath: [],
    witness_signature: [],
    certified_copy: [],
  };
}

export function signerNumbers(count: number): number[] {
  const total = Number.isFinite(count) && count >= 1 ? Math.floor(count) : 0;
  return Array.from({ length: total }, (_, index) => index + 1);
}

export function applicableSigners(selected: number[] | undefined, count: number): number[] {
  const allowed = new Set(signerNumbers(count));
  return [...new Set((selected ?? []).filter((signer) => allowed.has(signer)))].sort(
    (left, right) => left - right,
  );
}

export function signerLabel(signer: number): string {
  return `Signer ${signer}`;
}

export function toggleSigner(selected: number[], signer: number): number[] {
  return selected.includes(signer)
    ? selected.filter((item) => item !== signer)
    : [...selected, signer].sort((left, right) => left - right);
}

export function isActId(value: string): value is ActId {
  return NOTARIAL_ACTS.some((act) => act.id === value);
}

/** Whole number the customer entered. Zero or blank does not count. */
export function actQuantity(value: number): number | null {
  if (!Number.isFinite(value) || value < 1) return null;
  return Math.floor(value);
}

export function actEntries(
  acts: ActId[],
  quantities: ActQuantities,
  signersByAct: ActSigners,
  signerCount: number,
  electronic: boolean,
): Schemas['ActEntry'][] {
  return NOTARIAL_ACTS.filter((act) => acts.includes(act.id)).flatMap((act) => {
    const quantity = actQuantity(quantities[act.id]);
    if (quantity === null) return [];
    const entry: Schemas['ActEntry'] = { act_type: act.id };
    const people = Number.isFinite(signerCount) && signerCount >= 1 ? Math.floor(signerCount) : 0;
    const signers =
      people === 1
        ? [signerLabel(1)]
        : applicableSigners(signersByAct[act.id], people).map(signerLabel);
    if (signers.length > 0) entry.document_ref = signers.join(', ');
    if (electronic) entry.electronic = true;
    if (act.id === 'acknowledgment') {
      entry.certificates = Array.from({ length: quantity }, () => ({ individuals: 1 }));
    }
    if (act.id === 'verification_on_oath') entry.individuals = quantity;
    if (act.id === 'witness_signature') entry.signatures = quantity;
    if (act.id === 'certified_copy') entry.copies = quantity;
    return [entry];
  });
}

export function actsReady(draft: {
  acts: ActId[];
  act_quantities: ActQuantities;
  act_signers: ActSigners;
  signers: number;
}): boolean {
  if (draft.acts.length === 0) return false;
  const people =
    Number.isFinite(draft.signers) && draft.signers >= 1 ? Math.floor(draft.signers) : 0;
  return draft.acts.every((id) => {
    if (actQuantity(draft.act_quantities[id]) === null) return false;
    if (people <= 1) return people === 1;
    return applicableSigners(draft.act_signers[id], people).length > 0;
  });
}

export function toggleAct<T extends { acts: ActId[]; act_quantities: ActQuantities }>(
  draft: T,
  id: ActId,
): Pick<T, 'acts' | 'act_quantities'> {
  if (draft.acts.includes(id)) {
    return { acts: draft.acts.filter((act) => act !== id), act_quantities: draft.act_quantities };
  }
  const current = actQuantity(draft.act_quantities[id]);
  return {
    acts: [...draft.acts, id],
    act_quantities: { ...draft.act_quantities, [id]: current ?? 1 },
  };
}

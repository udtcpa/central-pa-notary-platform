import type { Schemas } from '@central-pa-notary/api-client/public';
import {
  actEntries,
  actQuantity,
  applicableSigners,
  emptyActQuantities,
  emptyActSigners,
  isActId,
  type ActId,
  type ActQuantities,
  type ActSigners,
} from './choices';

export function documentDescription(draft: { document_description: string }) {
  return draft.document_description.trim();
}

export function documentsCount(draft: { document_description: string }): number | null {
  return documentDescription(draft) ? 1 : null;
}

export interface Draft {
  service_type: Schemas['ServiceType'] | null;
  timing_type: Schemas['TimingType'] | null;
  requested_start_at: string;
  address: string;
  document_description: string;
  signers: number;
  signers_unsure: boolean;
  acts: ActId[];
  act_quantities: ActQuantities;
  act_signers: ActSigners;
  full_legal_name: string;
  mobile_phone: string;
  email: string;
  requester_role: Schemas['RequesterRole'];
  marketing_consent: boolean;
  source: 'web' | 'qr';
  qr_code: string;
  special_location_id: string;
}

export const emptyDraft = (): Draft => ({
  service_type: null,
  timing_type: null,
  requested_start_at: '',
  address: '',
  document_description: '',
  signers: 1,
  signers_unsure: false,
  acts: [],
  act_quantities: emptyActQuantities(),
  act_signers: emptyActSigners(),
  full_legal_name: '',
  mobile_phone: '',
  email: '',
  requester_role: 'signer',
  marketing_consent: false,
  source: 'web',
  qr_code: '',
  special_location_id: '',
});

const KEY = 'cpn.booking.draft';

export function loadDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyDraft();
    const parsed = JSON.parse(raw) as Partial<Draft> & { act?: string; act_unsure?: boolean };
    const draft = {
      ...emptyDraft(),
      ...parsed,
      act_quantities: emptyActQuantities(),
      act_signers: emptyActSigners(),
    };
    if (typeof draft.document_description !== 'string') draft.document_description = '';
    const savedActs = Array.isArray(parsed.acts) ? parsed.acts.filter(isActId) : [];
    draft.acts =
      savedActs.length > 0 ? savedActs : parsed.act === 'acknowledgment' ? ['acknowledgment'] : [];
    const savedQuantities: Partial<ActQuantities> = parsed.act_quantities ?? {};
    const savedSigners: Partial<ActSigners> = parsed.act_signers ?? {};
    for (const id of Object.keys(draft.act_quantities) as ActId[]) {
      const quantity = actQuantity(Number(savedQuantities[id]));
      if (quantity !== null) draft.act_quantities[id] = quantity;
      draft.act_signers[id] = applicableSigners(savedSigners[id], draft.signers);
    }
    return draft;
  } catch {
    return emptyDraft();
  }
}

export function saveDraft(draft: Draft) {
  sessionStorage.setItem(KEY, JSON.stringify(draft));
}

export function clearDraft() {
  sessionStorage.removeItem(KEY);
}

export function buildPreviewBody(draft: Draft, specialLocationId: string) {
  const service = draft.service_type ?? 'mobile';
  const location =
    service === 'ron'
      ? { location_kind: 'remote' as const }
      : service === 'ultimate_detailing'
        ? {
            location_kind: 'special_meeting' as const,
            special_location_id: specialLocationId || undefined,
            address: draft.address,
          }
        : service === 'public_meetup'
          ? { location_kind: 'public_place' as const, address: draft.address }
          : {
              location_kind: 'customer_location' as const,
              address: draft.address,
              location_subtype: 'residence' as const,
            };
  const acts = actEntries(
    draft.acts,
    draft.act_quantities,
    draft.act_signers,
    draft.signers,
    service === 'ron',
  );
  return {
    service_type: service,
    location,
    timing: {
      timing_type: draft.timing_type ?? 'asap',
      requested_start_at: draft.requested_start_at || undefined,
    },
    quote_input: {
      service_type: service,
      documents_count: documentsCount(draft),
      signers_expected: draft.signers_unsure ? null : draft.signers,
      acts:
        acts.length === 0
          ? { kind: 'not_sure' as const, description: documentDescription(draft) }
          : { kind: 'known' as const, acts },
    },
  };
}

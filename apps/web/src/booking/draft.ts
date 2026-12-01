import type { Schemas } from '@central-pa-notary/api-client/public';
import {
  actEntries,
  documentDescription,
  documentsCount,
  type ActId,
  type DocumentId,
} from './choices';

export interface Draft {
  service_type: Schemas['ServiceType'] | null;
  timing_type: Schemas['TimingType'] | null;
  requested_start_at: string;
  address: string;
  documents: DocumentId[];
  custom_document: string;
  document_description: string;
  signers: number;
  signers_unsure: boolean;
  acts: ActId[];
  act_unsure: boolean;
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
  documents: [],
  custom_document: '',
  document_description: '',
  signers: 1,
  signers_unsure: false,
  acts: [],
  act_unsure: false,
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
    const parsed = JSON.parse(raw) as Partial<Draft> & { act?: string };
    const draft = { ...emptyDraft(), ...parsed };
    if (!Array.isArray(parsed.documents)) {
      const previous = parsed.document_description?.trim() ?? '';
      draft.documents = previous ? ['custom'] : [];
      draft.custom_document = previous;
    }
    if (!Array.isArray(parsed.acts)) {
      draft.acts = parsed.act === 'acknowledgment' ? ['acknowledgment'] : [];
      draft.act_unsure = parsed.act === 'not_sure';
    }
    draft.document_description = documentDescription(draft);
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
        draft.act_unsure || draft.acts.length === 0
          ? { kind: 'not_sure' as const, description: documentDescription(draft) }
          : {
              kind: 'known' as const,
              acts: actEntries(
                draft.acts,
                draft.signers_unsure ? null : draft.signers,
                service === 'ron',
              ),
            },
    },
  };
}

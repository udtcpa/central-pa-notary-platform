import type { Schemas } from '@central-pa-notary/api-client/public';

export interface Draft {
  service_type: Schemas['ServiceType'] | null;
  timing_type: Schemas['TimingType'] | null;
  requested_start_at: string;
  address: string;
  document_description: string;
  signers: number;
  signers_unsure: boolean;
  act: 'acknowledgment' | 'not_sure';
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
  act: 'acknowledgment',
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
    return raw ? { ...emptyDraft(), ...(JSON.parse(raw) as Draft) } : emptyDraft();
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
      documents_count: 1,
      signers_expected: draft.signers_unsure ? null : draft.signers,
      acts:
        draft.act === 'not_sure'
          ? { kind: 'not_sure' as const, description: draft.document_description }
          : {
              kind: 'known' as const,
              acts: [
                {
                  act_type: 'acknowledgment' as const,
                  certificates: [{ individuals: draft.signers }],
                },
              ],
            },
    },
  };
}

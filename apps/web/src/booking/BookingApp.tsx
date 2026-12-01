import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  HOME,
  QR,
  REQUEST_RECEIVED,
  REQUESTED_TIME_NOTICE,
  ROLES,
  SERVICES,
  TIME_OPTIONS,
} from '@central-pa-notary/copy';
import { idempotencyKey } from '@central-pa-notary/api-client/idempotency';
import { publicApi } from '@central-pa-notary/api-client/public';
import {
  AgreementBlock,
  CopyField,
  DateTimeText,
  DisclaimerBlock,
  QuoteLineItems,
  SignaturePad,
  TurnstileGate,
  type SignatureValue,
} from '@central-pa-notary/domain-ui';
import { Button, Card, Field, Select } from '@central-pa-notary/ui';
import { AddressSearch } from '../maps/AddressSearch';
import { mapboxTokenFromConfig } from '../maps/provider';
import { ApiErrorNotice } from '../shared/errors';
import { actsReady, NOTARIAL_ACTS, signerNumbers, toggleAct, toggleSigner } from './choices';
import { DocumentSearch } from './DocumentSearch';
import {
  buildPreviewBody,
  clearDraft,
  documentDescription,
  loadDraft,
  saveDraft,
  type Draft,
} from './draft';
import { PortalRoutes } from '../portal/PortalRoutes';

const DraftContext = createContext<{
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
} | null>(null);

function useDraft() {
  const context = useContext(DraftContext);
  if (!context) throw new Error('Draft is unavailable');
  return context;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="layout">
      <header className="site-header">
        <p className="brand">Central PA Notary</p>
        <Link to="/legal">Disclosures</Link>
      </header>
      <main className="screen">{children}</main>
      <footer className="site-footer">
        <DisclaimerBlock variant="non_attorney" />
        <DisclaimerBlock variant="appointment_only" />
        <Link to="/legal">Disclosures and agreement</Link>
      </footer>
    </div>
  );
}

export function BookingApp() {
  const [draft, setDraft] = useState<Draft>(() => loadDraft());
  function update(patch: Partial<Draft>) {
    setDraft((current) => {
      const next = { ...current, ...patch };
      saveDraft(next);
      return next;
    });
  }
  return (
    <DraftContext.Provider value={{ draft, update }}>
      <Shell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/book/time" element={<TimeStep />} />
          <Route path="/book/location" element={<LocationStep />} />
          <Route path="/book/details" element={<DetailsStep />} />
          <Route path="/book/estimate" element={<EstimateStep />} />
          <Route path="/book/contact" element={<ContactStep />} />
          <Route path="/book/review" element={<ReviewStep />} />
          <Route path="/book/received/:requestId" element={<Received />} />
          <Route path="/legal" element={<Legal />} />
          <Route path="/r/*" element={<PortalRoutes />} />
          <Route path="*" element={<p>That page is not available.</p>} />
        </Routes>
      </Shell>
    </DraftContext.Provider>
  );
}

function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: async () => {
      const result = await publicApi.config();
      if (!result.data) throw result.error ?? new Error('config');
      return result.data;
    },
  });
}

function Home() {
  const { draft, update } = useDraft();
  const config = useConfig();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  useEffect(() => {
    const service = params.get('service');
    const qr = params.get('qr') ?? '';
    const status = params.get('qr_status');
    const source = params.get('source');
    const location = params.get('special_location_id') ?? '';
    if (source === 'qr' || qr) {
      update({
        source: 'qr',
        qr_code: qr,
        special_location_id: location,
        service_type:
          status === 'location_inactive'
            ? null
            : service === 'ultimate_detailing'
              ? 'ultimate_detailing'
              : draft.service_type,
      });
    }
  }, []);
  const qrStatus = params.get('qr_status');
  const services = config.data?.services ?? [];
  return (
    <div>
      <h1 className="display">{HOME.headline}</h1>
      <p className="lede">{HOME.subhead}</p>
      <p className="supporting">{HOME.supporting}</p>
      <DisclaimerBlock variant="non_attorney" serverText={config.data?.disclosures?.non_attorney} />
      <DisclaimerBlock
        variant="appointment_only"
        serverText={config.data?.disclosures?.appointment_only}
      />
      {qrStatus === 'unknown' ? <p className="notice">{QR.unknown}</p> : null}
      {qrStatus === 'location_inactive' ? <p className="notice">{QR.inactive}</p> : null}
      <h2 className="section-title">Choose a service</h2>
      <div className="service-grid">
        {services.map((service) => {
          const name = service.display_name ?? SERVICES[service.code ?? 'mobile'];
          const featured = service.code === 'mobile' || service.is_primary;
          return (
            <Card
              key={service.code}
              className={featured ? 'service-card featured' : 'service-card'}
            >
              {featured ? <p className="service-kicker">Start here</p> : null}
              <p className="service-name">{name}</p>
              {service.code === 'ultimate_detailing' ? (
                <>
                  <p>{QR.byAppointmentOnly}</p>
                  <DisclaimerBlock variant="ultimate_detailing" />
                </>
              ) : null}
              <Button
                className="next-step"
                type="button"
                onClick={() => {
                  update({ service_type: service.code ?? 'mobile' });
                  navigate('/book/time');
                }}
              >
                {name}
              </Button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function TimeStep() {
  const { draft, update } = useDraft();
  const navigate = useNavigate();
  const config = useConfig();
  if (!draft.service_type) return <Navigate to="/" replace />;
  const options = ['asap', 'later_today', 'future'] as const;
  return (
    <div>
      <p className="step-label">Step 2</p>
      <h1>Select appointment time</h1>
      <p className="notice">
        {config.data?.disclosures?.requested_time_notice ?? REQUESTED_TIME_NOTICE}
      </p>
      <div className="choice-list">
        {options.map((option) => (
          <Button
            className="choice"
            key={option}
            type="button"
            onClick={() => {
              update({ timing_type: option });
              navigate(draft.service_type === 'ron' ? '/book/details' : '/book/location');
            }}
          >
            {TIME_OPTIONS[option]}
          </Button>
        ))}
      </div>
      {draft.timing_type === 'future' || draft.timing_type === 'later_today' ? (
        <Field
          label="Requested date and time"
          type="datetime-local"
          value={draft.requested_start_at}
          onChange={(event) => update({ requested_start_at: event.target.value })}
        />
      ) : null}
    </div>
  );
}

function LocationStep() {
  const { draft, update } = useDraft();
  const navigate = useNavigate();
  const config = useConfig();
  if (!draft.service_type) return <Navigate to="/" replace />;
  const special = config.data?.special_locations?.[0];
  const locked = draft.service_type === 'ultimate_detailing';
  const address = locked ? (special?.address ?? draft.address) : draft.address;
  return (
    <div>
      <p className="step-label">Step 3</p>
      <h1>Location</h1>
      {draft.service_type === 'public_meetup' ? (
        <p>The administrator approves the final public location.</p>
      ) : null}
      {config.data && config.data.routes_available === false ? (
        <p>Travel will be quoted manually.</p>
      ) : null}
      <AddressSearch
        label="Address"
        value={address}
        token={mapboxTokenFromConfig(config.data)}
        readOnly={locked}
        onChange={(value) => update({ address: value, special_location_id: special?.id ?? '' })}
      />
      <p>No map is shown. This is the address you entered.</p>
      <Button className="next-step" type="button" onClick={() => navigate('/book/details')}>
        Continue
      </Button>
    </div>
  );
}

function DetailsStep() {
  const { draft, update } = useDraft();
  const navigate = useNavigate();
  const config = useConfig();
  const [body, setBody] = useState(() =>
    buildPreviewBody(draft, config.data?.special_locations?.[0]?.id ?? ''),
  );
  useEffect(() => {
    const handle = window.setTimeout(() => {
      setBody(buildPreviewBody(draft, config.data?.special_locations?.[0]?.id ?? ''));
    }, 300);
    return () => window.clearTimeout(handle);
  }, [config.data?.special_locations, draft]);
  const preview = useQuery({
    queryKey: ['preview', body],
    queryFn: async () => {
      const result = await publicApi.preview(body);
      if (!result.data) throw result.error ?? new Error('preview');
      return result.data;
    },
  });
  if (!draft.service_type || !draft.timing_type) return <Navigate to="/" replace />;
  return (
    <div>
      <p className="step-label">Step 4</p>
      <h1>Appointment details</h1>
      <DocumentSearch
        value={draft.document_description}
        onChange={(document_description) => update({ document_description })}
      />
      <Field
        label="How many people need to sign?"
        type="number"
        min={1}
        value={draft.signers}
        onChange={(event) => {
          const signers = Number(event.target.value);
          const act_signers = { ...draft.act_signers };
          for (const act of NOTARIAL_ACTS) {
            act_signers[act.id] = (act_signers[act.id] ?? []).filter(
              (signer) => signer >= 1 && signer <= Math.floor(signers),
            );
          }
          update({ signers, act_signers });
        }}
      />
      <h2>Notarial acts</h2>
      <div className="choice-list" role="group" aria-label="Notarial acts">
        {NOTARIAL_ACTS.map((act) => {
          const selected = draft.acts.includes(act.id);
          const chosen = draft.act_signers[act.id] ?? [];
          return (
            <div className="act-row" key={act.id}>
              <Button
                className="choice"
                type="button"
                variant="secondary"
                aria-pressed={selected}
                onClick={() => update(toggleAct(draft, act.id))}
              >
                {act.label}
              </Button>
              <Field
                label="Quantity"
                aria-label={`${act.label} quantity`}
                type="number"
                min={1}
                disabled={!selected}
                value={draft.act_quantities[act.id]}
                onChange={(event) =>
                  update({
                    act_quantities: {
                      ...draft.act_quantities,
                      [act.id]: Number(event.target.value),
                    },
                  })
                }
              />
              {selected ? (
                <div className="signer-list" role="group" aria-label={`${act.label} signers`}>
                  {signerNumbers(draft.signers).map((signer) => (
                    <Button
                      key={signer}
                      type="button"
                      variant="secondary"
                      aria-pressed={chosen.includes(signer)}
                      onClick={() =>
                        update({
                          act_signers: {
                            ...draft.act_signers,
                            [act.id]: toggleSigner(chosen, signer),
                          },
                        })
                      }
                    >
                      Signer {signer}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {preview.data ? (
        <QuoteLineItems
          lineItems={preview.data.line_items}
          subtotals={preview.data.subtotals}
          totalCents={preview.data.total_cents}
          isProvisional={preview.data.is_provisional}
          pendingMessages={preview.data.pending_components.map((item) => item.message)}
        />
      ) : null}
      {preview.error ? <ApiErrorNotice error={preview.error} /> : null}
      <Button
        className="next-step"
        type="button"
        onClick={() => navigate('/book/estimate')}
        disabled={!documentDescription(draft).trim() || !actsReady(draft) || !preview.data}
      >
        See your estimate
      </Button>
    </div>
  );
}

function EstimateStep() {
  const { draft } = useDraft();
  const config = useConfig();
  const navigate = useNavigate();
  const [body, setBody] = useState(() =>
    buildPreviewBody(draft, config.data?.special_locations?.[0]?.id ?? draft.special_location_id),
  );
  useEffect(() => {
    setBody(
      buildPreviewBody(draft, config.data?.special_locations?.[0]?.id ?? draft.special_location_id),
    );
  }, [config.data?.special_locations, draft]);
  const preview = useQuery({
    queryKey: ['preview', body],
    queryFn: async () => {
      const result = await publicApi.preview(body);
      if (!result.data) throw result.error ?? new Error('preview');
      return result.data;
    },
  });
  if (!draft.service_type || !documentDescription(draft).trim())
    return <Navigate to="/book/details" replace />;
  return (
    <div>
      <p className="step-label">Your estimate</p>
      <h1>Price estimate</h1>
      <p className="notice">Estimate (preliminary) until the appointment and scope are reviewed.</p>
      {preview.data ? (
        <div className="quote-panel">
          <QuoteLineItems
            lineItems={preview.data.line_items}
            subtotals={preview.data.subtotals}
            totalCents={preview.data.total_cents}
            isProvisional={preview.data.is_provisional}
            pendingMessages={preview.data.pending_components.map((item) => item.message)}
          />
        </div>
      ) : (
        <p>Getting the estimate…</p>
      )}
      {preview.error ? <ApiErrorNotice error={preview.error} /> : null}
      <Button
        className="next-step"
        type="button"
        onClick={() => navigate('/book/contact')}
        disabled={!preview.data}
      >
        Book
      </Button>
    </div>
  );
}

function ContactStep() {
  const { draft, update } = useDraft();
  const navigate = useNavigate();
  return (
    <div>
      <p className="step-label">Book</p>
      <h1>Your information</h1>
      <Field
        label="Full legal name"
        autoComplete="name"
        value={draft.full_legal_name}
        onChange={(event) => update({ full_legal_name: event.target.value })}
      />
      <Field
        label="Mobile phone"
        type="tel"
        autoComplete="tel"
        value={draft.mobile_phone}
        onChange={(event) => update({ mobile_phone: event.target.value })}
      />
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        value={draft.email}
        onChange={(event) => update({ email: event.target.value })}
      />
      <Select
        label="Requester role"
        value={draft.requester_role}
        onChange={(event) =>
          update({ requester_role: event.target.value as Draft['requester_role'] })
        }
      >
        {Object.entries(ROLES).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      <label>
        <input
          type="checkbox"
          checked={draft.marketing_consent}
          onChange={(event) => update({ marketing_consent: event.target.checked })}
        />
        You may send me occasional updates. This is optional.
      </label>
      <Button className="next-step" type="button" onClick={() => navigate('/book/review')}>
        Continue
      </Button>
    </div>
  );
}

function ReviewStep() {
  const { draft } = useDraft();
  const config = useConfig();
  const navigate = useNavigate();
  const intent = useRef(crypto.randomUUID().replace(/-/g, ''));
  const [signature, setSignature] = useState<SignatureValue | null>(null);
  const [token, setToken] = useState('');
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const body = useMemo(
    () =>
      buildPreviewBody(draft, config.data?.special_locations?.[0]?.id ?? draft.special_location_id),
    [config.data?.special_locations, draft],
  );
  const preview = useQuery({
    queryKey: ['preview', body],
    queryFn: async () => {
      const result = await publicApi.preview(body);
      if (!result.data) throw result.error ?? new Error('preview');
      return result.data;
    },
  });
  async function submit() {
    if (!preview.data || !signature || !token || busy) return;
    setBusy(true);
    const submitBody = {
      service_type: draft.service_type ?? 'mobile',
      source: draft.source,
      qr_code: draft.qr_code || undefined,
      timing: body.timing,
      location: body.location,
      quote_input: body.quote_input,
      preview_token: preview.data.preview_token,
      contact: {
        full_legal_name: draft.full_legal_name,
        mobile_phone: draft.mobile_phone,
        email: draft.email,
        requester_role: draft.requester_role,
      },
      document_description: documentDescription(draft),
      acceptance: signature,
      marketing_consent: draft.marketing_consent,
      turnstile_token: token,
    };
    const key = idempotencyKey(intent.current, submitBody);
    const result = await publicApi.submit(submitBody, key);
    if (!result.data) {
      const code =
        result.error &&
        typeof result.error === 'object' &&
        'error' in result.error &&
        typeof result.error.error === 'object' &&
        result.error.error &&
        'code' in result.error.error
          ? String(result.error.error.code)
          : '';
      if (code === 'turnstile_failed') {
        setToken('');
        setTurnstileFailed(true);
      }
      setError(result.error);
      setBusy(false);
      return;
    }
    sessionStorage.setItem(
      'cpn.booking.received',
      JSON.stringify({ ...result.data, email: draft.email }),
    );
    clearDraft();
    navigate(`/book/received/${result.data.request_id}`);
  }
  const agreement = preview.data?.agreement;
  return (
    <div>
      <p className="step-label">Book</p>
      <h1>Accept and send</h1>
      <p>Estimate (preliminary) until the appointment and scope are reviewed.</p>
      {preview.data ? (
        <QuoteLineItems
          lineItems={preview.data.line_items}
          subtotals={preview.data.subtotals}
          totalCents={preview.data.total_cents}
          isProvisional={preview.data.is_provisional}
          pendingMessages={preview.data.pending_components.map((item) => item.message)}
        />
      ) : null}
      {agreement ? (
        <>
          <AgreementBlock
            bodyText={agreement.body_text}
            versionLabel={agreement.version_label}
            checked={Boolean(signature)}
            onChecked={() => undefined}
          />
          <SignaturePad
            agreementVersionId={agreement.agreement_version_id}
            agreementTextHash={agreement.body_sha256}
            onChange={setSignature}
          />
        </>
      ) : null}
      <TurnstileGate
        siteKey={config.data?.turnstile_site_key ?? ''}
        failed={turnstileFailed}
        onToken={(next) => {
          setToken(next);
          if (next) setTurnstileFailed(false);
        }}
      />
      {error ? <ApiErrorNotice error={error} /> : null}
      <Button
        className="next-step"
        type="button"
        onClick={() => void submit()}
        disabled={!signature || !token}
      >
        Submit request
      </Button>
    </div>
  );
}

function Received() {
  const { requestId } = useParams();
  const raw = sessionStorage.getItem('cpn.booking.received');
  const saved = raw
    ? (JSON.parse(raw) as {
        request_id: string;
        request_reference: string;
        portal_url: string;
        portal_link_expires_at: string;
        acknowledgment_email?: string;
        email?: string;
      })
    : null;
  if (!saved || saved.request_id !== requestId) {
    return (
      <div>
        <h1>{REQUEST_RECEIVED.title}</h1>
        <p>Request received. Use the link we gave you.</p>
        <p>{REQUEST_RECEIVED.notConfirmed}</p>
      </div>
    );
  }
  return (
    <div>
      <h1>{REQUEST_RECEIVED.title}</h1>
      <p>{REQUEST_RECEIVED.notConfirmed}</p>
      <p>Reference {saved.request_reference}</p>
      <p>Status: Awaiting administrator review</p>
      <p>
        The administrator reviews availability, location, and pricing. Nothing is final until the
        administrator approves it.
      </p>
      <CopyField label="Portal link" value={saved.portal_url} />
      <p>
        Link expires <DateTimeText iso={saved.portal_link_expires_at} />
      </p>
      {saved.acknowledgment_email === 'queued' ? (
        <p>We've also emailed this link to {saved.email}.</p>
      ) : (
        <p>{REQUEST_RECEIVED.saveLink}</p>
      )}
    </div>
  );
}

function Legal() {
  const config = useConfig();
  return (
    <div>
      <h1>Disclosures and agreement</h1>
      <DisclaimerBlock variant="non_attorney" />
      <DisclaimerBlock variant="appointment_only" />
      <DisclaimerBlock variant="ultimate_detailing" />
      {config.data?.agreement ? (
        <pre style={{ whiteSpace: 'pre-wrap' }}>{config.data.agreement.body_text}</pre>
      ) : null}
      <p>We use your details to handle this request. We do not sell them.</p>
    </div>
  );
}

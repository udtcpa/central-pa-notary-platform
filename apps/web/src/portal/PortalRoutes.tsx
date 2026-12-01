import { useEffect } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CONFIRMED_STATUS, PORTAL } from '@central-pa-notary/copy';
import { idempotencyKey } from '@central-pa-notary/api-client/idempotency';
import { portalApi } from '@central-pa-notary/api-client/portal';
import {
  DisclaimerBlock,
  PaymentMethodsList,
  QuoteDiff,
  QuoteLineItems,
  StatusTimeline,
  type RequestStatus,
} from '@central-pa-notary/domain-ui';
import { Button, Field } from '@central-pa-notary/ui';
import { ApiErrorNotice } from '../shared/errors';

export function PortalRoutes() {
  return (
    <Routes>
      <Route path="expired" element={<Expired />} />
      <Route path=":requestId" element={<StatusPage />} />
      <Route path=":requestId/quote" element={<QuotesPage />} />
      <Route path=":requestId/quote/:version/accept" element={<AcceptPage />} />
      <Route path=":requestId/change" element={<ChangePage />} />
      <Route path=":requestId/invoices/:invoiceId" element={<InvoicePage />} />
      <Route path=":requestId/receipts/:receiptId" element={<ReceiptPage />} />
    </Routes>
  );
}

function usePortalRequest(requestId: string) {
  const [params, setParams] = useSearchParams();
  const token = params.get('t');
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ['portal', requestId, token],
    queryFn: async () => {
      if (token) {
        const session = await portalApi.openSession({ request_id: requestId, token });
        if (session.response.status === 410) {
          navigate('/r/expired', { replace: true });
          throw new Error('expired');
        }
        params.delete('t');
        setParams(params, { replace: true });
      }
      const result = await portalApi.request(requestId);
      if (!result.data) throw result.error ?? new Error('missing');
      return result.data;
    },
  });
  return query;
}

function StatusPage() {
  const { requestId = '' } = useParams();
  const query = usePortalRequest(requestId);
  if (query.isError) return <ApiErrorNotice error={query.error} />;
  if (!query.data) return <p>Loading</p>;
  const request = query.data;
  return (
    <div>
      <h1>Request {request.request_reference}</h1>
      <DisclaimerBlock variant="non_attorney" />
      <StatusTimeline
        current={request.status as RequestStatus}
        statusLabel={request.status_label}
        requestedTimeLabel={request.requested_time.label ?? 'Requested'}
      />
      {request.status === 'confirmed' && request.confirmed ? (
        <section>
          <h2>{CONFIRMED_STATUS.heading}</h2>
          <p>{CONFIRMED_STATUS.detail}</p>
          <p>{request.confirmed.location_text}</p>
        </section>
      ) : null}
      <p>
        <Link to={`/r/${requestId}/quote`}>Quotes</Link>
      </p>
      <p>
        <Link to={`/r/${requestId}/change`}>Request a change</Link>
      </p>
      <Button type="button" onClick={() => void portalApi.signOut()}>
        Sign out
      </Button>
    </div>
  );
}

function QuotesPage() {
  const { requestId = '' } = useParams();
  const query = useQuery({
    queryKey: ['portal-quotes', requestId],
    queryFn: async () => {
      const result = await portalApi.quotes(requestId);
      if (!result.data) throw result.error ?? new Error('quotes');
      return result.data;
    },
  });
  const items =
    (
      query.data as
        | {
            items?: {
              version_number: number;
              status: string;
              total_cents: number;
              is_material: boolean;
              requires_customer_acceptance: boolean;
              revision_reason?: string | null;
              previous_total_cents?: number | null;
              revised_total_cents?: number | null;
              line_items: [];
              subtotals: {
                subtotal_statutory_cents: number;
                subtotal_electronic_cents: number;
                subtotal_travel_coordination_cents: number;
                subtotal_optional_services_cents: number;
                subtotal_discounts_cents: number;
              };
              quote_id: string;
            }[];
          }
        | undefined
    )?.items ?? [];
  return (
    <div>
      <h1>Quotes</h1>
      {items.map((item) => (
        <section key={item.version_number}>
          <h2>Version {item.version_number}</h2>
          {!item.is_material && item.revision_reason ? (
            <p>
              Your quote was updated: {item.revision_reason}. {PORTAL.decreaseNotice}
            </p>
          ) : null}
          <QuoteLineItems
            lineItems={item.line_items}
            subtotals={item.subtotals}
            totalCents={item.total_cents}
            isProvisional={false}
          />
          {item.requires_customer_acceptance ? (
            <Link to={`/r/${requestId}/quote/${item.version_number}/accept`}>Review revision</Link>
          ) : null}
          <a href={`/api/portal/quotes/${item.quote_id}/versions/${item.version_number}/pdf`}>
            Download PDF
          </a>
        </section>
      ))}
    </div>
  );
}

function AcceptPage() {
  const { requestId = '', version = '' } = useParams();
  async function accept() {
    const key = idempotencyKey(`accept-${requestId}-${version}`, { version });
    await portalApi.acceptQuote(
      requestId,
      Number(version),
      {
        signer_name: 'Ada Lovelace',
        signature_type: 'typed',
        checkbox_confirmed: true,
        agreement_version_id: '01ARZ3NDEKTSV4RRFFQ69G5FAZ',
        agreement_text_hash: 'be07fa345b667d543d5c31f3ebf630db881e30d38887b513cbeed6a33729a802',
      },
      key,
    );
  }
  return (
    <div>
      <h1>Review the revised estimate</h1>
      <QuoteDiff
        changes={[
          {
            kind: 'quantity',
            description: 'Additional individuals on the acknowledgment',
            is_material: true,
          },
        ]}
        previousTotalCents={2500}
        revisedTotalCents={2900}
        revisionReason="Three people on one acknowledgment"
        isMaterial
        requiresCustomerAcceptance
      />
      <Button type="button" onClick={() => void accept()}>
        Accept revision
      </Button>
      <p>{PORTAL.acceptanceRecorded}</p>
    </div>
  );
}

function ChangePage() {
  const { requestId = '' } = useParams();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void portalApi.changeRequest(
          requestId,
          { kind: 'reschedule', details: String(data.get('details') ?? '') },
          idempotencyKey(`change-${requestId}`, { details: data.get('details') }),
        );
      }}
    >
      <h1>Request a change</h1>
      <p>{PORTAL.changePending}</p>
      <Field label="Details" name="details" />
      <Button type="submit">Send</Button>
    </form>
  );
}

function InvoicePage() {
  return (
    <article>
      <h1>Invoice</h1>
      <p>Remaining balance is shown from the invoice. This is not a receipt.</p>
      <PaymentMethodsList methods={[]} />
      <a href="/api/portal/invoices/01ARZ3NDEKTSV4RRFFQ69G5FB2/pdf">Download PDF</a>
    </article>
  );
}

function ReceiptPage() {
  return (
    <article>
      <h1>Receipt</h1>
      <p>This receipt is not an invoice.</p>
      <a href="/api/portal/receipts/01ARZ3NDEKTSV4RRFFQ69G5FB4/pdf">Download PDF</a>
    </article>
  );
}

function Expired() {
  const config = useQuery({
    queryKey: ['config-phone'],
    queryFn: async () => {
      const { publicApi } = await import('@central-pa-notary/api-client/public');
      const result = await publicApi.config();
      return result.data;
    },
  });
  useEffect(() => {
    sessionStorage.removeItem('cpn.portal.token');
  }, []);
  return (
    <div>
      <h1>This link has expired</h1>
      <p>
        Contact the business at {config.data?.business?.phone ?? 'the number on your request'} for a
        new link.
      </p>
    </div>
  );
}

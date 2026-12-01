import { Link, NavLink, Route, Routes, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@central-pa-notary/api-client/admin';
import { idempotencyKey } from '@central-pa-notary/api-client/idempotency';
import { CopyField, MoneyText, QuoteLineItems } from '@central-pa-notary/domain-ui';
import { Button, Field } from '@central-pa-notary/ui';
import { isWrongHost, NotFound } from '../shared/host';

const NAV = [
  ['/', 'Overview'],
  ['/requests', 'Incoming Requests'],
  ['/calendar', 'Calendar'],
  ['/quotes', 'Quotes'],
  ['/invoices', 'Invoices'],
  ['/payments', 'Payments'],
  ['/receipts', 'Receipts'],
  ['/pricing', 'Pricing Settings'],
  ['/settings', 'Business Settings'],
] as const;

function formatMiles(value: number) {
  return `${(value / 100).toFixed(2)} mi`;
}

export function AdminApp() {
  if (isWrongHost('admin', window.location.hostname)) return <NotFound />;
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const result = await adminApi.me();
      if (result.response.status === 401) {
        const host = window.location.hostname;
        if (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1') {
          return { user: { role: 'owner' as const, email: '' }, local: true, forbidden: false };
        }
        return { user: null, local: false, forbidden: false, expired: true };
      }
      if (result.response.status === 403) return { user: null, local: false, forbidden: true };
      return { user: result.data?.user ?? null, local: false, forbidden: false };
    },
  });
  if (me.data?.expired) return <p>Your session expired. Reload to sign in again.</p>;
  if (me.data?.forbidden) return <p>You don't have permission.</p>;
  const role = me.data?.user && 'role' in me.data.user ? me.data.user.role : 'owner';
  const readOnly = role === 'readonly';
  return (
    <div className="admin">
      <nav className="sidebar" aria-label="Admin">
        <p className="brand">Central PA Notary</p>
        {NAV.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === '/'}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div>
        <header className="admin-top">
          <p className="brand">Central PA Notary</p>
        </header>
        <main className="admin-main">
          {me.data?.local ? (
            <p className="notice">
              Local dev: Cloudflare Access is not enforced on this host. Production admin is only on
              app.centralpanotary.com.
            </p>
          ) : null}
          <Routes>
            <Route path="/" element={<Overview readOnly={readOnly} />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/requests/:requestId" element={<RequestDetail readOnly={readOnly} />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/quotes" element={<Quotes readOnly={readOnly} />} />
            <Route path="/invoices" element={<h1>Invoices</h1>} />
            <Route path="/payments" element={<Payments readOnly={readOnly} />} />
            <Route path="/receipts" element={<h1>Receipts</h1>} />
            <Route path="/pricing" element={<Pricing readOnly={readOnly} />} />
            <Route path="/settings/*" element={<Settings readOnly={readOnly} />} />
            <Route path="/customers" element={<h1>Coming in a later phase</h1>} />
            <Route path="/messages" element={<h1>Coming in a later phase</h1>} />
            <Route path="/reports" element={<h1>Coming in a later phase</h1>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Admin mobile">
        <NavLink to="/" end>
          Overview
        </NavLink>
        <NavLink to="/requests">Requests</NavLink>
        <NavLink to="/calendar">Calendar</NavLink>
        <NavLink to="/settings">More</NavLink>
      </nav>
    </div>
  );
}

function Overview({ readOnly }: { readOnly: boolean }) {
  const availability = useQuery({
    queryKey: ['availability'],
    queryFn: async () => (await adminApi.availability()).data,
  });
  return (
    <div className="stack">
      <h1>Overview</h1>
      <p>
        Mode: {String((availability.data as { mode?: string } | undefined)?.mode ?? 'available')}
      </p>
      {readOnly ? null : (
        <Button
          type="button"
          onClick={() =>
            void adminApi
              .setAvailability({ mode: 'busy_detailing' })
              .then(() => availability.refetch())
          }
        >
          Busy Detailing
        </Button>
      )}
      <p>
        Busy Detailing keeps accepting requests. It quotes, acknowledges, and alerts. It never
        confirms an appointment by itself.
      </p>
    </div>
  );
}

function Requests() {
  const query = useQuery({
    queryKey: ['requests'],
    queryFn: async () => (await adminApi.requests()).data,
    refetchInterval: 30000,
  });
  const items =
    (
      query.data as
        | {
            items?: {
              request_id: string;
              request_reference: string;
              customer_name: string;
              status: string;
              quoted_total_cents: number | null;
            }[];
          }
        | undefined
    )?.items ?? [];
  return (
    <div>
      <h1>Incoming Requests</h1>
      <ul className="request-list">
        {items.map((item) => (
          <li className="request-row" key={item.request_id}>
            <Link to={`/requests/${item.request_id}`}>
              {item.request_reference} {item.customer_name}
            </Link>
            <span> Requested</span>
            {item.quoted_total_cents !== null ? (
              <MoneyText cents={item.quoted_total_cents} />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RequestDetail({ readOnly }: { readOnly: boolean }) {
  const { requestId = '' } = useParams();
  const query = useQuery({
    queryKey: ['request', requestId],
    queryFn: async () => (await adminApi.request(requestId)).data,
  });
  const feasibility = useQuery({
    queryKey: ['feasibility', requestId],
    queryFn: async () =>
      (await adminApi.feasibility(requestId)).data as {
        estimated_gross_revenue_cents?: number;
        statutory_subtotal_cents?: number;
        travel_admin_subtotal_cents?: number;
        round_trip_miles_x100?: number | null;
        estimated_travel_minutes?: number | null;
        expected_duration_minutes?: number | null;
        total_time_commitment_minutes?: number | null;
        departure?: { label?: string };
        private_value_target_cents?: number | null;
        meets_value_target?: boolean | null;
      },
  });
  const detail = query.data as
    | {
        summary?: { status?: string; request_reference?: string };
        quote?: {
          accepted_version_id?: string | null;
          versions?: {
            line_items: [];
            subtotals: {
              subtotal_statutory_cents: number;
              subtotal_electronic_cents: number;
              subtotal_travel_coordination_cents: number;
              subtotal_optional_services_cents: number;
              subtotal_discounts_cents: number;
            };
            total_cents: number;
            is_provisional: boolean;
          }[];
        };
        allowed_actions?: string[];
        conflicts?: unknown[];
        intake?: { document_description?: string };
      }
    | undefined;
  if (!detail) return <p>Loading</p>;
  const version = detail.quote?.versions?.[0];
  async function act(body: {
    action: 'confirm' | 'decline' | 'request_info' | 'propose';
    quote_version_id?: string;
    confirmed_start_at?: string;
    reason?: string;
    message?: string;
    kind?: 'time';
  }) {
    const key = idempotencyKey(`${requestId}-${body.action}`, body);
    if (body.action === 'confirm' && body.quote_version_id && body.confirmed_start_at) {
      await adminApi.action(
        requestId,
        {
          action: 'confirm',
          quote_version_id: body.quote_version_id,
          confirmed_start_at: body.confirmed_start_at,
          conflict_override_reason: detail?.conflicts?.length ? 'Owner override' : undefined,
        },
        key,
      );
    } else if (body.action === 'decline') {
      await adminApi.action(
        requestId,
        { action: 'decline', reason: body.reason ?? 'Unavailable' },
        key,
      );
    } else if (body.action === 'request_info') {
      await adminApi.action(
        requestId,
        {
          action: 'request_info',
          message: body.message ?? 'Please send the document description.',
        },
        key,
      );
    } else if (body.action === 'propose') {
      await adminApi.action(
        requestId,
        { action: 'propose', kind: 'time', proposed_start_at: new Date().toISOString() },
        key,
      );
    }
    await query.refetch();
  }
  const panel = feasibility.data;
  return (
    <div>
      <h1>Request {detail.summary?.request_reference}</h1>
      <p>Document: {detail.intake?.document_description}</p>
      {version ? (
        <QuoteLineItems
          lineItems={version.line_items}
          subtotals={version.subtotals}
          totalCents={version.total_cents}
          isProvisional={version.is_provisional}
        />
      ) : null}
      <section className="admin-card" aria-label="Business feasibility">
        <h2>Business feasibility</h2>
        <p>Internal decision aid only</p>
        {panel?.estimated_gross_revenue_cents !== undefined ? (
          <p>
            Gross <MoneyText cents={panel.estimated_gross_revenue_cents} />
          </p>
        ) : null}
        {panel?.statutory_subtotal_cents !== undefined ? (
          <p>
            Statutory <MoneyText cents={panel.statutory_subtotal_cents} />
          </p>
        ) : null}
        {panel?.travel_admin_subtotal_cents !== undefined ? (
          <p>
            Travel and admin <MoneyText cents={panel.travel_admin_subtotal_cents} />
          </p>
        ) : null}
        {panel?.round_trip_miles_x100 != null ? (
          <p>Round trip {formatMiles(panel.round_trip_miles_x100)}</p>
        ) : null}
        <p>Travel minutes {panel?.estimated_travel_minutes ?? '—'}</p>
        <p>Expected duration {panel?.expected_duration_minutes ?? '—'}</p>
        <p>Total time {panel?.total_time_commitment_minutes ?? '—'}</p>
        <p>Departure {panel?.departure?.label}</p>
        <p>
          Value target{' '}
          {panel?.private_value_target_cents != null ? (
            <MoneyText cents={panel.private_value_target_cents} />
          ) : (
            '—'
          )}
          . Meets target: {String(panel?.meets_value_target)}
        </p>
      </section>
      {readOnly ? null : (
        <div className="action-row">
          {detail.allowed_actions?.includes('confirm') ? (
            <Button
              type="button"
              onClick={() =>
                void act({
                  action: 'confirm',
                  quote_version_id: detail.quote?.accepted_version_id ?? undefined,
                  confirmed_start_at: new Date().toISOString(),
                })
              }
            >
              Confirm
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => void act({ action: 'decline', reason: 'Unavailable' })}
          >
            Decline
          </Button>
          <Button type="button" onClick={() => void act({ action: 'propose' })}>
            Propose another time
          </Button>
          <Button
            type="button"
            onClick={() =>
              void act({ action: 'request_info', message: 'Please send the signer count.' })
            }
          >
            Request info
          </Button>
          <Button
            type="button"
            onClick={() => void adminApi.portalLink(requestId, { revoke_existing: false })}
          >
            Copy portal link
          </Button>
          <Button
            type="button"
            onClick={() =>
              void adminApi.resendAcknowledgment(
                requestId,
                idempotencyKey(`resend-${requestId}`, {}),
              )
            }
          >
            Resend acknowledgment
          </Button>
          <Button
            type="button"
            onClick={() => void adminApi.checklist(requestId, { group_signing: true })}
          >
            Save group checklist
          </Button>
          <Button
            type="button"
            onClick={() => void adminApi.outcome(requestId, { waiting_minutes: 0 })}
          >
            Save logistics outcome
          </Button>
          <p>
            The outcome records arrival and waiting logistics only. It is not a notarial journal.
          </p>
        </div>
      )}
    </div>
  );
}

function Calendar() {
  const query = useQuery({
    queryKey: ['calendar'],
    queryFn: async () =>
      (await adminApi.calendar('2026-11-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')).data as {
        conflicts?: { request_id: string }[];
      },
  });
  return (
    <div>
      <h1>Calendar</h1>
      <ul>
        {(query.data?.conflicts ?? []).map((conflict) => (
          <li key={conflict.request_id} data-conflict="true">
            Conflict {conflict.request_id}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Quotes({ readOnly }: { readOnly: boolean }) {
  return (
    <div>
      <h1>Quotes</h1>
      {readOnly ? null : (
        <Button
          type="button"
          onClick={() =>
            void adminApi.previewRevision('01ARZ3NDEKTSV4RRFFQ69G5FAW', {
              revision_reason: 'Waive coordination fee',
              adjustments: [],
            } as never)
          }
        >
          Preview decrease
        </Button>
      )}
      <p>Reduction: the customer will be notified, no acceptance needed.</p>
    </div>
  );
}

function Payments({ readOnly }: { readOnly: boolean }) {
  return (
    <div>
      <h1>Payments</h1>
      {readOnly ? null : <Field label="Amount" name="amount" />}
      <p>No card number is collected. Record the method the customer already used.</p>
    </div>
  );
}

function Pricing({ readOnly }: { readOnly: boolean }) {
  const query = useQuery({
    queryKey: ['pricing'],
    queryFn: async () => (await adminApi.pricing()).data,
  });
  return (
    <div>
      <h1>Pricing Settings</h1>
      <p>Changes affect new quotes only. Accepted quotes keep their snapshot.</p>
      <pre>{JSON.stringify(query.data)}</pre>
      {readOnly ? null : <Button type="button">Save draft</Button>}
    </div>
  );
}

function Settings({ readOnly }: { readOnly: boolean }) {
  const methods = useQuery({
    queryKey: ['methods'],
    queryFn: async () =>
      (await adminApi.paymentMethods()).data as {
        methods?: { label: string; payee_handle: string | null; instructions: string | null }[];
      },
  });
  const qr = useQuery({
    queryKey: ['qr'],
    queryFn: async () =>
      (await adminApi.qrCodes()).data as unknown as { items?: { id: string; code: string }[] },
  });
  const backups = useQuery({
    queryKey: ['backups'],
    queryFn: async () => (await adminApi.backups()).data,
  });
  return (
    <div>
      <h1>Business Settings</h1>
      <h2>Payment methods</h2>
      <ul>
        {(methods.data?.methods ?? []).map((method) => (
          <li key={method.label}>{method.label}</li>
        ))}
      </ul>
      <h2>QR signs</h2>
      {(qr.data?.items ?? []).map((item) => (
        <p key={item.id}>
          <CopyField label="Stable URL" value={`https://book.centralpanotary.com/q/${item.code}`} />
          <a href={`/api/admin/qr-codes/${item.id}/sign.pdf`}>Download printable sign</a>
        </p>
      ))}
      <h2>Alarms</h2>
      {readOnly ? null : (
        <Button type="button" onClick={() => void adminApi.saveAlarm({ asap_only: true })}>
          ASAP-only alarms
        </Button>
      )}
      <h2>Exports and backups</h2>
      {readOnly ? null : (
        <Button type="button" onClick={() => void adminApi.exports()}>
          Request export
        </Button>
      )}
      <pre>{JSON.stringify(backups.data)}</pre>
      <Routes>
        <Route path="payment-methods" element={null} />
      </Routes>
    </div>
  );
}

export function AdminGate() {
  return <AdminApp />;
}

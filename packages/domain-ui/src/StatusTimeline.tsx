const STATUSES = [
  'new_request',
  'awaiting_admin_review',
  'more_info_needed',
  'quote_accepted',
  'quote_revision_required',
  'revised_quote_sent',
  'awaiting_customer_acceptance',
  'awaiting_final_confirmation',
  'confirmed',
  'in_progress',
  'completed',
  'incomplete',
  'declined',
  'canceled',
  'no_show',
] as const;

export type RequestStatus = (typeof STATUSES)[number];

const LABELS: Record<RequestStatus, string> = {
  new_request: 'New Request',
  awaiting_admin_review: 'Awaiting Administrator Review',
  more_info_needed: 'More Information Needed',
  quote_accepted: 'Quote Accepted',
  quote_revision_required: 'Quote Revision Required',
  revised_quote_sent: 'Revised Quote Sent',
  awaiting_customer_acceptance: 'Awaiting Customer Acceptance',
  awaiting_final_confirmation: 'Awaiting Final Confirmation',
  confirmed: 'Final administrator approval',
  in_progress: 'In Progress',
  completed: 'Completed',
  incomplete: 'Incomplete',
  declined: 'Declined',
  canceled: 'Canceled',
  no_show: 'No-Show',
};

export function StatusTimeline({
  current,
  statusLabel,
  requestedTimeLabel,
}: {
  current: RequestStatus;
  statusLabel: string;
  requestedTimeLabel: string;
}) {
  return (
    <ol>
      {STATUSES.map((status) => (
        <li key={status} aria-current={status === current ? 'step' : undefined}>
          <span className="cpn-badge">
            {status === current
              ? statusLabel
              : status === 'confirmed' && current !== 'confirmed'
                ? LABELS.confirmed
                : LABELS[status]}
          </span>
        </li>
      ))}
      <li>Requested time: {requestedTimeLabel}</li>
    </ol>
  );
}

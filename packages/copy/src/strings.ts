/** Customer-facing strings. Wording follows Requirements v1.2 §§2.3, 4.1, and 4.2. */

export const HOME = {
  headline: 'Notary Services on Your Schedule.',
  subhead: 'At your location. At your convenience.',
  supporting:
    'Central PA Notary LLC provides convenient mobile, in-person, and remote online notary services throughout Central Pennsylvania. Same-day, evening, weekend, and urgent appointments are available by request. All appointments require confirmation.',
} as const;

export const SERVICES = {
  mobile: 'Mobile Notary — We Come to You.',
  public_meetup: 'Local Public Meetup.',
  ultimate_detailing: 'Ultimate Detailing & Tint — W Plank Rd.',
  ron: 'Remote Online Notarization.',
} as const;

export const SERVICE_ORDER = ['mobile', 'public_meetup', 'ultimate_detailing', 'ron'] as const;

export const TIME_OPTIONS = {
  asap: 'ASAP — Earliest Available.',
  already_here: "I'm Already at the Requested Location.",
  later_today: 'Later Today.',
  future: 'Future Date and Time.',
} as const;

export const REQUESTED_TIME_NOTICE = 'Requested times are not confirmed availability.';

export const ROLES = {
  signer: 'Signer.',
  organizer: 'Appointment organizer.',
  business_representative: 'Business representative.',
  other_authorized: 'Other authorized requester.',
} as const;

export const REQUEST_RECEIVED = {
  title: 'Request received',
  notConfirmed: 'This is not a confirmed appointment.',
  saveLink: "Save this link. You'll use it to check your request.",
  emailed: "We've also emailed this link.",
} as const;

export const QR = {
  unknown: "We didn't recognize that sign link. Choose a service below.",
  inactive: "Requests for this meeting location aren't being taken right now.",
  byAppointmentOnly: 'By appointment only',
} as const;

export const ESTIMATE = {
  preliminary: 'Estimate (preliminary)',
  knownSoFar: 'Known charges so far (provisional)',
  untilReviewed: 'Estimate (preliminary) until the appointment and scope are reviewed.',
} as const;

export const PORTAL = {
  acceptanceRecorded:
    'Thanks, your acceptance is recorded. The administrator still has to confirm your appointment.',
  decreaseNotice: 'No action needed.',
  changePending: 'The administrator decides, and nothing changes until then.',
} as const;

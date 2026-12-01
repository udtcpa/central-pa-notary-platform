/** Verbatim disclosures. Byte-for-byte with Requirements v1.2 and the foundation prompt. */

export const NON_ATTORNEY_DISCLAIMER =
  'I am not an attorney licensed to practice law in this Commonwealth. I am not allowed to draft legal records, give advice on legal matters, including immigration, or charge a fee for those activities.';

export const APPOINTMENT_ONLY_DISCLOSURE =
  'Central PA Notary LLC is a mobile, in-person, and remote online appointment-only notary service. Our registered business address is not a public walk-in location. All appointments are subject to confirmation.';

export const ULTIMATE_DETAILING_DISCLOSURE =
  'This is not a public walk-in notary office or PennDOT Agent Service location.';

/** Shown with the Ultimate Detailing sign. Shop hours are never displayed. */
export const SHOP_PRESENCE_NOTICE =
  'Being at the shop does not guarantee service. Every appointment requires confirmation.';

export const DISCLOSURES = {
  non_attorney: NON_ATTORNEY_DISCLAIMER,
  appointment_only: APPOINTMENT_ONLY_DISCLOSURE,
  ultimate_detailing: ULTIMATE_DETAILING_DISCLOSURE,
} as const;

export type DisclosureVariant = keyof typeof DISCLOSURES;

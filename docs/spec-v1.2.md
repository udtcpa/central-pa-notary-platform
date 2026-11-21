# CENTRAL PA NOTARY LLC

## Scheduling, Dispatch & Client Management Platform

### Complete Developer Requirements — Version 1.2

**Business:** Central PA Notary LLC
**Website:** centralpanotary.com
**Registered Business Address:** 2223 2nd Ave, Altoona, PA 16602
**Phone:** 814-327-9863
**Pennsylvania Notary Commission:** #1437406

**Project Type:** Custom web application with private Android companion app
**Primary Goal:** Premium mobile, in-person, and remote online notary scheduling, automated quotations, appointment management, customer communication, invoicing, and dispatch alerts
**Operating Cost Target:** $0 in mandatory monthly software subscriptions

---

# 1. PROJECT OVERVIEW

Central PA Notary LLC needs a custom, modern, secure scheduling and client-management platform designed specifically for an appointment-only notary business.

The system must include:

1. A public, mobile-friendly appointment-request website with instant automated quotations.
2. A secure, desktop-first administrative web application.
3. A customer portal for quotations, agreements, messages, invoices, and receipts.
4. A private Android companion application with loud incoming appointment-request alarms.
5. A centralized database containing customers, appointments, quotations, communications, financial records, and administrative activity.

The platform must be:

- Easy to use.
- Easy to maintain.
- Fast and responsive.
- Reliable.
- Secure.
- Professional.
- Affordable to operate.
- Fully configurable without requiring developers for routine business changes.

The administrator primarily works from a desktop computer for printing, invoicing, scheduling, customer management, and reviewing documents.

The entire administrative application must also remain usable from mobile devices.

---

# 2. BUSINESS MODEL & POSITIONING

## 2.1 Premium Mobile and On-Demand Notary Services

Central PA Notary LLC operates primarily as a premium mobile, in-person, and remote online appointment-only notary service.

The business is not a traditional high-volume, walk-in notary counter.

Its primary value is customer convenience, availability, flexibility, and individually arranged appointments.

Services include:

- Mobile notarizations at customer-selected locations.
- Convenient public-location meetups.
- Specially arranged appointments at Ultimate Detailing & Tint.
- Remote online notarization.
- Same-day and urgent appointment requests.
- Evening, weekend, and holiday appointments by arrangement.
- Individualized appointment coordination.
- Business and group signings.

Customers should be encouraged to choose the service that best fits their needs.

**Mobile Notary — We Come to You** should be the primary advertised service.

Public meetups, Ultimate Detailing appointments, and remote online notarization should remain clearly available as alternative service options.

## 2.2 Business Priorities

The application should support profitable, worthwhile appointments rather than attempt to maximize the volume of inexpensive counter notarizations.

Before confirming appointments, the administrator should be able to evaluate:

- Estimated revenue.
- Travel distance.
- Estimated driving time.
- Appointment duration.
- Administrative work required.
- Existing professional commitments.
- Scheduling conflicts.
- Number of signers and documents.
- Special requirements.
- Overall practicality.

Private business profitability targets must not automatically increase Pennsylvania's regulated notarial fees.

## 2.3 Customer-Facing Brand Positioning

Suggested homepage headline:

**Notary Services on Your Schedule.**
*At your location. At your convenience.*

Suggested supporting text:

Central PA Notary LLC provides convenient mobile, in-person, and remote online notary services throughout Central Pennsylvania.

Same-day, evening, weekend, and urgent appointments are available by request.

All appointments require confirmation.

The website should emphasize professionalism, convenience, clear pricing, and responsive customer service.

---

# 3. APPLICATION STRUCTURE

## 3.1 Public Booking Website

**Suggested URL:** book.centralpanotary.com

The public website must allow customers to:

- Request appointments without creating accounts.
- Choose a service type.
- Select appointment locations.
- Request ASAP or future service.
- Enter document and signer information.
- Receive automated itemized quotes.
- Accept applicable quotations and fee agreements.
- Submit requests.
- Receive immediate request acknowledgments.
- Communicate with the administrator.
- Review revised quotes.
- Receive appointment confirmations.
- View invoices and receipts.
- Request rescheduling or cancellation.

The interface must be optimized for phones.

Simple requests should be completable in approximately one minute.

## 3.2 Administrative Web Application

**Suggested URL:** app.centralpanotary.com

The administrator must have access to a secure dashboard with:

- Incoming requests.
- Calendar and scheduling.
- Availability controls.
- Customer profiles.
- Automated quotes and manual quote adjustments.
- Appointment management.
- Messaging.
- Invoices.
- Receipts.
- Payment records.
- Printing.
- Reports.
- Pricing settings.
- Location settings.
- Android alarm settings.
- Business configuration.

The desktop interface should provide a full working environment with searchable tables, filters, document previews, and editing tools.

The mobile interface must retain essential administrative functionality.

## 3.3 Customer Portal

Each customer should receive secure access to the relevant appointment information without needing a traditional account.

Customers must be able to:

- View appointment status.
- Review quotes.
- Accept agreements.
- Review revised quotes.
- Send and receive messages.
- View invoices.
- Access available payment options.
- Download receipts.
- Review appointment instructions.
- Request changes.

Access should use secure, appropriately expiring links or equivalent authentication.

## 3.4 Android Companion Application

A small native Android application will provide audible incoming request alarms and convenient request access.

It is not intended to duplicate the entire administrative website.

Its primary purpose is ensuring the administrator notices new requests, especially urgent ones, while working elsewhere.

---

# 4. CUSTOMER BOOKING EXPERIENCE

## 4.1 Primary Customer Workflow

The application must follow this sequence:

**Step 1 — Select Service**

Customer chooses:

- Mobile Notary — We Come to You.
- Local Public Meetup.
- Ultimate Detailing & Tint — W Plank Rd.
- Remote Online Notarization.

**Step 2 — Select Appointment Time**

Options:

- ASAP — Earliest Available.
- I'm Already at the Requested Location.
- Later Today.
- Future Date and Time.

The interface must state that requested times are not confirmed availability.

**Step 3 — Enter Appointment Details**

Collect the information needed to calculate an accurate estimate.

**Step 4 — Instant Automated Quote**

The system automatically calculates an itemized quotation based on the customer's selections and current pricing settings.

The customer can review the total before submitting the request.

Changing services or quantities must immediately recalculate the estimate.

**Step 5 — Quote Acceptance**

The customer reviews and electronically accepts the applicable estimate and fee agreement.

If information is uncertain, the system must identify the quote as provisional and explain that the price may require review.

**Step 6 — Submit Request**

The customer submits the appointment request.

The system saves it, assigns a unique ID, and immediately acknowledges receipt.

**Step 7 — Administrator Review**

The administrator receives the request and reviews availability, appointment details, and calculated pricing.

**Step 8 — Confirmation or Revision**

The administrator may:

- Confirm the appointment.
- Propose another time.
- Propose another location.
- Send a revised quote.
- Request additional information.
- Decline the request.

**Step 9 — Final Appointment Confirmation**

The appointment is confirmed only after the administrator explicitly approves it.

If the quote changes materially, the customer must accept the revised amount before final confirmation.

**Critical Requirement: Automated quote acceptance must never automatically confirm an appointment.**

## 4.2 Basic Customer Information

Collect:

- Full legal name.
- Mobile telephone number.
- Email address.
- Requester role.
- Service type.
- Appointment date and time.
- Location, if applicable.
- Document description.
- Number of expected signers.

Requester roles:

- Signer.
- Appointment organizer.
- Business representative.
- Other authorized requester.

## 4.3 Progressive Intake

Only ask additional questions when relevant.

Possible fields:

- Number of documents.
- Number of notarial acts.
- Number of signatures.
- Number of certificates.
- Number of signers.
- Additional individuals on an acknowledgment certificate.
- Witness requirements.
- Printing requirements.
- Scanning requirements.
- Shipping requirements.
- Signer readiness.
- Special instructions.
- Building access or parking details.

Allow customers to select **Not Sure** for unfamiliar notarial terminology.

The system must not invent quantities when the customer cannot identify the necessary act.

Use a provisional quote and flag uncertain requests for administrator review.

## 4.4 Ease of Use

The customer should not need to understand notarial terminology to request an appointment.

Use plain-language explanations where possible.

Examples:

- "How many people need to sign?"
- "How many documents do you have?"
- "Do you need anything printed?"
- "Do you know what type of notarization is required?"

Provide additional information only when requested.

Complex group appointments may take longer than the one-minute target.

---

# 5. SERVICE LOCATIONS & PRICING

All service pricing must be configurable through the administrator dashboard.

The automated quote engine must calculate charges based on the selected service type, entered quantities, and applicable rates.

Pennsylvania statutory notarial fees must always be displayed separately from additional service charges.

## 5.1 MOBILE NOTARY — CUSTOMER'S LOCATION

**Primary Service Offering**

Customers can request service at an appropriate location of their choice, including:

- Residence.
- Workplace.
- Hospital.
- Nursing home.
- Hotel.
- Business.
- Other suitable location.

### Travel Pricing

**Base Travel Fee: $45.00**

**Mileage Rate: $0.76 per round-trip driving mile**

Formula:

**Travel Fee = $45.00 + (Round-Trip Driving Miles × $0.76)**

The mileage rate applies to the entire round trip.

The standard departure reference is the administrator's private home base in Altoona.

The administrator must be able to change the origin when actual travel circumstances differ.

The customer's own location uses mobile pricing even when very close to the notary.

Do not automatically convert residential or custom-location appointments to public-meetup pricing.

### Developer Requirements

- Customer enters an address using Google Maps search.
- System validates and resolves the destination.
- Routes API calculates driving mileage.
- System calculates round-trip mileage automatically.
- Travel charge appears instantly in the quote.
- Applicable statutory fees are added separately.
- Printing and additional services are calculated separately.
- Administrator can adjust the route origin.
- Administrator can edit or waive permissible travel charges.
- Customer cannot see the private departure address or private location settings.
- If the mapping service is unavailable, clearly mark the travel portion as pending manual quotation rather than inventing mileage.

## 5.2 LOCAL PUBLIC MEETUP

Customers may request a meeting at a suitable public location.

The platform must integrate Google Maps Places search.

Examples:

- Coffee shops.
- Gas stations.
- Public commercial locations.
- Other mutually suitable public meeting places.

Do not restrict customers to a predefined list of establishments.

The administrator must approve the final location.

### Public Meetup Travel Pricing

| Round-Trip Driving Distance |                         Travel Fee |
| --------------------------- | ---------------------------------: |
| 0–3.3 miles                 |                             $20.00 |
| Over 3.3–6.6 miles          |                             $30.00 |
| Over 6.6–9.9 miles          |                             $40.00 |
| Over 9.9 miles              | $45.00 + $0.76 per round-trip mile |

For travel exceeding 9.9 miles, the $0.76 rate applies to **all** round-trip miles.

Use actual driving distance, not straight-line distance.

### Administrator Controls

The private route origin must be selectable from:

- Registered home base.
- Ultimate Detailing & Tint.
- Another temporary departure point.

The estimated route and price should be visible before the customer submits the request.

The administrator must be able to revise the quote if actual travel conditions or appointment arrangements require changes.

## 5.3 ULTIMATE DETAILING & TINT — W PLANK RD (BY APPOINTMENT ONLY)

**Meeting Location:** 220 W Plank Rd, Altoona, PA
**Special Appointment Coordination Fee:** $20.00 (configurable)

### Service Description

Central PA Notary LLC offers convenient in-person notarizations at Ultimate Detailing & Tint, including appointments for customers already visiting the location for automotive services.

The notary typically works at this location Monday–Saturday, 9 AM–5 PM, performing other professional duties.

These hours do not guarantee notary availability.

Same-day, ASAP, and advance appointment requests are welcome.

Every appointment requires individual review and explicit confirmation.

**This is not a public walk-in notary office or PennDOT Agent Service location.**

### Fast QR Code Booking

Customers already at Ultimate Detailing should be able to submit a request quickly.

The process must be:

1. Scan a QR code at the shop counter.
2. Open the mobile-friendly request form with Ultimate Detailing already selected.
3. Choose ASAP, Already Here, or a future appointment.
4. Enter contact information and document details.
5. Receive an instantly calculated, itemized quote.
6. Review and accept the quoted fees and agreement.
7. Submit the request in approximately one minute.
8. Receive an immediate request acknowledgment.
9. Wait for administrator review and confirmation.
10. Review and accept a revised quote if the administrator changes the amount.

The QR code should use a stable URL that the administrator can continue using even if the website is updated.

The administrator must be able to generate and download a printable QR code sign.

### Automated Pricing Requirements

- Automatically include the **$20 Special Appointment Coordination Fee** in estimates for this meeting location.
- Calculate applicable Pennsylvania statutory notarial fees separately.
- Automatically calculate printing at **$0.25 per printed page per copy**.
- Include other selected, applicable services.
- Display an itemized quote with subtotals and a total before submission.
- Generate the initial quotation automatically without requiring administrator intervention.
- Recalculate the quote whenever quantities or selected services change.
- Clearly identify estimates as preliminary until the appointment and scope are reviewed.
- Obtain customer acceptance of the disclosed fee agreement.
- Save the accepted quotation and agreement for the administrator.

### Pricing Administration

The $20 coordination fee must be managed through a pricing settings interface.

The administrator must be able to:

- Change the default amount globally without editing code.
- Increase or decrease the configured rate for future quotes, subject to applicable law.
- Reduce the amount for an individual appointment.
- Waive the charge entirely.
- Adjust the quote before confirmation.
- Record the administrative service involved.
- Send a revised quotation for customer acceptance.

Changing the global fee must affect new quotations without silently changing previously accepted quotations.

The default $20 amount must not be hardcoded.

The automatically quoted charge must remain subject to final review and must not be collected for services that are not performed or otherwise properly chargeable.

### Availability & Request Controls

The application must:

- Allow ASAP, same-day, and future appointment requests.
- Allow customers already at the shop to submit requests.
- Allow the administrator to indicate when actively busy and unable to step away.
- Continue receiving appointment requests while the administrator is busy.
- Avoid presenting Monday–Saturday, 9 AM–5 PM as guaranteed notary availability.
- Clearly explain that physical presence at the shop does not guarantee service.
- Allow the administrator to approve, reschedule, counteroffer, or decline requests.
- Require explicit final administrator confirmation.
- Never automatically confirm an appointment.

### Location Classification

Ultimate Detailing & Tint must be configured as a **special-request meeting location**.

It must not be represented as:

- Central PA Notary LLC's registered office.
- Headquarters.
- Pennsylvania notary office-of-record.
- Continuously staffed walk-in notary location.
- PennDOT Agent Service location.

Central PA Notary LLC's registered business address and Pennsylvania notary office-of-record address remain:

**2223 2nd Ave, Altoona, PA 16602**

The registered residential address is not a public walk-in notary location.

Central PA Notary LLC operates primarily as a mobile, in-person, and remote online appointment-only notary service.

**Important:** Additional administrative charges must be reasonable, customary, related to actual services provided, and properly disclosed under Pennsylvania law.

## 5.4 REMOTE ONLINE NOTARIZATION (RON)

The system must support remote online notarization appointments.

The quotation engine should collect:

- Number of signers.
- Number of documents.
- Number of notarial acts.
- Type of notarial acts.
- Number of certificates.
- Applicable electronic notarial charges.
- Additional signer or identity-verification requirements.
- Platform-specific costs, when applicable.

### RON Pricing

Pennsylvania permits an additional fee of up to $20 for qualifying electronic notarial acts.

For example, a qualifying act with a $5 statutory fee could total $25 in regulated notarial charges.

The system must not assume that every transaction involves one signer, one document, and one act.

RON estimates should be automatically calculated whenever the relevant quantities and rates are known.

When third-party platform charges or act details cannot be determined, display the known subtotal and clearly identify any additional amount as pending review.

The administrator must be able to revise and approve the final quotation.

---

# 6. PENNSYLVANIA STATUTORY FEE CALCULATOR

The application must calculate Pennsylvania statutory notarial charges using the applicable fee schedule.

### Fee Schedule

| Notarial Act                                                  |          Maximum Fee |
| ------------------------------------------------------------- | -------------------: |
| Acknowledgment — first individual in certificate              |                $5.00 |
| Each additional individual in same acknowledgment certificate |                $2.00 |
| Administering oath or affirmation                             | $5.00 per individual |
| Verification on oath or affirmation                           | $5.00 per individual |
| Witnessing or attesting signature                             |  $5.00 per signature |
| Certifying or attesting copy or deposition                    |       $5.00 per copy |
| Protest of negotiable instrument                              |       $3.00 per page |
| Additional qualifying electronic notarial fee                 | Up to $20.00 per act |

### Calculation Requirements

The system must distinguish among:

- Documents.
- Signers.
- Notarial acts.
- Certificates.
- Signatures.
- Additional individuals on an acknowledgment certificate.
- Electronic notarial acts.
- Witnesses.

Do not assume one document equals one notarial act.

Do not automatically charge $5 per document without identifying the actual notarization requirements.

If a customer is unsure which act is required, the system should mark the quote as provisional and flag it for administrator review.

### Legal Safeguards

- Enforce statutory maximums on the server.
- Allow discounts and waivers.
- Support legally required no-charge acts.
- Do not permit administrators to exceed statutory limits.
- Distinguish additional administrative fees from statutory fees.
- Update calculations automatically when quantities change.
- Preserve the fee schedule version associated with each quote.

---

# 7. ADDITIONAL SERVICES

## 7.1 Printing

**Rate:** $0.25 per printed page per copy.

Formula:

**Printing Charge = Page Count × Number of Copies × $0.25**

Customer selections:

- No printing needed.
- One copy.
- Two copies.
- Custom number of copies.

The quotation must recalculate automatically.

## 7.2 High-Resolution Scanning & Email

**Proposed Rate:** $10.00 per scanning package.

Customers may request electronic scanning and delivery of completed documents.

The system must:

- Allow customers to select scanning.
- Automatically include the configured price.
- Allow administrator adjustments.
- Record whether the service was actually completed.

## 7.3 Shipping

Customers may request document shipping.

Collect:

- Destination.
- Preferred carrier.
- Preferred service level.
- Any special shipping instructions.

Shipping charges should remain pending until an actual carrier rate can be determined.

The administrator can enter the amount and send a revised quote.

Do not invent shipping prices.

Support tracking numbers and shipment records.

## 7.4 Waiting Time

**Proposed Policy:** First 10 minutes included; $1.00 per minute afterward when applicable.

The administrator must be able to record:

- Arrival time.
- Waiting start time.
- Time the customer or signers became ready.
- Appointment start time.
- Waiting duration.
- Reason for the delay.

Waiting-time charges must be individually reviewed, supported by actual circumstances, and appropriately disclosed.

The system must allow waiting-time tracking even when no fee is charged.

## 7.5 Additional Administrative Services

Support individually quoted administrative services for complex appointments.

Do not assume a fixed administrative charge for every attendee.

All charges must be itemized, based on actual services, and subject to applicable Pennsylvania requirements.

---

# 8. COMPLEX APPOINTMENTS & GROUP SIGNINGS

The application must handle appointments involving multiple documents, signers, or organizers.

The system must distinguish between:

- Customer requesting the appointment.
- Person responsible for payment.
- Appointment organizer.
- Actual intended signers.
- Total attendees.
- Witnesses.
- Documents.
- Notarial acts.
- Certificates.
- Required signatures.

### Additional Review Triggers

Automatically flag appointments when:

- More than three signers are expected.
- The appointment is described as a group signing.
- Many attendees are expected.
- Document requirements are unclear.
- The payer is unidentified.
- Signer readiness is uncertain.
- Witness arrangements are incomplete.
- The number of acts cannot be reliably calculated.

Customers should still receive an immediate preliminary quote for known charges.

Do not invent charges for unknown acts.

The administrator must be able to request additional details and issue a revised quote.

### Group Appointment Checklist

Provide an internal checklist covering:

- Confirmed number of signers.
- Total documents.
- Number of notarizations.
- Witness requirements.
- Signer identification readiness.
- Expected appointment duration.
- Meeting logistics.
- Responsible paying party.
- Accepted quotation.

Allow the administrator to pause or mark an appointment incomplete when circumstances prevent the requested notarization.

Never charge statutory notarial fees for acts that were not performed.

---

# 9. APPOINTMENT REQUEST & QUOTATION WORKFLOW

The full system must consistently distinguish:

**Automated Quote → Customer Acceptance → Request Submitted → Administrator Review → Final Appointment Confirmation**

## 9.1 Automated Initial Quote

The customer receives an automated, itemized quote before submitting their request.

The quote engine uses:

- Service category.
- Selected location.
- Calculated mileage.
- Notarial act types and quantities.
- Number of signers.
- Printing and copy quantities.
- Selected optional services.
- Current business pricing settings.

The system must identify any unavailable or uncertain price component.

Customers must not be presented with a falsely precise final total when required quantities or charges are missing.

## 9.2 Submission

After reviewing and accepting the applicable estimate and agreement, the customer submits the request.

The system must:

- Save the appointment request.
- Assign a unique request ID.
- Save the quoted prices and quantities.
- Save the accepted agreement.
- Record the acceptance timestamp.
- Display a request-received confirmation.
- Notify the administrator.
- Trigger the configured Android alarm.

## 9.3 Administrative Review

The administrator reviews:

- Customer information.
- Documents and requested acts.
- Meeting location.
- Appointment timing.
- Travel requirements.
- Current work commitments.
- Automatically calculated estimate.
- Customer fee acceptance.

The administrator can confirm, revise, decline, or counteroffer.

## 9.4 Revised Quotes

If quantities, services, fees, or other material conditions change:

- Preserve the original quotation.
- Create a new version.
- Display what changed.
- Recalculate the total.
- Send the revised quotation to the customer.
- Obtain renewed customer acceptance when required.
- Preserve the previous agreement and acceptance records.

## 9.5 Final Confirmation

Only the administrator can finalize an appointment.

The customer must receive a distinct appointment confirmation that includes:

- Confirmed date and time.
- Confirmed meeting location or RON instructions.
- Appointment reference number.
- Contact information.
- Relevant instructions.
- Agreed charges or link to the accepted quote.

## 9.6 Appointment Statuses

Support:

- New Request.
- Awaiting Administrator Review.
- More Information Needed.
- Quote Accepted.
- Quote Revision Required.
- Revised Quote Sent.
- Awaiting Customer Acceptance.
- Awaiting Final Confirmation.
- Confirmed.
- In Progress.
- Completed.
- Incomplete.
- Declined.
- Canceled.
- No-Show.

All changes must be timestamped and recorded in an audit history.

---

# 10. PRIVATE ADMINISTRATIVE DASHBOARD

The application must be desktop-first and fully functional on mobile devices.

## 10.1 Main Navigation

Suggested sections:

- Overview.
- Incoming Requests.
- Calendar.
- Quotes.
- Customers.
- Messages.
- Invoices.
- Payments.
- Receipts.
- Reports.
- Pricing Settings.
- Business Settings.

## 10.2 Incoming Request List

Display:

- Request ID.
- Customer name.
- Service type.
- Requested appointment date and time.
- Meeting location.
- Signer count.
- Automated quoted total.
- Quote acceptance status.
- Request urgency.
- Current appointment status.
- Time received.

Support searching, sorting, and filtering.

## 10.3 Appointment Detail View

Display:

- Customer contact information.
- Request details.
- Document descriptions.
- Signer information.
- Location and route.
- Itemized automated quote.
- Fee agreement.
- Accepted quote version.
- Customer messages.
- Internal notes.
- Appointment history.
- Administrative actions.

## 10.4 Business Feasibility Panel

For each incoming request, privately display:

- Estimated gross revenue.
- Statutory fee subtotal.
- Travel and administrative fee subtotal.
- Round-trip mileage.
- Estimated travel time.
- Expected appointment duration.
- Total estimated time commitment.
- Departure location.
- Existing scheduling conflicts.

Allow the administrator to set a private preferred appointment-value target.

This target must be an internal decision aid only.

## 10.5 Administrator Actions

The administrator must be able to:

- Review requests.
- Approve or decline.
- Propose alternate dates and times.
- Change locations.
- Edit quantities.
- Adjust permissible fees.
- Send revised quotes.
- Waive fees.
- Send customer messages.
- Confirm appointments.
- Mark appointments completed or incomplete.
- Generate invoices.
- Record payments.
- Issue receipts.
- Record refunds.
- Print documents.
- Review customer history.

---

# 11. AVAILABILITY & SCHEDULING MANAGEMENT

The platform must support flexible availability.

## Availability Modes

- Available.
- Busy.
- Busy Detailing.
- Reviewing Requests.
- Unavailable.
- Custom Availability.

The administrator must be able to change status quickly from desktop or mobile.

### Busy Detailing Mode

When working at Ultimate Detailing:

- Continue accepting customer requests.
- Continue generating automated quotes.
- Continue sending request acknowledgments.
- Keep incoming requests visible.
- Trigger alerts according to administrator preferences.
- Never automatically confirm appointments.
- Allow the administrator to review requests when practical.

### Calendar Features

- Daily, weekly, and monthly views.
- Appointment blocks.
- Availability blocks.
- Travel buffers.
- Scheduling conflicts.
- Appointment durations.
- Rescheduling.
- Cancellations.
- Notes.

Prevent overlapping confirmed appointments unless the administrator explicitly resolves the conflict.

The platform must never interpret the detailing shop's usual operating hours as guaranteed notary availability.

---

# 12. ANDROID INCOMING REQUEST ALARM

Build a private native Android companion application using Kotlin and Firebase Cloud Messaging.

The primary goal is an actual audible alert for incoming requests.

**No automated telephone call, Google Voice call, Grok voice announcement, Twilio service, or AI voice system is required.**

## 12.1 Alarm Workflow

1. A customer submits an appointment request.
2. The backend saves the request.
3. The backend sends a push notification.
4. The Android application receives the notification.
5. The device alerts the administrator using the configured sound and vibration.
6. The administrator can acknowledge, snooze, or open the request.
7. The request opens in the secure administrative dashboard.

Acknowledging or stopping the alarm must **not** accept or confirm the appointment.

## 12.2 Alarm Settings

Include:

- Enable/disable alarms.
- Custom ringtone.
- Vibration.
- Alarm volume guidance.
- Repeating alert behavior where permitted.
- Snooze.
- Alarm duration.
- All Requests mode.
- ASAP Requests Only mode.
- Quiet or busy mode.
- Test alarm.
- Notification history.
- Authorized device management.

## 12.3 Reliability

The developer must test notifications on the administrator's actual Android device.

Test:

- Locked screen.
- Screen off.
- Background operation.
- App closed.
- Device restart.
- Internet interruption.
- Reconnection.
- Battery-saving settings.
- Do Not Disturb.
- Delayed push delivery.
- Multiple requests arriving together.

Android operating-system restrictions must be respected.

The system should use permitted notification and alarm behavior rather than relying on unsupported background activity.

The application must not promise that it can override every device setting.

If an Android alert fails, the request must remain safely stored in the database.

### Duplicate Protection

The system must not create duplicate appointments merely because a notification was retried.

Each alarm event must be associated with a unique existing request.

---

# 13. AUTOMATED QUOTE ENGINE & QUOTE EDITOR

This is a core requirement, not an optional later feature.

The developer must build a pricing engine capable of creating itemized customer estimates automatically.

## 13.1 Quote Categories

Every quotation must clearly separate:

**A. Statutory Notarial Fees**

Applicable Pennsylvania fees for each notarial act.

**B. Additional Electronic Notarial Fees**

Where applicable.

**C. Travel & Appointment Coordination**

Mobile travel, public meetup charges, Ultimate Detailing coordination, and other applicable services.

**D. Printing & Optional Services**

Printing, scanning, shipping, and other permitted services.

**E. Discounts & Adjustments**

Separately itemized when applied.

**F. Estimated Total**

The total of all known applicable charges.

## 13.2 Automated Calculation

All prices must recalculate when:

- The service type changes.
- The meeting location changes.
- The document count changes.
- The number of signers changes.
- The act quantity changes.
- Printing quantities change.
- Optional services are added or removed.
- Mileage changes.
- Applicable pricing settings change before quote acceptance.

The quote engine must run necessary validation on the server.

Do not trust customer-supplied totals as authoritative.

## 13.3 Configurable Business Rates

The administrator must have a dedicated pricing settings page for:

- Mobile base travel charge.
- Mileage rate.
- Public meetup distance tiers.
- Ultimate Detailing coordination charge.
- Printing price per page.
- Scanning charges.
- Waiting-time policy.
- Optional service rates.
- Discounts.
- Electronic notarization fee settings.

Settings should apply to new quotations without modifying previously accepted agreements.

## 13.4 Manual Quote Editing

The administrator must be able to:

- Edit permissible fees.
- Change quantities.
- Add or remove services.
- Apply discounts.
- Waive charges.
- Correct mileage.
- Modify the selected meeting location.
- Add shipping costs.
- Adjust estimated duration.
- Record reasons for changes.

Statutory notarial fees must remain within legal limits.

## 13.5 Quote Versioning

Retain:

- Quote ID.
- Version number.
- Creation timestamp.
- Pricing settings used.
- Itemized line items.
- Customer acceptance.
- Administrator changes.
- Reason for revision.
- Previous and revised totals.

Every material post-acceptance change must have a new version and appropriate customer acceptance.

---

# 14. CUSTOMER FEE AGREEMENTS & ELECTRONIC ACCEPTANCE

Customers must review the applicable agreement before submitting an appointment request.

The acceptance interface should support:

- Required agreement checkbox.
- Typed or drawn customer signature.
- Date and time.
- Agreement version.
- Accepted quote version.
- Appointment request ID.
- Appropriate audit information.

### Proposed Agreement Language

"I acknowledge that I have reviewed the itemized estimate for the services requested.

I understand that Pennsylvania statutory notarial fees are separate from applicable administrative, travel, printing, and other service charges.

I agree to the disclosed charges for the requested services, subject to applicable law and any final changes requiring my acceptance.

I understand that accepting this estimate and submitting my request does not constitute a confirmed appointment.

Central PA Notary LLC must review and explicitly confirm the appointment before service.

I understand that a notarial act may be declined when legal requirements are not satisfied.

Any material changes to the agreed scope or financial obligation will be presented for my review and acceptance before additional charges are incurred."

Marketing consent must be separate from required appointment communications.

---

# 15. INVOICES, PAYMENTS & ITEMIZED RECEIPTS

The application must distinguish between:

- Automated Estimate.
- Accepted Quote.
- Revised Quote.
- Fee Agreement.
- Invoice.
- Payment.
- Receipt.
- Refund.
- Adjustment.

An automatically generated quote must never be labeled as a paid receipt.

## 15.1 Business Information

Invoice and receipt templates must support:

Central PA Notary LLC
2223 2nd Ave
Altoona, PA 16602
814-327-9863
Pennsylvania Notary Commission #1437406

These details must be editable through business settings.

## 15.2 Required Financial Fields

- Invoice or receipt number.
- Customer name.
- Paying party.
- Appointment reference.
- Date of service.
- Meeting location.
- Itemized notarial charges.
- Electronic notarization charges.
- Travel charges.
- Administrative fees.
- Printing.
- Additional services.
- Discounts.
- Total amount.
- Payments received.
- Remaining balance.
- Payment method.
- Payment date.

Support:

- Partial payments.
- Multiple payments.
- Multiple paying parties where appropriate.
- Refunds.
- Adjustments.
- Unpaid balances.

## 15.3 PDF Generation & Printing

Generate professional, downloadable PDFs.

Requirements:

- Standard US Letter formatting.
- Clear company branding.
- Itemized financial tables.
- Print-friendly layout.
- Reliable desktop printing.
- Ability to download or print multiple documents.

The administrator must be able to issue corrected invoices and receipts with appropriate recordkeeping.

---

# 16. PRIVATE CUSTOMER MESSAGING

Each appointment request must have a secure conversation.

Customers should be able to communicate through their appointment portal.

The administrator must be able to send:

- General messages.
- Requests for missing information.
- Appointment proposals.
- Revised quotations.
- Agreement links.
- Confirmation instructions.
- Payment links.
- Invoices.
- Receipts.
- Completion messages.

Messages should update in near-real time.

Email notifications should inform customers about new messages or changes without unnecessarily exposing private details.

Paid SMS is not required for the initial version.

---

# 17. CUSTOMER RECORDS & HISTORY

Maintain customer profiles containing:

- Full name.
- Phone number.
- Email.
- Appointment history.
- Past quotes.
- Fee agreements.
- Messages.
- Invoices.
- Payments.
- Receipts.
- Cancellations.
- Internal notes.
- Outstanding balances.

Support searching and filtering.

Allow exporting customer data in usable formats.

### Future VIP Program

An invitation-only VIP customer program may be developed later.

It is **not included in the current public booking requirements**.

Do not include public VIP enrollment, membership purchases, or subscription marketing.

---

# 18. SECURITY & PRIVACY

The platform must protect customer and business information.

Required safeguards include:

- HTTPS.
- Secure administrator authentication.
- Multifactor authentication.
- Server-side authorization.
- Role-based permissions.
- Secure customer access.
- Expiring customer links.
- Session controls.
- Form abuse protection.
- Rate limiting.
- Secure credential management.
- Audit logs.
- Backups.
- Error monitoring.
- Access revocation.
- Data minimization.
- Appropriate data retention controls.

Do not directly store customer payment card information.

Do not automatically collect photographs of identification documents unless a separately reviewed requirement establishes a legitimate need.

Customer-facing services must not expose:

- Internal administrator notes.
- Private profitability targets.
- Private departure points.
- Hidden pricing configuration.
- Other customers' information.
- Administrative account credentials.

The Android companion app must support authorized device registration and device revocation.

---

# 19. RECOMMENDED TECHNOLOGY STACK

The preferred architecture is:

| Component                    | Preferred Technology                                         |
| ---------------------------- | ------------------------------------------------------------ |
| Frontend                     | React                                                        |
| Hosting & Backend API        | Cloudflare Workers                                           |
| Database                     | Cloudflare D1                                                |
| Administrator Authentication | Cloudflare Access plus server-side authorization             |
| Form Protection              | Cloudflare Turnstile                                         |
| Android App                  | Native Kotlin                                                |
| Push Notifications           | Firebase Cloud Messaging                                     |
| Location Search              | Google Maps Places API                                       |
| Driving Routes               | Google Maps Routes API                                       |
| Document Generation          | Open-source PDF library                                      |
| Customer Chat                | Secure internal messaging                                    |
| Email                        | Free-tier transactional email provider                       |
| Payments                     | Manual payment recording initially; optional processor later |

Developers may propose alternative technologies if they demonstrably improve simplicity, reliability, security, and operating costs.

The system should not require unnecessary infrastructure or complicated vendor dependencies.

---

# 20. OPERATING COST REQUIREMENTS

**Primary Goal: No mandatory monthly software subscriptions.**

The development team must prioritize:

- Free-tier hosting.
- Open-source libraries.
- Minimal paid API usage.
- Low-maintenance architecture.
- Free Firebase push notifications.
- Privately distributed Android application.
- Existing domain infrastructure.
- Transactional email within available free allowances.
- Optional payment processing rather than mandatory subscriptions.

### Google Maps Billing Protection

The developer must:

- Restrict API keys.
- Implement usage quotas.
- Avoid unnecessary repeated API requests.
- Cache eligible results where permitted.
- Monitor API usage.
- Implement safeguards against unexpected charges.
- Provide a manual quote fallback if mapping services become unavailable.

A billing alert alone is not sufficient protection against unexpected costs.

### Cost Disclosure

The developer proposal must distinguish:

- One-time development costs.
- Mandatory recurring expenses.
- Usage-based expenses.
- Optional subscriptions.
- Transaction-processing fees.
- Domain renewal costs.
- Maintenance expenses.

The goal is minimal ongoing expense, not an unrealistic guarantee of zero costs under every usage scenario.

---

# 21. PENNSYLVANIA LEGAL & COMPLIANCE REQUIREMENTS

The system must be designed around applicable Pennsylvania notarial requirements.

Relevant authorities include:

- 57 Pa.C.S. § 319.
- 57 Pa.C.S. § 325.
- 57 Pa.C.S. § 329.1.
- 4 Pa. Code Chapter 167, including § 167.3.

### Required Compliance Features

- Statutory maximum fee enforcement.
- Statutory fee waivers when applicable.
- Separate administrative fee line items.
- Clear disclosure of fees.
- Itemized receipts.
- Accurate financial records.
- No notarial fees for acts not performed.
- Support for documenting actual administrative services.
- No misleading representations of service availability.
- Appropriate handling of revised quotations.

### Administrative Fees

The software must permit the business to configure reasonable and customary charges for qualifying actual services.

It should not assume all administrative fees require individual advance approval by the Pennsylvania Department of State.

However, the system must not treat a configured fee as automatically lawful merely because it exists in pricing settings.

The business remains responsible for ensuring fees comply with applicable law.

### Non-Attorney Disclaimer

Unless the notary is a Pennsylvania-licensed attorney, applicable advertising must include:

"I am not an attorney licensed to practice law in this Commonwealth. I am not allowed to draft legal records, give advice on legal matters, including immigration, or charge a fee for those activities."

### Appointment-Only Disclosure

"Central PA Notary LLC is a mobile, in-person, and remote online appointment-only notary service. Our registered business address is not a public walk-in location. All appointments are subject to confirmation."

### PennDOT Disclosure

Central PA Notary LLC must not be represented as an authorized PennDOT Agent Service unless separately authorized.

The booking platform may offer appropriate title notarizations but must not advertise vehicle registration processing, title transfers, license plates, or PennDOT agent transactions as services performed by Central PA Notary LLC.

### Business Location Configuration

The application must distinguish between:

- Registered business address.
- Pennsylvania notary office-of-record address.
- Special-request meeting locations.
- Private dispatch origins.
- Customer-selected mobile destinations.

Adding Ultimate Detailing as a meeting location must not automatically designate it as another registered office.

Any applicable local business-location, licensing, zoning, or premises-permission requirements remain the business owner's responsibility.

---

# 22. EXISTING NOTARIAL JOURNAL APPLICATION

Central PA Notary LLC already operates a separate notarial journal application.

Do not build another journal as part of this project.

The new system may record:

- Appointment requests.
- Service estimates.
- Confirmations.
- Customer communications.
- Financial transactions.
- Appointment outcomes.

However, marking an appointment completed must not automatically create an official notarial journal entry or claim that a notarial act occurred.

Future integration using appointment reference numbers may be considered separately.

No integration is required initially.

---

# 23. ACCEPTANCE TESTING

Before delivery, the development team must demonstrate the following.

## Customer Booking

1. A customer can complete a simple request in approximately one minute.
2. A customer can select each of the four service categories.
3. An automated itemized quote appears before request submission.
4. The total recalculates immediately when services or quantities change.
5. Customers can accept the estimate and submit a request.
6. Customer acceptance does not automatically confirm an appointment.
7. Requests receive unique IDs and are safely stored.

## Ultimate Detailing

8. Ultimate Detailing appears as a selectable appointment-only location.
9. A customer can scan a QR code and open a preselected Ultimate Detailing booking form.
10. The customer can select ASAP or Already Here.
11. The $20 coordination fee appears automatically in the initial estimate.
12. The administrator can change the default coordination fee globally.
13. The administrator can reduce or waive the fee on an individual request.
14. Changing the fee recalculates the total correctly.
15. Accepted historical quotes do not silently change when global pricing changes.
16. The customer can accept a revised quote.
17. Shop working hours are not displayed as guaranteed notary availability.
18. Ultimate Detailing is not represented as a walk-in office or PennDOT Agent Service.
19. All appointments require administrator confirmation.

## Pricing

20. Mobile pricing uses $45 plus $0.76 per round-trip driving mile.
21. Public meetup rates use the correct 3.3, 6.6, and 9.9-mile thresholds.
22. Public meetup trips over 9.9 miles charge $45 plus $0.76 for the full round trip.
23. Printing uses pages multiplied by copies multiplied by $0.25.
24. Pennsylvania statutory fees correctly handle acknowledgments involving additional individuals.
25. Server-side validation prevents statutory fee overcharging.
26. Unknown service quantities produce provisional estimates rather than invented totals.
27. RON quotations handle multiple signers, acts, and certificates.

## Administrator Operations

28. The administrator can approve, decline, reschedule, or counteroffer.
29. Busy Detailing mode does not block incoming requests.
30. Scheduling conflicts are visible.
31. The administrator can evaluate expected revenue, travel, and time commitment.
32. Material quote changes generate a new version and require appropriate customer acceptance.
33. Group signings can be flagged for additional review.
34. Unperformed notarial acts are not automatically billed as completed.

## Android Notifications

35. A submitted request triggers the Android alert under supported conditions.
36. Acknowledging an alert does not confirm the appointment.
37. Device disconnection does not lose requests.
38. Duplicate alerts do not create duplicate appointments.
39. Supported lock-screen and background behavior is demonstrated on the actual Android device.
40. The app can be configured for ASAP-only alarms.

## Financial & Security

41. Invoices and receipts are correctly distinguished.
42. Payments and balances update correctly.
43. PDFs download and print correctly.
44. Customers cannot access other customers' information.
45. Administrator-only controls are protected by server-side authorization.
46. The administrator can export business data.
47. Database backups can be restored.
48. API usage restrictions and billing safeguards are demonstrated.
49. The existing notarial journal remains separate.

---

# 24. DEVELOPMENT PHASES

## Phase 1 — Core Booking, Automated Quotes & Dispatch

Deliver:

- Public booking website.
- Service selection.
- Fast intake.
- Ultimate Detailing QR code.
- Automated itemized quote calculator.
- Configurable pricing settings.
- Customer quote acceptance.
- Request management.
- Secure administrator dashboard.
- Availability controls.
- Calendar.
- Manual appointment confirmation.
- Android dispatch alarm.

**Automated quoting is required in Phase 1. It must not be deferred to Phase 2.**

## Phase 2 — Advanced Quotes & Financial Management

Deliver:

- Advanced statutory fee calculations.
- Complex signer and certificate handling.
- Google Maps mileage integration, if not already completed in Phase 1.
- Expanded RON pricing support.
- Comprehensive manual quote editor.
- Quote versioning.
- Revised quote acceptance.
- Fee agreement enhancements.
- Invoices.
- Payment tracking.
- Receipts.
- Professional PDFs.
- Printing tools.

**Dependency:** Any mileage-based service offered with an instant final-looking travel estimate must have working route calculations before launch. If route integration is deferred, the estimate must clearly show travel pricing as pending review.

## Phase 3 — Customer Operations & Reporting

Deliver:

- Secure two-way messaging.
- Customer histories.
- Advanced group appointment handling.
- Business analytics.
- Financial reporting.
- Automated transactional emails.
- Enhanced monitoring.
- Data export and backup improvements.
- Optional payment integration.

---

# 25. DEVELOPMENT DELIVERABLES

The team must provide:

- Production-ready public booking website.
- Secure administrative application.
- Functional customer portal.
- Working automated quote system.
- Editable pricing controls.
- Ultimate Detailing QR code and printable sign.
- Working Android companion APK.
- Source code.
- Database schema.
- API documentation.
- Deployment instructions.
- Administrator instructions.
- Security configuration.
- Backup and recovery documentation.
- Automated tests where appropriate.
- Acceptance test demonstration.
- Operating cost documentation.

### Ownership Requirements

Central PA Notary LLC must own or control:

- Source-code repositories.
- Hosting accounts.
- Domain and DNS configuration.
- Database.
- Android application source.
- Firebase project.
- Google Maps credentials.
- Document templates.
- Business data.
- Backups.
- Deployment and release processes.

The developer must not create unnecessary dependencies that prevent the business from operating or maintaining the application independently.

### Developer Proposal Requirements

The proposal should identify:

- Estimated one-time cost.
- Implementation phases.
- Development schedule.
- Any recurring costs.
- Third-party usage charges.
- Optional integrations.
- Maintenance requirements.
- Testing approach.
- Security approach.
- Warranty and defect correction terms.
- Ownership and handoff arrangements.

---

# 26. FINAL PROJECT PRIORITIES

Central PA Notary LLC requires a professional, purpose-built scheduling and client-management system that supports premium mobile, in-person, and remote online notarization services.

The application must balance customer convenience with administrator control.

### Non-Negotiable Requirements

1. **Automated itemized quotes before request submission.**
2. **Full administrator control over appointment confirmation.**
3. **Configurable pricing without code changes.**
4. **Ultimate Detailing available as a special-request meeting location.**
5. **$20 Ultimate Detailing coordination fee automatically included in estimates, subject to administrator adjustment or waiver.**
6. **Fast QR-code booking for customers already at Ultimate Detailing.**
7. **No guaranteed walk-in service or automatic confirmation.**
8. **Accurate separation of statutory notarial fees and additional service charges.**
9. **A loud Android incoming-request alarm.**
10. **Secure, desktop-first administrative management with responsive mobile access.**
11. **Professional quotes, agreements, invoices, and receipts.**
12. **Minimal mandatory recurring software expenses.**
13. **Complete source-code ownership and business data portability.**
14. **No replacement or duplication of the existing notarial journal.**

### Final Customer Workflow

**Select Service → Enter Details → View Automated Quote → Accept Quote & Agreement → Submit Request → Administrator Review → Appointment Confirmation**

If the administrator changes the quote:

**Revised Quote → Customer Acceptance → Administrator Confirmation**

An appointment is never confirmed simply because a customer submitted a request or accepted the quoted fees.

The system should automate repetitive work, provide customers with transparent pricing, and make incoming requests easy to manage without removing the notary's independent judgment or control.

---

# REFERENCE DOCUMENTATION

Pennsylvania Department of State — Notary Public Fees
[https://www.pa.gov/agencies/dos/programs/notaries/notary-public-fees](https://www.pa.gov/agencies/dos/programs/notaries/notary-public-fees)

Pennsylvania Code — 4 Pa. Code § 167.3
[https://www.pacodeandbulletin.gov/secure/pacode/data/004/chapter167/s167.3.html](https://www.pacodeandbulletin.gov/secure/pacode/data/004/chapter167/s167.3.html)

Pennsylvania Notary Public Law
[https://www.legis.state.pa.us/](https://www.legis.state.pa.us/)

Cloudflare Workers
[https://developers.cloudflare.com/workers/](https://developers.cloudflare.com/workers/)

Cloudflare D1
[https://developers.cloudflare.com/d1/](https://developers.cloudflare.com/d1/)

Google Maps Platform Pricing
[https://developers.google.com/maps/billing-and-pricing/pricing](https://developers.google.com/maps/billing-and-pricing/pricing)

Firebase Cloud Messaging
[https://firebase.google.com/products/cloud-messaging](https://firebase.google.com/products/cloud-messaging)

Android Developer Documentation
[https://developer.android.com/](https://developer.android.com/)

---

**Document Version:** 1.2
**Project Status:** Development requirements and planning. This document does not itself authorize development or deployment. Applicable legal and fee provisions should be validated before production implementation.

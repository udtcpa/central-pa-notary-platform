# Central PA Notary LLC — M0 Account Setup Checklist (owner-facing)

Prepared Nov 21, 2026 (America/New_York). Scope: Developer Requirements v1.2 §19–§20, milestone M0 (accounts) and M4 (Maps). Prices and limits were read from the official pages listed at the end on Nov 21, 2026; they can change, so re-check before you turn anything on.

**Ground rules for every account**
- The business owns it: sign up with a business-controlled email (for example an address at centralpanotary.com), not a developer's personal email.
- Turn on two-factor authentication (2FA) before inviting anyone else.
- Developers get their own logins with the lowest role that works. Never share the owner password.
- Keep a private record (password manager) of which email owns which account and where the 2FA recovery codes are stored.
- Nothing here needs a paid plan. A card on file is needed only for Google Cloud (Maps).

---

## A. Cloudflare account, domain, and DNS

**Status from a read-only check on Nov 21, 2026:** the Cloudflare account already exists, `centralpanotary.com` is **Active** on the Free plan with Cloudflare nameservers (the domain is registered at Porkbun), and DNSSEC is on. Steps 1–6 are done. Do not redo them.

1. ✅ Cloudflare account exists. Confirm 2FA is on (My Profile → Authentication).
2. ✅ `centralpanotary.com` is on the Free plan.
3. ✅ DNS records are in Cloudflare. **Keep every existing record unchanged**, especially:
   - Proton Mail: MX `mail.protonmail.ch` and `mailsec.protonmail.ch`, the root SPF `v=spf1 include:_spf.protonmail.ch ~all`, the three Proton DKIM CNAMEs, and the DMARC record (`p=quarantine`).
   - The proxied root `AAAA 100::` record (it routes the existing site or Worker).
4. ✅ Nameservers point to Cloudflare. The registrar stays Porkbun.
5. Optional and not recommended right now: moving the registration from Porkbun to Cloudflare Registrar. Nothing in this project needs it.
6. ✅ DNSSEC is active. If you ever change registrar or nameservers, turn DNSSEC off at Porkbun first so the site doesn't go offline.
7. Hosts for the new app (the developer does this when deploying, using Workers **Custom Domains**, which create the DNS records automatically):
   - `book.centralpanotary.com` → public booking Worker
   - `app.centralpanotary.com` → admin dashboard Worker
   Before deploying, confirm neither name already has a DNS record or Worker route. Do not touch the root record or any existing hostnames.
8. Email-authentication records for Resend (added in section D). These go **only on the `mail.centralpanotary.com` subdomain**, so the root Proton SPF, DKIM and MX records are never edited:
   - Copy the SPF/return-path, DKIM and MX records exactly as Resend shows them for `mail.centralpanotary.com`.
   - Set them to **DNS only** (grey cloud), not proxied.
   - Do **not** add a second root SPF record or change the root DMARC. The root DMARC is already `p=quarantine` and also applies to the subdomain, so email must stay off until Resend shows the domain **Verified** and a test message passes DMARC (step 32a).
9. Turnstile: Cloudflare dashboard → Turnstile → Add widget. Hostnames: `book.centralpanotary.com` and `app.centralpanotary.com`. Give the site key and secret key to the developer through Workers secrets, not chat or email.
10. Zero Trust / Access (admin login with MFA): open Zero Trust, choose the **Free** plan (up to 50 users). Create a team name. Add an Access application for `app.centralpanotary.com` with a policy that allows only the named administrator email(s), and require MFA through the login method you choose (for example one-time PIN plus a Google or Microsoft account that has 2FA on). The app must still check admin authorization on the server (spec §19).
11. Workers & D1: stay on **Workers Free**. Do not add a payment method unless you decide to upgrade. Free D1 hits a daily wall (queries fail) rather than billing you. The account already has other Workers (for example `central-pa-notary-operations-staging` and `livecpacom`) and D1 databases (`notary-d1` and `centralpa-notary-os-db`). **Do not reuse, rename or delete them.** New resources for this platform get their own distinct names. Free-plan request and D1 limits are shared across the whole account, so the existing Workers count toward the same daily limits.
12. Give the developer a Cloudflare account membership with a limited role (not Super Administrator), or an API token scoped to Workers, D1, and this zone.

## C. Google Cloud (Maps: Places and Routes)

19. Sign in at console.cloud.google.com with the same business Google account (2FA on).
20. Create a project, e.g. `central-pa-notary-maps`, used only for Maps so its billing and quotas stay isolated.
21. Create a Cloud Billing account and add a payment method. **Google requires billing to be enabled to use Places and Routes, even when usage stays inside the free caps.** Link it to the Maps project only.
    - Free caps are counted across all projects on the same billing account, so do not reuse this billing account for other Maps projects.
22. Enable only these APIs: **Places API (New)** and **Routes API**. (If the developer uses Google's JavaScript Places library in the browser, also enable **Maps JavaScript API**; ask first.)
23. Create **Key 1: browser Places key**.
    - Application restriction: Websites (HTTP referrers): `https://book.centralpanotary.com/*` and `https://app.centralpanotary.com/*`.
    - API restriction: Places API (New) only (plus Maps JavaScript API only if step 22 needed it).
    - Name it `browser-places`.
24. Create **Key 2: server Routes key**.
    - API restriction: Routes API only.
    - Store it only as a Cloudflare Worker secret (e.g. `GOOGLE_ROUTES_KEY`). It must never appear in browser code, the Android app, the repository, or email.
    - Name it `server-routes`.
25. Set **hard daily quotas** (Google Maps Platform → Quotas, or APIs & Services → the API → Quotas). Daily quotas reset at midnight Pacific time:
    - Routes API, Compute Routes: **100 requests/day** (ceiling allowed by the free cap: 322/day).
    - Places API (New), Autocomplete: **300 requests/day** (ceiling: 322/day).
    - Places API (New), Place Details: **300 requests/day** (ceiling: 322/day).
    - Also lower per-minute limits: Routes 10/min, Autocomplete 60/min, Place Details 30/min.
    - If the console shows only a per-minute quota for a Places method, tell the developer; the app will then enforce the daily number itself.
26. Billing → Budgets & alerts: create an **alerts-only** budget for the Maps project, e.g. $1/month, alerts at 50%, 90%, 100%, sent to the owner email. **A budget only sends emails; it does not stop charges.** Maps APIs are not on Google's list of services that support spend-cap budgets. The daily quotas in step 25 are the real stop.
27. Turn on quota alerts (Monitoring → Alerting) for Routes and Places at about 80% of the daily quota.
28. Give the developer IAM access to the project (e.g. Viewer plus API Keys Admin), not Billing Admin or Owner.

## D. Transactional email provider: Resend Free (owner-approved)

29. Sign up at resend.com with the business email; turn on 2FA. Free plan: 3,000 emails/month, 100/day, $0.
30. Add the sending domain **`mail.centralpanotary.com`** (a subdomain, so the Proton records at the root are untouched). Send from an address such as `appointments@mail.centralpanotary.com`, with replies going to the business's Proton address.
31. Copy every record Resend shows for `mail.centralpanotary.com` (SPF/return-path, DKIM, MX) into Cloudflare DNS (section A step 8), DNS only. **Do not add or change any DMARC or root SPF record.** The existing root DMARC (`p=quarantine`) already covers the subdomain. Wait until Resend shows the domain as **Verified**.
32. Create an API key with **sending access only**, restricted to that domain. Store it only as a Cloudflare Worker secret named `RESEND_API_KEY`.
32a. **Turn on email in production** only after steps 29–32 are done and the domain shows **Verified**: tell the developer, who sets the Worker variable `EMAIL_ENABLED=true` for production. Until then emails stay off and requests still save normally. Send one test request to a Gmail address and confirm it arrives in the inbox, not spam. Under "Show original", check that DKIM and DMARC both say PASS. With `p=quarantine`, failing mail goes to spam, so don't turn email on until this passes.
33. Backup option only if Resend later doesn't suit: Brevo Free (300 emails/day, no card needed). Postmark's free plan (100/month) is fine for testing only.
34. Admin-only alerts to the owner's own verified address can also go through Cloudflare Email Routing / Email Workers for free. Sending to customers through Cloudflare requires Workers Paid ($5/month minimum), so it is not used.

## E. Optional (not required)

35. Google Play developer account: **not needed** if the Android app is installed privately as an APK on the owner's phone. If you later want Play distribution, it is a US$25 one-time registration fee.
36. Business-owned GitHub organization for the repository (from M0); 2FA required for all members.

## F. Handoff record (fill in privately)

37. For each account, record the owning email, 2FA method, where the recovery codes are stored, and which developer accounts have access.
38. Make a list of the Worker secrets (names only, never values): Turnstile secret, Google Routes key, `RESEND_API_KEY`.
39. The home base (the registered address) is already seeded as the private default route origin. Add any other temporary departure points in the admin route-origins setting. They are stored server-side only and never shown to customers.

---

### Sources checked Nov 21, 2026
- Google Maps Platform pricing list: https://developers.google.com/maps/billing-and-pricing/pricing
- Autocomplete (New) session pricing: https://developers.google.com/maps/documentation/places/web-service/session-pricing
- Place Details field → SKU map: https://developers.google.com/maps/documentation/places/web-service/data-fields
- Routes API usage and billing: https://developers.google.com/maps/documentation/routes/usage-and-billing
- Maps cost management (quota sizing): https://developers.google.com/maps/billing-and-pricing/manage-costs
- $200 credit replaced by free caps (Mar 1, 2025): https://developers.google.com/maps/billing-and-pricing/faq
- Maps service-specific terms (caching): https://cloud.google.com/maps-platform/terms/maps-service-terms
- Budgets don't cap spend: https://cloud.google.com/billing/docs/how-to/budgets ; spend-cap eligible services: https://cloud.google.com/billing/docs/how-to/budgets-spend-caps
- API key best practices: https://developers.google.com/maps/api-security-best-practices
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/ ; pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare Zero Trust plans: https://www.cloudflare.com/plans/zero-trust-services/
- Turnstile plans: https://developers.cloudflare.com/turnstile/plans/
- Cloudflare Registrar: https://developers.cloudflare.com/registrar/
- Cloudflare Email Service pricing: https://developers.cloudflare.com/email-service/platform/pricing/
- Resend pricing: https://resend.com/pricing ; Brevo: https://www.brevo.com/pricing/ ; Mailgun: https://www.mailgun.com/pricing/ ; Postmark: https://postmarkapp.com/pricing ; MailerSend: https://www.mailersend.com/pricing ; Amazon SES: https://aws.amazon.com/ses/pricing/
- Google Play registration fee: https://support.google.com/googleplay/android-developer/answer/6112435

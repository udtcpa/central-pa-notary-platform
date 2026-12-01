# Web

One app, two production builds. Booking and the customer portal ship together. Admin is a separate build so it is never deployed to the public host.

Do not add `apps/booking` or `apps/admin`.

## Builds

| Build            | Command                                              | Output                  | SPA fallback |
| ---------------- | ---------------------------------------------------- | ----------------------- | ------------ |
| Booking + portal | `pnpm --filter @central-pa-notary/web build:booking` | `apps/web/dist/booking` | `index.html` |
| Admin            | `pnpm --filter @central-pa-notary/web build:admin`   | `apps/web/dist/admin`   | `index.html` |

`cpn-api` serves these as Workers Static Assets. The Backend Lead owns that route config. Point the booking host at `dist/booking` and the admin host at `dist/admin`, with an SPA fallback to `index.html` for each. Do not serve the admin build on `book.centralpanotary.com`.

Local dev:

```bash
pnpm --filter @central-pa-notary/web dev:booking   # http://127.0.0.1:5173
pnpm --filter @central-pa-notary/web dev:admin     # http://127.0.0.1:5174
```

`book.localhost` is the booking host. `app.localhost` is the admin host. Loading a build on the other host shows a neutral not-found page. `/api` is proxied to `http://127.0.0.1:8787`.

## Maps

Browser Mapbox Search Box only. There is no Google Maps SDK and no Mapbox map, directions, or geocoding client. The location step reads `mapbox_public_token` from `GET /api/public/config` and does not commit that token. As the customer types, Search Box shows suggestions, biased toward ZIP 16602 in Altoona, and the selected address fills the field. Until the config value is set, the location step is an address field and no map is shown.

## Stubs

Payee handles render only when the API sends a non-empty value. The launch fixtures are names only. Resend copy appears only when the server says `acknowledgment_email` is `queued`. On localhost, a missing Cloudflare Access email does not block the admin UI. Production admin stays on `app.centralpanotary.com` behind Access.

## Administrator

Sign in through Cloudflare Access on the admin host. Incoming requests are under Requests. Confirm is the only action that marks a request confirmed, and it sends the accepted quote version. Busy Detailing does not stop new requests. Pricing changes apply to new quotes; accepted quotes keep their snapshot. QR sign download uses the server PDF at `/api/admin/qr-codes/{id}/sign.pdf`.

## Security

No personal data in `localStorage`. The booking draft is in `sessionStorage` and cleared on submit. The portal token is stripped from the URL after the session call. The Mapbox token is a public browser token, not a secret, and it is still kept out of git. The Turnstile widget uses `turnstile_site_key` from `GET /api/public/config`. That key is not hardcoded and is not written into the bundle.

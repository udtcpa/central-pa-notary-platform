# Maps integration

Mapbox is the provider. Server calls use the Worker secret `MAPBOX_TOKEN` for Directions and for temporary geocoding when coordinates are not already stored. Permanent geocoding is not used. The same token is the browser Search Box token (`mapbox_public_token` on `GET /api/public/config`). Do not commit it. There is no Google key.

```ts
getRoundTripMiles(originLocationId, destination) =>
  { status: 'ok', miles_x100 } | { status: 'pending_review', reason }
```

`destination` is `{ place_id?, address? }`. Do not cache route distance or duration across requests. Store the result (miles, duration, computed_at, maps request id) on the request and the quote version it was computed for.

Daily caps, seeded on `maps_usage_daily` (`usage_date = 'template'`): routes 100, places autocomplete 300, places details 300. The Worker stops at about 80 routes a day. Once a cap is reached, or when `MAPBOX_TOKEN` is missing, travel is pending review.

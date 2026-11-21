# Maps integration

The integrations lead implements `getRoundTripMiles` in `index.ts`.

```ts
getRoundTripMiles(originLocationId, destination) =>
  { status: 'ok', miles_x100 } | { status: 'pending_review', reason }
```

`destination` is `{ place_id?, address? }`. There is no implementation and no API key in this package. Set the Worker secret `MAPS_SERVER_KEY` outside the repo.

Do not cache route distance or duration across requests. Store the result (miles, duration, computed_at, maps request id) on the request and the quote version it was computed for. `place_cache` may keep `place_id` indefinitely. Lat/lng expire no more than 30 days after fetch. That table has no distance or duration columns.

Daily caps, seeded on `maps_usage_daily` (`usage_date = 'template'`): routes 100, places autocomplete 300, places details 300. The Worker stops at about 80 routes a day. Once a cap is reached, return `pending_review` so travel is priced manually.

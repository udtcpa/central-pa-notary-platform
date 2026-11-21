# @central-pa-notary/quote-engine

Pure-function contract for the quote engine. `src/index.ts` exports the types and signatures from `docs/quote-engine/RULES_SPEC.md`. There is no implementation in this package.

`computeQuote(input, pricingSettingsVersion)` does no I/O. The API passes a `RouteInput`. Maps calls stay in `apps/api`.

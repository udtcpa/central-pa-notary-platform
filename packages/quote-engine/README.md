# @central-pa-notary/quote-engine

Pure quote engine for Central PA Notary LLC. `computeQuote(input, pricingSettingsVersion)` and the other functions in `RULES_SPEC.md` §4 do no I/O, read no clock, and use no randomness. The same input always produces the same output. The API persists the result. Route miles arrive as `RouteInput`; this package does not call Google Maps.

Money is integer cents. Distance is integer hundredths of a mile. Every rate comes from the pricing-settings version passed in. A null rate stays pending. A missing quantity stays pending. The engine has no total field, so a customer-supplied total cannot be used.

```bash
pnpm --filter @central-pa-notary/quote-engine test
pnpm --filter @central-pa-notary/quote-engine typecheck
```

From the repo root, `pnpm test:quote` runs the same file. The acceptance tests are named `test 20` through `test 34` (including 20b, 24b, 27b, 32b, 32c, and 33b). Worked examples are named `example M1`, `example UD1`, `example R3`, and so on.

Line keys are stable for one shape of input: `A:{index}:{doc}:c{n}:first`, `A:{index}:{doc}:c{n}:additional`, `B:efee`, `C:mobile_base`, `C:mileage`, `C:meetup_tier`, `C:ud_coord`, `D:printing`, `D:shipping`, `E:{kind}:{line}:{n}`. The API assigns database ids.

Schema names that differ from `RULES_SPEC.md` are listed in the pull request. `RULES_SPEC.md` in this package is the rules contract. Requirements v1.2 win if the two disagree.

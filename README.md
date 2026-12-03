# Yubi Challenge - Problem 1: High-Precision Bond Pricing Engine

Deterministic bond pricing in TypeScript/Node with **zero runtime dependencies** (only pinned dev tooling).

## Run (one command, < 1 minute)

```bash
make run          # = npm ci && npm run demo
# no make (Windows):
npm ci && npm run demo
```

Other commands: `npm test` (invariant + edge-case suite), `npm run bench`, `npm run typecheck`.
Docker (optional): `docker build -t yubi-bond . && docker run --rm yubi-bond`

## Layout

```
src/core/date.ts       integer-day calendar arithmetic (timezone-free), EOM-aware addMonths
src/core/daycount.ts   30/360US, 30E/360, ACT/360, ACT/365F, ACT/ACT-ISDA, ACT/ACT-ICMA
src/core/calendar.ts   holidays + FOLLOWING / MODIFIED_FOLLOWING / PRECEDING / NONE
src/core/schedule.ts   backward coupon schedule from maturity, short first stub
src/core/bond.ts       term-sheet validation -> Bond (periods + coupons)
src/core/pricing.ts    PreparedBond, price<->yield (safeguarded Newton), duration/convexity/DV01
src/index.ts           public API: priceBond, yieldFromPrice, cashflows
src/cli/               demo + benchmark
tests/                 unit, edge-case and invariant tests (node:test)
data/sample-bonds.json sample evaluation data
```

## Conventions

- Yield: street/SIFMA, compounded at coupon frequency; simple interest in the final period.
- Accrual on **unadjusted** dates; payment on business-day-adjusted dates.
- All amounts per 100 par. Dates are `YYYY-MM-DD` strings at the boundary, integer days inside.

## Roadmap

Phase 2: market data (yield curve, spreads), REST API, price-elasticity module. Phase 3: React UI, benchmarks, write-up.

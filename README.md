# Yubi Challenge - Problem 1: High-Precision Bond Pricing Engine

Deterministic bond pricing in TypeScript/Node with **zero runtime dependencies** (only pinned dev tooling).

## Run (one command, < 1 minute)

```bash
make run          # = npm ci && npm run demo
# no make (Windows):
npm ci && npm run demo
```

Other commands: `npm test` (invariant + edge-case + API suite), `npm run bench`, `npm run typecheck`, `npm run serve` (REST API on :3000).
Docker (optional): `docker build -t yubi-bond . && docker run --rm yubi-bond`

## Layout

```
src/core/date.ts       integer-day calendar arithmetic (timezone-free), EOM-aware addMonths
src/core/daycount.ts   30/360US, 30E/360, ACT/360, ACT/365F, ACT/ACT-ISDA, ACT/ACT-ICMA
src/core/calendar.ts   holidays + FOLLOWING / MODIFIED_FOLLOWING / PRECEDING / NONE
src/core/schedule.ts   backward coupon schedule from maturity, short first stub
src/core/bond.ts       term-sheet validation -> Bond (periods + coupons)
src/core/pricing.ts    PreparedBond, price<->yield (safeguarded Newton), duration/convexity/DV01
src/curve/curve.ts     zero curve (2 interpolators), curve pricing, z-spread, curve DV01
src/market/            price-elasticity of demand (log-log OLS, CI, Lerner optimal quote)
src/server/            dependency-free REST API (validation, batch endpoint, typed errors)
src/index.ts           public API: priceBond, yieldFromPrice, cashflows
docs/HOW_IT_WORKS.md   walkthrough + defence notes
src/cli/               demo + benchmark
tests/                 unit, edge-case and invariant tests (node:test)
data/sample-bonds.json sample evaluation data
```

## Conventions

- Yield: street/SIFMA, compounded at coupon frequency; simple interest in the final period.
- Accrual on **unadjusted** dates; payment on business-day-adjusted dates.
- All amounts per 100 par. Dates are `YYYY-MM-DD` strings at the boundary, integer days inside.

## Web UI and REST API (`npm run serve`, then open http://localhost:3000)

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | liveness |
| POST | /api/price | yield -> price, accrued, duration, convexity, DV01 |
| POST | /api/yield | clean price -> yield |
| POST | /api/cashflows | remaining cash-flow schedule |
| POST | /api/price/batch | up to 10,000 items, per-item errors |
| POST | /api/curve/price | price off a curve (+z-spread) or solve z-spread from price |
| POST | /api/elasticity/fit | fit demand elasticity, optimal quote |

Errors: 400 invalid input, 422 valid input but unpriceable, 413 oversized body, never a stack trace.

## Roadmap

Done: engine, curve, elasticity, API, UI, write-up (see SUBMISSION.md).

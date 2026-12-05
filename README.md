# Bond Pricing Engine

**Yubi Engineering Campus Challenge - Problem 1: High-Precision Bond Pricing Engine**

A deterministic fixed-income pricing engine in TypeScript with **zero runtime dependencies**. Give it a term sheet and it builds the coupon schedule, prices the bond from a yield (or solves the yield from a price), reports accrued interest and risk, prices off a discount curve with a z-spread, and models price elasticity of demand for quoting. A REST API and a browser UI sit on top.

| | |
|---|---|
| **Deterministic** | identical input gives bit-identical output |
| **Fails loudly** | invalid input raises a typed error, never a silently wrong number |
| **Proven** | 48 automated tests, including round-trips over 5,000 random bonds |
| **Reproducible** | exact-pinned, lockfile-installed, no runtime dependencies |

![Price and risk view](docs/img/ui-price.png)

## Contents

[Quick start](#quick-start) - [What it does](#what-it-does) - [Demo output](#demo-output) - [Architecture](#architecture) - [How the pricing works](#how-the-pricing-works) - [REST API](#rest-api) - [Correctness](#correctness-and-invariants) - [Layout](#repository-layout) - [Reproducibility](#reproducibility) - [Design decisions and limits](#design-decisions-and-limits)

## Quick start

Needs Node.js 20.11 or newer (`.nvmrc` pins 22). No Docker required.

```bash
make run
```

`make run` is `npm ci && npm run demo`. Without `make` (for example on Windows), run the two commands directly:

```bash
npm ci
npm run demo
```

The demo prices five sample bonds, solves a z-spread, fits a demand elasticity, and exits non-zero if any self-check fails. It finishes well inside three minutes (the install dominates).

| Command | Purpose |
|---|---|
| `npm test` | 48 unit, edge-case, invariant, API and UI tests |
| `npm run typecheck` | strict TypeScript check |
| `npm run bench` | throughput and latency of the pricing and yield solver |
| `npm run serve` | REST API and web UI at http://localhost:3000 (`PORT` to change) |

A `Dockerfile` is included for completeness; the lockfile-pinned npm path above is the supported route.

## What it does

| Capability | Detail |
|---|---|
| **Schedules** | backward generation from maturity, month-end safe, short first stub, weekend and holiday adjustment (following, modified following, preceding) |
| **Day counts** | 30/360 US, 30E/360, ACT/360, ACT/365F, ACT/ACT ISDA, ACT/ACT ICMA |
| **Price and yield** | street (SIFMA) convention; clean, dirty and accrued; safeguarded Newton solver for yield |
| **Risk** | Macaulay and modified duration, convexity, DV01, all verified against bump-and-reprice |
| **Curve pricing** | zero curve with two interpolators; z-spread solved from a market price; curve DV01 |
| **Demand model** | constant-elasticity fit with a 95% interval, profit-maximising quote, revenue sensitivity |
| **Interfaces** | REST API with a 10,000-item batch endpoint, plus a browser UI |

<table>
<tr>
<td width="50%"><img src="docs/img/ui-curve.png" alt="Curve and z-spread view"></td>
<td width="50%"><img src="docs/img/ui-elasticity.png" alt="Demand elasticity view"></td>
</tr>
<tr>
<td align="center">Z-spread solved against a zero curve</td>
<td align="center">Demand elasticity and optimal quote</td>
</tr>
</table>

## Demo output

Real output of `npm run demo`:

```
== 1. Yield <-> price, risk measures ==
bond       settle         yield%       clean    accrued       dirty   modDur    convex     DV01
GOV-2034   2026-12-04     4.2500  101.579541   0.236188  101.815728   6.2722    46.318  0.06386
CORP-2031  2026-12-04     6.8737  101.350000   1.893056  103.243056   3.8935    18.722  0.04020
NCD-2028   2026-12-04     9.7500   98.928635   1.620548  100.549183   1.6335     3.227  0.01642
ZCB-2029   2026-12-04     7.0000   86.746870   0.000000   86.746870   1.9639     5.692  0.01704
STUB-2030  2026-12-04     5.8000  100.639253   0.733333  101.372587   3.1537    12.105  0.03197

== 2. Curve pricing and z-spread (corporate vs government curve) ==
CORP-2031: risk-free clean 104.6991 | market clean 101.3500 | z-spread 79.03 bp (4 iterations)

== 3. Price elasticity of demand ==
elasticity -60.022  (95% CI -60.734 .. -59.310), R2 0.9993, n=24
profit-maximising quote for marginal cost 99.2: 100.8807
```

The sample set deliberately covers a government bond (ACT/ACT ICMA), a month-end corporate (30/360 US), a quarterly note maturing on a Saturday (ACT/365F), a zero-coupon bond, and a short-first-coupon stub.

## Architecture

```mermaid
flowchart TD
    UI["Browser UI / curl"] -->|JSON| APP["server/app.ts<br/>routes, error mapping"]
    APP --> VAL["server/validate.ts<br/>shape, enums, size limits"]
    VAL --> API["index.ts<br/>priceBond, yieldFromPrice, cashflows"]
    API --> BOND["core/bond.ts<br/>parse and validate term sheet"]
    BOND --> SCH["core/schedule.ts<br/>coupon periods"]
    SCH --> CAL["core/calendar.ts<br/>business-day rules"]
    CAL --> DATE["core/date.ts<br/>integer-day dates"]
    BOND --> DC["core/daycount.ts<br/>six conventions"]
    API --> PR["core/pricing.ts<br/>prepare, price, solve, risk"]
    PR --> CURVE["curve/curve.ts<br/>zero curve, z-spread"]
    APP --> EL["market/elasticity.ts<br/>demand fit, optimal quote"]
```

**Execution flow.** The server validates the JSON shape, `parseBond` turns the term sheet into periods and coupons, `prepare()` freezes the cash flows after settlement into a `Float64Array`, and every pricing function then runs on that frozen array without allocating. Failures are `EngineError`s with stable codes (`INVALID_DATE`, `SETTLEMENT_AT_OR_AFTER_MATURITY`, and so on), mapped to HTTP 400 or 422.

## How the pricing works

**Price from yield** (street convention, compounding at the coupon frequency `f`):

```
dirty = sum over remaining flows j of  CF_j / (1 + y/f)^(w + j)
clean = dirty - accrued
```

`w` is the fraction of the current coupon period still to run, `days(settle, next coupon) / days(reference period)`. With one flow left the engine uses simple interest.

**Yield from price.** Price falls strictly as yield rises, so the root is unique and bracketable. The solver runs Newton's method inside a bracket and falls back to bisection whenever a step leaves it, so it always terminates (typically 4 to 6 iterations).

**Risk.** Modified duration is `Macaulay / (1 + y/f)`; DV01 is the price change per basis point per 100 par. Both are analytic and checked against numerical bumps in the tests.

**Curve pricing.** Each flow is discounted at `DF(t) * exp(-z * t)`. The z-spread is the constant spread that reprices the bond to a market price.

**Elasticity.** Fits `q = A * p^e` by OLS on `ln q = ln A + e * ln p`. For marginal cost `c` and elastic demand (`|e| > 1`) the profit-maximising quote is `c * |e| / (|e| - 1)`. Real bond mark-ups are a few basis points, so fitted elasticities are very large (about -60 in the sample).

**Conventions.** Amounts are per 100 par; accrual uses unadjusted dates and payment uses adjusted dates; dates are integer days since 1970-01-01, so there are no timezone or daylight-saving effects.

## REST API

Start it with `npm run serve`; the UI is served at the same address.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness |
| POST | `/api/price` | yield to price, accrued, duration, convexity, DV01 |
| POST | `/api/yield` | clean price to yield |
| POST | `/api/cashflows` | remaining cash-flow schedule |
| POST | `/api/price/batch` | up to 10,000 items per call, failures isolated per item |
| POST | `/api/curve/price` | price off a curve, or solve the z-spread from a price |
| POST | `/api/elasticity/fit` | fit elasticity, optimal quote, revenue multiple |

```bash
curl -s -X POST http://localhost:3000/api/price -H "Content-Type: application/json" -d '{
  "spec": {"id":"PAR","couponRate":0.05,"frequency":2,"dayCount":"30/360US",
           "issueDate":"2026-01-15","maturityDate":"2036-01-15"},
  "settle": "2026-01-15", "yield": 0.05 }'
```

This returns a clean price of 100 (to 1e-10) with zero accrued interest, plus duration, convexity and DV01. PowerShell:

```powershell
$body = '{"spec":{"id":"PAR","couponRate":0.05,"frequency":2,"dayCount":"30/360US","issueDate":"2026-01-15","maturityDate":"2036-01-15"},"settle":"2026-01-15","yield":0.05}'
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/price -ContentType "application/json" -Body $body
```

Status codes: `400` invalid input, `422` valid input that cannot be priced (for example settlement after maturity), `413` body over 5 MB, `404` and `405` for routing. Internal errors return a generic 500 with no stack trace.

## Correctness and invariants

The suite proves properties, not just examples.

| Invariant | Check |
|---|---|
| Par bond at its coupon yield on the issue date is exactly 100 | closed form |
| Price strictly decreases in yield and in spread | monotonicity sweep |
| price to yield to price recovers the yield within 1e-9 | 5,000 seeded random bonds, all six day counts, all four frequencies |
| Zero-coupon Macaulay duration equals time to maturity | exact |
| DV01 and convexity match bump-and-reprice | numerical derivative |
| Flat curve, zero spread equals discounting at `exp(-r t)` | independent recomputation |
| ACT/ACT ISDA reference value 0.497724 | published example |
| Repeated calls return identical results | determinism test |
| Hostile HTTP input (bad JSON, wrong types, impossible dates, yields below -100%, 10,001-item batches, 5 MB bodies) gets a clean 4xx, never a 500 | adversarial API test |
| Path traversal against the static server returns 404 | whitelist test |

## Repository layout

```
README.md              this file
SUBMISSION.md          challenge write-up and AI-assistance audit log
Dockerfile             optional container definition
Makefile               make run | test | bench
package.json           scripts and exact-pinned devDependencies
package-lock.json      full dependency pinning
src/core/              dates, day counts, calendar, schedule, bond, pricing, rounding, errors
src/curve/             zero curve, z-spread, curve DV01
src/market/            elasticity model
src/server/            HTTP API, request validation, static UI server
src/cli/               demo and benchmark
ui/                    browser UI (plain HTML, CSS and JS; no build step)
data/                  sample bonds, curve and demand data
docs/                  PROJECT_GUIDE.md and screenshots
tests/                 unit, edge-case, invariant, API and UI tests
```

## Reproducibility

- Exact-pinned dependencies (`.npmrc` sets `save-exact`) and a committed `package-lock.json`; install with `npm ci`.
- The only dependencies are dev tooling (`typescript`, `tsx`, `@types/node`). The engine itself has no runtime dependencies, so there is no supply-chain surface.
- Tests and sample data use fixed seeds, and the demo output is identical across machines.

## Design decisions and limits

- **Doubles, not decimals.** About 1e-16 relative error and much faster; rounding happens once at the output boundary. If bit-exact decimals were required, the upgrade path is fixed-point at the API edge.
- **Integer dates** remove timezone and daylight-saving bugs and make date arithmetic exact.
- **Pure, stateless engine.** No shared mutable state, so concurrent requests cannot interfere.
- **Plain-JS UI served by the same process** keeps the one-command run free of a build step.
- **Scope limits.** Fixed-rate bullet bonds; weekend plus explicit-holiday calendars; short first stubs only; curves are supplied, not bootstrapped.
- **At 10x load** the bottlenecks are single-threaded JSON handling of large batches and schedule generation for new bonds. Remediation: a `worker_threads` pool, caching the prepared cash flows per (bond, settlement), a binary batch protocol, and horizontal scaling.

See [SUBMISSION.md](SUBMISSION.md) for the full write-up and [docs/PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md) for a walkthrough of the code.

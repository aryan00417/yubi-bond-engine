# Problem 1 - High-Precision Bond Pricing Engine

**Candidate Name:** Aryan
**Institution & Roll Identifier:** VIT Vellore | 23BBS0116
**GitHub Repository Link:** https://github.com/aryan00417/yubi-bond-engine
**Target Commit Hash:** 273589572c4ecc70510d9c13aceff969e781b038

## 1. Problem Definition
Price fixed-income instruments deterministically from term sheets: coupon schedules, day-count fractions, accrued interest, yield/price conversion, risk, curve pricing, and a demand (price-elasticity) model for quoting. Same input must give bit-identical output; invalid input must fail with typed errors, never wrong numbers.

## 2. Solution Approach with usecase
1. Trader enters a term sheet (UI or REST), settlement date, and a yield or clean price.
2. Engine builds the schedule, prices, and returns clean/dirty/accrued, duration, convexity, DV01, cash flows.
3. Curve tab: price against a zero curve, or solve the z-spread from a market price (credit/liquidity premium).
4. Elasticity tab: fit demand vs price and derive a profit-maximising quote.

Trade-offs: zero runtime dependencies (reproducible, no supply chain risk) over framework convenience; plain-JS UI served by the same process (no build step) over React.

## 3. User Interface Design
Single page, three tabs (Price & risk, Curve & z-spread, Demand elasticity). Price tab shows metrics, a price-vs-yield curve (computed through the batch endpoint) and the remaining cash flows. All text is inserted via `textContent`; strict CSP.

## 4. System Architecture & Technical Approach
- Dates are integer days since 1970 (no timezone bugs). Coupon dates are generated backward from maturity, each computed directly (no month-end drift); short first stubs supported.
- Yield: street/SIFMA, `P = sum CF_j / (1+y/f)^(w+j)`, simple interest in the last period. Accrual on unadjusted dates, payment on adjusted dates.
- Six day counts: 30/360US, 30E/360, ACT/360, ACT/365F, ACT/ACT-ISDA, ACT/ACT-ICMA.
- Yield solver: safeguarded Newton inside a monotone bracket (price strictly decreases in yield), falling back to bisection; terminates always.
- Cash flows frozen into `Float64Array`, so repricing allocates nothing.
- Curve: LINEAR_ZERO or LOG_LINEAR_DF interpolation, flat extrapolation; z-spread solved the same way.
- Elasticity: log-log OLS, `q = A p^e`, 95% CI from Student-t, Lerner price `c|e|/(|e|-1)`.

## 5. Invariants, Concurrency & Edge Conditions
Invariants (48 automated tests):
- Par bond at coupon yield on issue date prices at 100.
- Price strictly decreasing in yield and in spread; discount factors in (0,1].
- Price -> yield -> price round-trip over 5,000 seeded random bonds (all day counts, frequencies) within 1e-9 yield.
- Zero-coupon Macaulay duration equals maturity; DV01/convexity match bump-and-reprice.
- Determinism: identical inputs give identical outputs.

Edge/adversarial cases: month-end and leap-year schedules, weekend/holiday payment, stubs, single remaining flow, negative and extreme yields, settlement at/after maturity, impossible dates, malformed JSON, oversized bodies, wrong types, 10,001-item batches, path traversal against the static server. The engine is stateless and pure, so concurrent requests share no mutable state.

## 6. Empirical Benchmarks & Performance Metrics
Environment: <CPU model, RAM, Windows version>, Node <version>, `npm run bench`, 30-year semi-annual bond (60 flows), warm-up excluded.

node v22.16.0, 30y semi bond (47 flows)
price from yield                10.08 M/s        99 ns/op
yield from price (Newton)        1.02 M/s       977 ns/op

Assumptions: single thread, no I/O, doubles. The demo and tests use fixed seeds and sample data in `data/`.

## 7. Trade-Off Analysis & Scalability Limits
- Doubles over decimals: speed, ~1e-16 relative error; rounding once at the output boundary. Remediation if bit-exact decimals are required: fixed-point at the API edge.
- Single-threaded Node. At 10x load the bottlenecks are JSON parsing of large batches and schedule generation for new bonds. Remediation: `worker_threads` pool, cache `PreparedBond` per (bond, settlement), binary batch protocol, horizontal scaling behind a load balancer.
- Calendars are weekends plus explicit holidays; only short first stubs.

## 8. AI Assistance Audit Log
Tools: Claude (Anthropic) for scaffolding, tests and docs; I ran and reviewed everything locally.
Flaws found:
1. **Wrong test assumption.** A generated stub-schedule test expected the first coupon on 2026-12-30. The engine returned 2026-12-31 because the 2030-06-30 maturity is a month-end, so the end-of-month rule applies. Diagnosis: the test, not the engine, was wrong. Fixed the expectation; it now guards the rule.
2. **Unrealistic domain calibration.** The first demand sample (elasticity -2.4) gave a "optimal" quote of 169 for a 100-par bond. The Lerner mark-up is large unless demand is extremely elastic, while real bond mark-ups are basis points. Recalibrated sample data to elasticity near -60 and documented why.
3. **Incorrect expected status.** A hostile-input test assumed a clean price of -1 is invalid, but with 1.89 accrued the dirty price is positive and solvable. Fixed the test to -10. Adversarial test design also exposed that `priceBond` accepted yields at or below -100%; added an `INVALID_YIELD` guard.

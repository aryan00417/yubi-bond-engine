# How it works (plain-English walkthrough + defence notes)

## The one-paragraph story
A bond is a list of future payments (coupons + principal). Its price is the **present value** of those payments.
The engine (1) builds the payment dates from the term sheet, (2) works out each coupon using a **day-count convention**,
(3) discounts every payment, and (4) can run it backwards: given a market price, find the **yield** that produces it.

## Pipeline (follow one request through the code)
1. `src/server/validate.ts` - checks the JSON is the right shape (types, allowed enums, sizes). Bad input -> HTTP 400.
2. `src/core/bond.ts` - `parseBond` parses dates, validates the term sheet, calls the schedule builder, computes each coupon.
3. `src/core/schedule.ts` - generates coupon dates **backward from maturity** (month-end safe), adjusts pay dates for weekends/holidays.
4. `src/core/pricing.ts` - `prepare()` freezes the remaining cash flows into a typed array and computes accrued interest;
   `dirtyFromYield()` discounts them; `yieldFromClean()` solves for yield.
5. `src/curve/curve.ts` - same flows discounted off a zero curve (+ z-spread) instead of a single yield.
6. `src/market/elasticity.ts` - demand model: how quantity responds to price.

## Key ideas
- **Clean vs dirty price**: dirty = what you actually pay = clean + accrued interest. Quotes are clean.
- **Day count**: "30/360", "ACT/365" etc. change how many days of interest a coupon represents. Real term sheets differ, so correctness here matters.
- **Yield convention**: street/SIFMA - compound at coupon frequency; discount exponent is `w + j` where `w` is the fraction of the current period left.
- **Integer dates**: dates are stored as days since 1970-01-01. No timezone or DST bugs, exact arithmetic, fast.
- **Why Newton + bisection**: price falls monotonically as yield rises, so the root is unique. Newton is fast (4-6 steps); if a step leaves the bracket we bisect, so it can never diverge.
- **Typed arrays**: repricing at many yields reads a `Float64Array` and allocates nothing -> high throughput.
- **Z-spread**: the constant extra yield you add to a government curve so the model price equals the market price. It measures credit/liquidity risk.
- **Elasticity**: slope of ln(quantity) vs ln(price). |e|>1 means raising price loses more volume than it gains in margin. For bonds, real mark-ups are tiny, so fitted elasticity is very large (about -60 in the sample).

## Likely interview questions
- *Why not Decimal/BigInt for money?* Doubles give ~1e-16 relative error; round-trip tests hold to 1e-10 in yield. Rounding happens once at the output boundary (`roundHalfUp`). Trade-off: speed over bit-exact decimal arithmetic. A fixed-point layer is the remediation if regulators require it.
- *How do you know the solver is right?* Property test: price -> yield -> price over 5,000 random bonds, all six day counts, all frequencies.
- *What breaks at 10x load?* Single-threaded Node: use `worker_threads` or horizontal scaling; schedule generation is the hot path for new bonds, so cache `PreparedBond` per (bond, settle).
- *What if the curve date differs from settlement?* We reject it explicitly (INVALID_CURVE) instead of silently mispricing.
- *Why zero runtime dependencies?* Reproducible builds and no supply-chain risk; the lockfile pins only dev tooling.
- *Known simplification*: first-period stubs only short ones; accrual on unadjusted dates; weekends+explicit holidays calendar.

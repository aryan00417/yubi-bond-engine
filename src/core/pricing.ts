import { type Day } from "./date.js";
import { dayCountDays } from "./daycount.js";
import { type Bond } from "./bond.js";
import { EngineError } from "./errors.js";

/**
 * Cash flows remaining after settlement, frozen into typed arrays so that repricing at many
 * yields touches no objects and allocates nothing.
 *
 * Yield convention: street / SIFMA - yield compounded at the coupon frequency f,
 *   dirty = sum_j CF_j / (1 + y/f)^(w + j),  w = days(settle, next coupon) / days(reference period)
 * with simple interest in the final period (single remaining flow).
 */
export interface PreparedBond {
  readonly settle: Day;
  readonly f: number;
  /** Fraction of the current coupon period still to run, in [0, 1]. */
  readonly w: number;
  readonly flows: Float64Array;
  readonly n: number;
  readonly accrued: number;
}

export function prepare(bond: Bond, settle: Day): PreparedBond {
  if (settle < bond.issue) throw new EngineError("SETTLEMENT_BEFORE_ISSUE", "settlement precedes issue date");
  const first = bond.periods.findIndex((p) => p.payDate > settle);
  if (first < 0) throw new EngineError("SETTLEMENT_AT_OR_AFTER_MATURITY", "no cash flows remain after settlement");

  const cur = bond.periods[first]!;
  const dc = bond.dayCount;
  const n = bond.periods.length - first;
  const flows = new Float64Array(n);
  for (let j = 0; j < n; j++) flows[j] = bond.coupons[first + j]!;
  flows[n - 1]! += bond.redemption;

  const total = dayCountDays(dc, cur.refStart, cur.refEnd);
  const w = Math.min(1, Math.max(0, dayCountDays(dc, settle, cur.accrualEnd) / total));

  const accDays = settle > cur.accrualStart ? dayCountDays(dc, cur.accrualStart, Math.min(settle, cur.accrualEnd)) : 0;
  const perDays = dayCountDays(dc, cur.accrualStart, cur.accrualEnd);
  const accrued = perDays > 0 ? (bond.coupons[first]! * accDays) / perDays : 0;

  return { settle, f: bond.frequency, w: Number.isNaN(w) ? 0 : w, flows, n, accrued };
}

export interface PriceBreakdown {
  dirty: number;
  clean: number;
  accrued: number;
}

/** Present value (dirty price per 100 par) at yield y. */
export function dirtyFromYield(p: PreparedBond, y: number): number {
  const { f, w, flows, n } = p;
  if (n === 1) return flows[0]! / (1 + (w * y) / f);
  const v = 1 / (1 + y / f);
  let df = Math.pow(v, w);
  let pv = 0;
  for (let j = 0; j < n; j++) {
    pv += flows[j]! * df;
    df *= v;
  }
  return pv;
}

export function priceFromYield(p: PreparedBond, y: number): PriceBreakdown {
  const dirty = dirtyFromYield(p, y);
  return { dirty, clean: dirty - p.accrued, accrued: p.accrued };
}

function pvAndSlope(p: PreparedBond, y: number): [number, number] {
  const { f, w, flows, n } = p;
  if (n === 1) {
    const a = 1 + (w * y) / f;
    return [flows[0]! / a, (-flows[0]! * (w / f)) / (a * a)];
  }
  const v = 1 / (1 + y / f);
  let df = Math.pow(v, w);
  let pv = 0, d = 0;
  for (let j = 0; j < n; j++) {
    const c = flows[j]! * df;
    pv += c;
    d -= (c * (w + j) * v) / f;
    df *= v;
  }
  return [pv, d];
}

export interface YieldResult {
  yield: number;
  iterations: number;
}

/**
 * Safeguarded Newton-Raphson. PV is strictly decreasing in y for positive flows, so the root is unique
 * and bracketable; any Newton step that leaves the bracket is replaced by bisection. Converges in
 * ~4-6 iterations for ordinary bonds and is guaranteed to terminate.
 */
export function yieldFromClean(p: PreparedBond, cleanPrice: number, guess = 0.05): YieldResult {
  if (!Number.isFinite(cleanPrice) || cleanPrice + p.accrued <= 0) {
    throw new EngineError("INVALID_PRICE", `dirty price must be positive (clean=${cleanPrice}, accrued=${p.accrued})`);
  }
  const target = cleanPrice + p.accrued;
  let lo = -0.999 * p.f;
  let hi = 1;
  if (dirtyFromYield(p, lo) < target) throw new EngineError("YIELD_NOT_BRACKETED", "price too high for any admissible yield");
  while (dirtyFromYield(p, hi) > target) {
    hi *= 2;
    if (hi > 1e4) throw new EngineError("YIELD_NOT_BRACKETED", "price too low for any admissible yield");
  }
  let y = Math.min(hi, Math.max(lo, guess));
  for (let i = 1; i <= 200; i++) {
    const [pv, d] = pvAndSlope(p, y);
    const err = pv - target;
    if (err > 0) lo = y; else hi = y;
    if (Math.abs(err) <= 1e-13 * target) return { yield: y, iterations: i };
    let next = y - err / d;
    if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
    if (Math.abs(next - y) < 1e-15) return { yield: next, iterations: i };
    y = next;
  }
  throw new EngineError("NO_CONVERGENCE", "yield solver did not converge");
}

export interface RiskMeasures {
  macaulay: number;
  modified: number;
  convexity: number;
  /** Price change per 1bp, per 100 par. */
  dv01: number;
}

export function riskAtYield(p: PreparedBond, y: number): RiskMeasures {
  const { f, w, flows, n } = p;
  const dirty = dirtyFromYield(p, y);
  let macaulay: number, convexity: number;
  if (n === 1) {
    const a = 1 + (w * y) / f;
    macaulay = w / f;
    convexity = (2 * macaulay * macaulay) / (a * a);
    const modified = macaulay / a;
    return { macaulay, modified, convexity, dv01: modified * dirty * 1e-4 };
  }
  const v = 1 / (1 + y / f);
  let df = Math.pow(v, w);
  let m = 0, c = 0;
  for (let j = 0; j < n; j++) {
    const pv = flows[j]! * df;
    const t = (w + j) / f;
    m += pv * t;
    c += pv * t * (t + 1 / f);
    df *= v;
  }
  macaulay = m / dirty;
  convexity = (c / dirty) * v * v;
  const modified = macaulay * v;
  return { macaulay, modified, convexity, dv01: modified * dirty * 1e-4 };
}

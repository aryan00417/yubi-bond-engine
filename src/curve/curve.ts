import { type Day, parseISO } from "../core/date.js";
import { type Bond } from "../core/bond.js";
import { prepare, yieldFromClean } from "../core/pricing.js";
import { EngineError } from "../core/errors.js";

export type Interpolation = "LINEAR_ZERO" | "LOG_LINEAR_DF";

export interface CurveSpec {
  valuationDate: string;
  interpolation?: Interpolation;
  /** Continuously-compounded zero rates (decimals) at tenors in years (ACT/365F). */
  points: { tenorYears: number; zeroRate: number }[];
}

/**
 * Zero-rate discount curve. Flat extrapolation of the zero rate outside the node range.
 *  - LINEAR_ZERO:   zero rate linear in time between nodes
 *  - LOG_LINEAR_DF: ln(discount factor) linear in time (== piecewise-constant forward rates)
 */
export class YieldCurve {
  readonly valuation: Day;
  readonly valuationDate: string;
  readonly interpolation: Interpolation;
  private readonly t: number[];
  private readonly r: number[];

  constructor(spec: CurveSpec) {
    this.valuation = parseISO(spec.valuationDate);
    this.valuationDate = spec.valuationDate;
    this.interpolation = spec.interpolation ?? "LINEAR_ZERO";
    if (this.interpolation !== "LINEAR_ZERO" && this.interpolation !== "LOG_LINEAR_DF") {
      throw new EngineError("INVALID_CURVE", `unknown interpolation ${String(spec.interpolation)}`);
    }
    if (!Array.isArray(spec.points) || spec.points.length === 0) throw new EngineError("INVALID_CURVE", "curve needs at least one point");
    this.t = spec.points.map((p) => p.tenorYears);
    this.r = spec.points.map((p) => p.zeroRate);
    for (let i = 0; i < this.t.length; i++) {
      const t = this.t[i]!, r = this.r[i]!;
      if (!Number.isFinite(t) || t <= 0) throw new EngineError("INVALID_CURVE", `tenor must be > 0 (point ${i})`);
      if (!Number.isFinite(r) || r <= -0.5 || r >= 5) throw new EngineError("INVALID_CURVE", `zero rate out of range (point ${i})`);
      if (i > 0 && t <= this.t[i - 1]!) throw new EngineError("INVALID_CURVE", "tenors must be strictly increasing");
    }
  }

  /** Index i such that t[i] <= x < t[i+1] (caller guarantees t[0] < x < t[n-1]). */
  private segment(x: number): number {
    let lo = 0, hi = this.t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.t[mid]! <= x) lo = mid; else hi = mid;
    }
    return lo;
  }

  private lnDf(i: number): number {
    return -this.r[i]! * this.t[i]!;
  }

  discountFactor(x: number): number {
    if (x <= 0) return 1;
    const n = this.t.length;
    if (x <= this.t[0]! || x >= this.t[n - 1]!) return Math.exp(-(x <= this.t[0]! ? this.r[0]! : this.r[n - 1]!) * x);
    const i = this.segment(x);
    const w = (x - this.t[i]!) / (this.t[i + 1]! - this.t[i]!);
    if (this.interpolation === "LINEAR_ZERO") return Math.exp(-(this.r[i]! + w * (this.r[i + 1]! - this.r[i]!)) * x);
    return Math.exp(this.lnDf(i) + w * (this.lnDf(i + 1) - this.lnDf(i)));
  }

  zeroRate(x: number): number {
    if (x <= 0) return this.r[0]!;
    return -Math.log(this.discountFactor(x)) / x;
  }

  /** Parallel shift of every node by dr (decimal). */
  shifted(dr: number): YieldCurve {
    return new YieldCurve({
      valuationDate: this.valuationDate,
      interpolation: this.interpolation,
      points: this.t.map((t, i) => ({ tenorYears: t, zeroRate: this.r[i]! + dr })),
    });
  }
}

export interface CurvePrice {
  dirty: number;
  clean: number;
  accrued: number;
  /** Street-convention YTM that reproduces this clean price. */
  impliedYield?: number;
}

interface Flows { t: Float64Array; cf: Float64Array; accrued: number; settle: Day }

function flowsFor(bond: Bond, settle: Day): Flows {
  const p = prepare(bond, settle);
  const first = bond.periods.findIndex((per) => per.payDate > settle);
  const n = p.n;
  const t = new Float64Array(n), cf = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    t[j] = (bond.periods[first + j]!.payDate - settle) / 365;
    cf[j] = p.flows[j]!;
  }
  return { t, cf, accrued: p.accrued, settle };
}

function requireValuation(curve: YieldCurve, settle: Day) {
  if (curve.valuation !== settle) throw new EngineError("INVALID_CURVE", "settlement date must equal the curve valuation date");
}

/** Price a bond off a discount curve plus a parallel continuously-compounded z-spread. */
export function priceOnCurve(bond: Bond, curve: YieldCurve, settle: Day, zSpread = 0): CurvePrice {
  requireValuation(curve, settle);
  const fl = flowsFor(bond, settle);
  let pv = 0;
  for (let j = 0; j < fl.t.length; j++) pv += fl.cf[j]! * curve.discountFactor(fl.t[j]!) * Math.exp(-zSpread * fl.t[j]!);
  const clean = pv - fl.accrued;
  let impliedYield: number | undefined;
  try { impliedYield = yieldFromClean(prepare(bond, settle), clean).yield; } catch { impliedYield = undefined; }
  return { dirty: pv, clean, accrued: fl.accrued, impliedYield };
}

/** Solve the z-spread that reprices the bond to a market clean price (safeguarded Newton, bracketed). */
export function zSpreadFromPrice(bond: Bond, curve: YieldCurve, settle: Day, cleanPrice: number): { zSpread: number; iterations: number } {
  requireValuation(curve, settle);
  const fl = flowsFor(bond, settle);
  const target = cleanPrice + fl.accrued;
  if (!Number.isFinite(cleanPrice) || target <= 0) throw new EngineError("INVALID_PRICE", "dirty price must be positive");
  const base = new Float64Array(fl.t.length);
  for (let j = 0; j < base.length; j++) base[j] = fl.cf[j]! * curve.discountFactor(fl.t[j]!);
  const f = (s: number): [number, number] => {
    let pv = 0, d = 0;
    for (let j = 0; j < base.length; j++) {
      const c = base[j]! * Math.exp(-s * fl.t[j]!);
      pv += c;
      d -= c * fl.t[j]!;
    }
    return [pv, d];
  };
  let lo = -0.5, hi = 1;
  if (f(lo)[0] < target) throw new EngineError("YIELD_NOT_BRACKETED", "price too high for any admissible spread");
  while (f(hi)[0] > target) { hi *= 2; if (hi > 1e3) throw new EngineError("YIELD_NOT_BRACKETED", "price too low for any admissible spread"); }
  let s = 0;
  for (let i = 1; i <= 200; i++) {
    const [pv, d] = f(s);
    const err = pv - target;
    if (err > 0) lo = s; else hi = s;
    if (Math.abs(err) <= 1e-13 * target) return { zSpread: s, iterations: i };
    let next = s - err / d;
    if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
    if (Math.abs(next - s) < 1e-15) return { zSpread: next, iterations: i };
    s = next;
  }
  throw new EngineError("NO_CONVERGENCE", "z-spread solver did not converge");
}

/** Parallel-shift DV01: dirty price change for a 1bp rise in every curve node (positive number), per 100 par. */
export function curveDv01(bond: Bond, curve: YieldCurve, settle: Day, zSpread = 0): number {
  const up = priceOnCurve(bond, curve.shifted(0.0001), settle, zSpread).dirty;
  const dn = priceOnCurve(bond, curve.shifted(-0.0001), settle, zSpread).dirty;
  return (dn - up) / 2;
}

import { EngineError } from "../core/errors.js";

export interface DemandObs {
  /** Clean price quoted. */
  price: number;
  /** Quantity (face value) investors demanded / traded at that price. */
  quantity: number;
}

/** Midpoint (arc) elasticity between two observations. Negative for a normal downward-sloping demand curve. */
export function arcElasticity(a: DemandObs, b: DemandObs): number {
  if (a.price <= 0 || b.price <= 0 || a.quantity <= 0 || b.quantity <= 0) throw new EngineError("INVALID_OBSERVATIONS", "prices and quantities must be > 0");
  if (a.price === b.price) throw new EngineError("INVALID_OBSERVATIONS", "the two prices must differ");
  const dq = (b.quantity - a.quantity) / ((a.quantity + b.quantity) / 2);
  const dp = (b.price - a.price) / ((a.price + b.price) / 2);
  return dq / dp;
}

export interface ElasticityFit {
  /** Constant price elasticity of demand (slope of ln q on ln p). Normally < 0. */
  elasticity: number;
  intercept: number;
  r2: number;
  stdError: number;
  ci95: [number, number];
  n: number;
}

// Two-sided 95% Student-t critical values, df = 1..30 (df > 30 uses the normal 1.96).
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/**
 * Constant-elasticity demand  q = A * p^e  fitted by OLS on  ln q = ln A + e * ln p.
 * Returns the elasticity e with its standard error and 95% confidence interval.
 */
export function fitConstantElasticity(obs: DemandObs[]): ElasticityFit {
  const n = obs.length;
  if (n < 3) throw new EngineError("INVALID_OBSERVATIONS", "need at least 3 observations");
  const x: number[] = [], y: number[] = [];
  for (const o of obs) {
    if (!Number.isFinite(o.price) || !Number.isFinite(o.quantity) || o.price <= 0 || o.quantity <= 0) {
      throw new EngineError("INVALID_OBSERVATIONS", "prices and quantities must be finite and > 0");
    }
    x.push(Math.log(o.price));
    y.push(Math.log(o.quantity));
  }
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i]! - mx) ** 2;
    sxy += (x[i]! - mx) * (y[i]! - my);
    syy += (y[i]! - my) ** 2;
  }
  if (sxx < 1e-18) throw new EngineError("INVALID_OBSERVATIONS", "prices must not all be identical");
  const e = sxy / sxx;
  const intercept = my - e * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (y[i]! - (intercept + e * x[i]!)) ** 2;
  const df = n - 2;
  const stdError = Math.sqrt(sse / df / sxx);
  const t = df <= 30 ? T95[df - 1]! : 1.96;
  return { elasticity: e, intercept, r2: syy > 0 ? 1 - sse / syy : 1, stdError, ci95: [e - t * stdError, e + t * stdError], n };
}

/** Predicted quantity at a price under the fitted constant-elasticity curve. */
export function demandAt(fit: ElasticityFit, price: number): number {
  return Math.exp(fit.intercept) * Math.pow(price, fit.elasticity);
}

/**
 * Profit-maximising price for a seller with constant marginal cost c facing constant elasticity e:
 *   P* = c * |e| / (|e| - 1)   (Lerner rule). Only exists when demand is elastic (|e| > 1).
 */
export function optimalPrice(elasticity: number, marginalCost: number): number | null {
  const m = Math.abs(elasticity);
  if (!(marginalCost > 0) || m <= 1) return null;
  return (marginalCost * m) / (m - 1);
}

/** Revenue multiplier if price changes by fraction dp (e.g. +0.02): (1+dp)^(1+e). <1 means revenue falls. */
export function revenueMultiplier(elasticity: number, dp: number): number {
  return Math.pow(1 + dp, 1 + elasticity);
}

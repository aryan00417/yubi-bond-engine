import { parseISO, formatISO } from "./core/date.js";
import { type BondSpec, parseBond } from "./core/bond.js";
import { prepare, priceFromYield, yieldFromClean, riskAtYield, type RiskMeasures } from "./core/pricing.js";
import { roundHalfUp } from "./core/rounding.js";
import { EngineError } from "./core/errors.js";

export * from "./core/errors.js";
export type { BondSpec } from "./core/bond.js";
export { YieldCurve, priceOnCurve, zSpreadFromPrice, curveDv01, type CurveSpec } from "./curve/curve.js";
export { fitConstantElasticity, arcElasticity, optimalPrice, revenueMultiplier, demandAt } from "./market/elasticity.js";

export interface PricingResult extends RiskMeasures {
  bondId: string;
  settle: string;
  yield: number;
  cleanPrice: number;
  dirtyPrice: number;
  accruedInterest: number;
  /** Clean price rounded half-up to 6 dp (quotation precision). */
  cleanPriceRounded: number;
  solverIterations?: number;
}

export function priceBond(spec: BondSpec, input: { settle: string; yield: number }): PricingResult {
  const bond = parseBond(spec);
  // 1 + y/f must stay positive or the discount factor is meaningless.
  if (!Number.isFinite(input.yield) || input.yield <= -bond.frequency) {
    throw new EngineError("INVALID_YIELD", `yield must be finite and > -${bond.frequency} (i.e. -${bond.frequency * 100}%)`);
  }
  const p = prepare(bond, parseISO(input.settle));
  const { dirty, clean, accrued } = priceFromYield(p, input.yield);
  return build(spec.id, input.settle, input.yield, dirty, clean, accrued, riskAtYield(p, input.yield));
}

export function yieldFromPrice(spec: BondSpec, input: { settle: string; cleanPrice: number }): PricingResult {
  const bond = parseBond(spec);
  const p = prepare(bond, parseISO(input.settle));
  const r = yieldFromClean(p, input.cleanPrice);
  const res = build(spec.id, input.settle, r.yield, input.cleanPrice + p.accrued, input.cleanPrice, p.accrued, riskAtYield(p, r.yield));
  res.solverIterations = r.iterations;
  return res;
}

export function cashflows(spec: BondSpec, settle: string) {
  const bond = parseBond(spec);
  const s = parseISO(settle);
  return bond.periods
    .map((per, i) => ({
      payDate: formatISO(per.payDate),
      accrualStart: formatISO(per.accrualStart),
      accrualEnd: formatISO(per.accrualEnd),
      coupon: bond.coupons[i]!,
      principal: i === bond.periods.length - 1 ? bond.redemption : 0,
      payDateRaw: per.payDate,
    }))
    .filter((c) => c.payDateRaw > s)
    .map(({ payDateRaw: _omit, ...rest }) => rest);
}

function build(bondId: string, settle: string, y: number, dirty: number, clean: number, accrued: number, risk: RiskMeasures): PricingResult {
  return { bondId, settle, yield: y, cleanPrice: clean, dirtyPrice: dirty, accruedInterest: accrued, cleanPriceRounded: roundHalfUp(clean, 6), ...risk };
}

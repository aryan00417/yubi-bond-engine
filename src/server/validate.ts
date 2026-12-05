import { EngineError } from "../core/errors.js";
import type { BondSpec } from "../core/bond.js";
import type { CurveSpec } from "../curve/curve.js";
import type { DemandObs } from "../market/elasticity.js";

const DAYCOUNTS = ["30/360US", "30E/360", "ACT/360", "ACT/365F", "ACT/ACT-ISDA", "ACT/ACT-ICMA"];
const BDCS = ["NONE", "FOLLOWING", "MODIFIED_FOLLOWING", "PRECEDING"];
const FREQS = [1, 2, 4, 12];

const bad = (msg: string): never => { throw new EngineError("INVALID_SPEC", msg); };

export function asObject(v: unknown, name: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return bad(`${name} must be an object`);
  return v as Record<string, unknown>;
}
export function asString(v: unknown, name: string, max = 200): string {
  if (typeof v !== "string" || v.length === 0 || v.length > max) return bad(`${name} must be a non-empty string (<= ${max} chars)`);
  return v;
}
export function asNumber(v: unknown, name: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return bad(`${name} must be a finite number`);
  return v;
}

export function parseSpec(v: unknown): BondSpec {
  const o = asObject(v, "spec");
  const frequency = asNumber(o.frequency, "spec.frequency");
  if (!FREQS.includes(frequency)) bad("spec.frequency must be one of 1, 2, 4, 12");
  const dayCount = asString(o.dayCount, "spec.dayCount");
  if (!DAYCOUNTS.includes(dayCount)) bad(`spec.dayCount must be one of ${DAYCOUNTS.join(", ")}`);
  const spec: BondSpec = {
    id: asString(o.id, "spec.id", 100),
    couponRate: asNumber(o.couponRate, "spec.couponRate"),
    frequency: frequency as BondSpec["frequency"],
    dayCount: dayCount as BondSpec["dayCount"],
    issueDate: asString(o.issueDate, "spec.issueDate", 10),
    maturityDate: asString(o.maturityDate, "spec.maturityDate", 10),
  };
  if (o.redemption !== undefined) spec.redemption = asNumber(o.redemption, "spec.redemption");
  if (o.businessDayConvention !== undefined) {
    const b = asString(o.businessDayConvention, "spec.businessDayConvention");
    if (!BDCS.includes(b)) bad(`spec.businessDayConvention must be one of ${BDCS.join(", ")}`);
    spec.businessDayConvention = b as NonNullable<BondSpec["businessDayConvention"]>;
  }
  if (o.endOfMonth !== undefined) {
    if (typeof o.endOfMonth !== "boolean") bad("spec.endOfMonth must be boolean");
    spec.endOfMonth = o.endOfMonth as boolean;
  }
  if (o.holidays !== undefined) {
    if (!Array.isArray(o.holidays) || o.holidays.length > 2000) bad("spec.holidays must be an array (<= 2000)");
    spec.holidays = (o.holidays as unknown[]).map((h, i) => asString(h, `spec.holidays[${i}]`, 10));
  }
  return spec;
}

export function parseCurve(v: unknown): CurveSpec {
  const o = asObject(v, "curve");
  if (!Array.isArray(o.points) || o.points.length < 1 || o.points.length > 200) throw new EngineError("INVALID_CURVE", "curve.points must have 1..200 entries");
  const curve: CurveSpec = {
    valuationDate: asString(o.valuationDate, "curve.valuationDate", 10),
    points: (o.points as unknown[]).map((p, i) => {
      const q = asObject(p, `curve.points[${i}]`);
      return { tenorYears: asNumber(q.tenorYears, `curve.points[${i}].tenorYears`), zeroRate: asNumber(q.zeroRate, `curve.points[${i}].zeroRate`) };
    }),
  };
  if (o.interpolation !== undefined) curve.interpolation = asString(o.interpolation, "curve.interpolation") as CurveSpec["interpolation"];
  return curve;
}

export function parseObservations(v: unknown): DemandObs[] {
  if (!Array.isArray(v) || v.length < 3 || v.length > 10000) throw new EngineError("INVALID_OBSERVATIONS", "observations must have 3..10000 entries");
  return v.map((x, i) => {
    const o = asObject(x, `observations[${i}]`);
    return { price: asNumber(o.price, `observations[${i}].price`), quantity: asNumber(o.quantity, `observations[${i}].quantity`) };
  });
}

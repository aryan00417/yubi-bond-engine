import { type Day, parseISO, isLastDayOfMonth } from "./date.js";
import { type DayCountConvention, yearFraction } from "./daycount.js";
import { type BusinessDayConvention, makeCalendar } from "./calendar.js";
import { type Period, buildSchedule } from "./schedule.js";
import { EngineError } from "./errors.js";

/** Term sheet as it arrives at the API boundary (all amounts per 100 of par). */
export interface BondSpec {
  id: string;
  /** Annual coupon rate as a decimal, e.g. 0.0725 for 7.25%. */
  couponRate: number;
  frequency: 1 | 2 | 4 | 12;
  dayCount: DayCountConvention;
  issueDate: string;
  maturityDate: string;
  /** Redemption per 100 par. Default 100. */
  redemption?: number;
  businessDayConvention?: BusinessDayConvention;
  holidays?: string[];
  /** Default: true iff maturity is the last day of its month. */
  endOfMonth?: boolean;
}

export interface Bond {
  id: string;
  couponRate: number;
  frequency: number;
  dayCount: DayCountConvention;
  issue: Day;
  maturity: Day;
  redemption: number;
  periods: Period[];
  /** Coupon per 100 par for each period (parallel to `periods`). */
  coupons: number[];
}

export function parseBond(spec: BondSpec): Bond {
  if (!Number.isFinite(spec.couponRate) || spec.couponRate < 0 || spec.couponRate > 1) {
    throw new EngineError("INVALID_SPEC", `couponRate must be a decimal in [0,1], got ${spec.couponRate}`);
  }
  const redemption = spec.redemption ?? 100;
  if (!Number.isFinite(redemption) || redemption <= 0) throw new EngineError("INVALID_SPEC", "redemption must be > 0");
  const issue = parseISO(spec.issueDate);
  const maturity = parseISO(spec.maturityDate);
  if (maturity <= issue) throw new EngineError("INVALID_SPEC", "maturityDate must be after issueDate");

  const periods = buildSchedule({
    issue,
    maturity,
    frequency: spec.frequency,
    eom: spec.endOfMonth ?? isLastDayOfMonth(maturity),
    bdc: spec.businessDayConvention ?? "FOLLOWING",
    calendar: makeCalendar(spec.holidays ?? []),
  });
  const coupons = periods.map(
    (p) =>
      100 *
      spec.couponRate *
      yearFraction(spec.dayCount, p.accrualStart, p.accrualEnd, {
        refStart: p.refStart,
        refEnd: p.refEnd,
        frequency: spec.frequency,
      }),
  );
  return { id: spec.id, couponRate: spec.couponRate, frequency: spec.frequency, dayCount: spec.dayCount, issue, maturity, redemption, periods, coupons };
}

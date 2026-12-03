import { type Day, addMonths } from "./date.js";
import { type BusinessDayConvention, type Calendar, adjust } from "./calendar.js";
import { EngineError } from "./errors.js";

export interface Period {
  /** Unadjusted accrual start (issue date for a short first stub). */
  accrualStart: Day;
  /** Unadjusted accrual end == nominal coupon date. */
  accrualEnd: Day;
  /** Nominal regular period containing this period (used by ACT/ACT-ICMA and fractional-period maths). */
  refStart: Day;
  refEnd: Day;
  /** Business-day-adjusted payment date. */
  payDate: Day;
}

export interface ScheduleInput {
  issue: Day;
  maturity: Day;
  frequency: number;
  eom: boolean;
  bdc: BusinessDayConvention;
  calendar: Calendar;
}

/**
 * Backward generation from maturity: every nominal date is computed directly from maturity
 * (never iteratively) so month-end clamping cannot drift. A short first stub is supported.
 */
export function buildSchedule(s: ScheduleInput): Period[] {
  if (![1, 2, 4, 12].includes(s.frequency)) throw new EngineError("INVALID_SPEC", `unsupported frequency ${s.frequency}`);
  const months = 12 / s.frequency;
  const nominal = (k: number) => addMonths(s.maturity, -k * months, s.eom);
  const out: Period[] = [];
  for (let k = 0; k < 2400; k++) {
    const end = nominal(k);
    const refStart = nominal(k + 1);
    out.push({
      accrualStart: Math.max(refStart, s.issue),
      accrualEnd: end,
      refStart,
      refEnd: end,
      payDate: adjust(end, s.bdc, s.calendar),
    });
    if (refStart <= s.issue) break;
  }
  return out.reverse();
}

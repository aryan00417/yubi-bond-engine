import { EngineError } from "./errors.js";

/** A calendar date as integer days since 1970-01-01 (proleptic Gregorian). Timezone-free by construction. */
export type Day = number;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function daysInMonth(y: number, m: number): number {
  return m === 2 && isLeap(y) ? 29 : MONTH_DAYS[m - 1]!;
}

/** Howard Hinnant's days_from_civil. */
export function toDay(y: number, m: number, d: number): Day {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDay(n: Day): { y: number; m: number; d: number } {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

export function parseISO(s: string): Day {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new EngineError("INVALID_DATE", `expected YYYY-MM-DD, got "${s}"`);
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) {
    throw new EngineError("INVALID_DATE", `"${s}" is not a real calendar date`);
  }
  return toDay(y, mo, d);
}

export function formatISO(n: Day): string {
  const { y, m, d } = fromDay(n);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 0 = Sunday ... 6 = Saturday. 1970-01-01 was a Thursday. */
export const weekday = (n: Day): number => (((n + 4) % 7) + 7) % 7;

export function isLastDayOfMonth(n: Day): boolean {
  const { y, m, d } = fromDay(n);
  return d === daysInMonth(y, m);
}

/** Add calendar months. With eom=true, a last-day-of-month input stays on the last day of the target month. */
export function addMonths(n: Day, months: number, eom = false): Day {
  const { y, m, d } = fromDay(n);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  const dim = daysInMonth(ny, nm);
  const nd = eom && d === daysInMonth(y, m) ? dim : Math.min(d, dim);
  return toDay(ny, nm, nd);
}

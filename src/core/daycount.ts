import { type Day, fromDay, toDay, daysInMonth } from "./date.js";
import { EngineError } from "./errors.js";

export type DayCountConvention =
  | "30/360US"
  | "30E/360"
  | "ACT/360"
  | "ACT/365F"
  | "ACT/ACT-ISDA"
  | "ACT/ACT-ICMA";

export interface RefPeriod {
  refStart: Day;
  refEnd: Day;
  frequency: number;
}

function days30360(conv: "30/360US" | "30E/360", a: Day, b: Day): number {
  const A = fromDay(a), B = fromDay(b);
  let d1 = A.d, d2 = B.d;
  if (conv === "30E/360") {
    d1 = Math.min(d1, 30);
    d2 = Math.min(d2, 30);
  } else {
    const aFebEnd = A.m === 2 && A.d === daysInMonth(A.y, 2);
    const bFebEnd = B.m === 2 && B.d === daysInMonth(B.y, 2);
    if (aFebEnd && bFebEnd) d2 = 30;
    if (aFebEnd) d1 = 30;
    if (d2 === 31 && d1 >= 30) d2 = 30;
    if (d1 === 31) d1 = 30;
  }
  return 360 * (B.y - A.y) + 30 * (B.m - A.m) + (d2 - d1);
}

/** The day-count numerator for the convention (30/360 days for 30-bases, actual days otherwise). */
export function dayCountDays(conv: DayCountConvention, a: Day, b: Day): number {
  return conv === "30/360US" || conv === "30E/360" ? days30360(conv, a, b) : b - a;
}

export function yearFraction(conv: DayCountConvention, a: Day, b: Day, ref?: RefPeriod): number {
  switch (conv) {
    case "30/360US":
    case "30E/360":
      return days30360(conv, a, b) / 360;
    case "ACT/360":
      return (b - a) / 360;
    case "ACT/365F":
      return (b - a) / 365;
    case "ACT/ACT-ISDA": {
      if (b === a) return 0;
      const A = fromDay(a), B = fromDay(b);
      const denom = (y: number) => (daysInMonth(y, 2) === 29 ? 366 : 365);
      if (A.y === B.y) return (b - a) / denom(A.y);
      const endY1 = toDay(A.y + 1, 1, 1);
      const startY2 = toDay(B.y, 1, 1);
      return (endY1 - a) / denom(A.y) + (B.y - A.y - 1) + (b - startY2) / denom(B.y);
    }
    case "ACT/ACT-ICMA": {
      if (!ref) throw new EngineError("INVALID_SPEC", "ACT/ACT-ICMA requires a reference period");
      return (b - a) / (ref.frequency * (ref.refEnd - ref.refStart));
    }
  }
}

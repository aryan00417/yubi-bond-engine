import { type Day, parseISO, weekday, fromDay } from "./date.js";

export type BusinessDayConvention = "NONE" | "FOLLOWING" | "MODIFIED_FOLLOWING" | "PRECEDING";

export interface Calendar {
  isBusinessDay(d: Day): boolean;
}

/** Saturday/Sunday weekends plus an explicit holiday list (ISO strings). */
export function makeCalendar(holidays: readonly string[] = []): Calendar {
  const set = new Set(holidays.map(parseISO));
  return {
    isBusinessDay: (d) => {
      const w = weekday(d);
      return w !== 0 && w !== 6 && !set.has(d);
    },
  };
}

export function adjust(d: Day, conv: BusinessDayConvention, cal: Calendar): Day {
  if (conv === "NONE" || cal.isBusinessDay(d)) return d;
  const step = (dir: 1 | -1): Day => {
    let x = d;
    for (let i = 0; i < 366 && !cal.isBusinessDay(x); i++) x += dir;
    return x;
  };
  if (conv === "FOLLOWING") return step(1);
  if (conv === "PRECEDING") return step(-1);
  const fwd = step(1);
  return fromDay(fwd).m === fromDay(d).m ? fwd : step(-1);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { toDay, fromDay, parseISO, formatISO, weekday, addMonths } from "../src/core/date.js";
import { yearFraction, dayCountDays } from "../src/core/daycount.js";
import { adjust, makeCalendar } from "../src/core/calendar.js";
import { EngineError } from "../src/core/errors.js";

test("date: toDay/fromDay round-trip over 1900-2200", () => {
  for (let n = toDay(1900, 1, 1); n <= toDay(2200, 12, 31); n++) {
    const { y, m, d } = fromDay(n);
    assert.equal(toDay(y, m, d), n);
  }
});

test("date: epoch and weekday anchors", () => {
  assert.equal(parseISO("1970-01-01"), 0);
  assert.equal(weekday(parseISO("2026-12-03")), 4); // Thursday
  assert.equal(formatISO(parseISO("2024-02-29")), "2024-02-29");
});

test("date: rejects impossible dates", () => {
  for (const s of ["2023-02-29", "2026-13-01", "2026-00-10", "26-01-01", "2026-04-31"]) {
    assert.throws(() => parseISO(s), (e) => e instanceof EngineError && e.code === "INVALID_DATE");
  }
});

test("date: addMonths end-of-month handling", () => {
  assert.equal(formatISO(addMonths(parseISO("2026-08-31"), -6, true)), "2026-02-28");
  assert.equal(formatISO(addMonths(parseISO("2024-08-31"), -6, true)), "2024-02-29");
  assert.equal(formatISO(addMonths(parseISO("2026-08-30"), -6, false)), "2026-02-28");
});

test("30/360US: month-end and February rules", () => {
  const d = (s: string) => parseISO(s);
  assert.equal(dayCountDays("30/360US", d("2026-01-31"), d("2026-03-31")), 60);
  assert.equal(dayCountDays("30/360US", d("2026-02-28"), d("2026-08-31")), 180); // Feb-EOM start -> d1=30
  assert.equal(dayCountDays("30/360US", d("2026-01-15"), d("2026-07-15")), 180);
  assert.equal(dayCountDays("30E/360", d("2026-01-30"), d("2026-03-31")), 60);
});

test("ACT/ACT-ISDA: published ISDA example 2003-11-01 -> 2004-05-01 = 0.497724", () => {
  const yf = yearFraction("ACT/ACT-ISDA", parseISO("2003-11-01"), parseISO("2004-05-01"));
  assert.equal(yf.toFixed(6), "0.497724");
});

test("ACT/360, ACT/365F, ACT/ACT-ICMA", () => {
  const a = parseISO("2026-01-15"), b = parseISO("2026-07-15");
  assert.equal(yearFraction("ACT/360", a, b), 181 / 360);
  assert.equal(yearFraction("ACT/365F", a, b), 181 / 365);
  assert.equal(yearFraction("ACT/ACT-ICMA", a, b, { refStart: a, refEnd: b, frequency: 2 }), 0.5);
  assert.throws(() => yearFraction("ACT/ACT-ICMA", a, b), EngineError);
});

test("business-day adjustment", () => {
  const cal = makeCalendar(["2026-12-25"]);
  const sat = parseISO("2026-12-05");
  assert.equal(formatISO(adjust(sat, "FOLLOWING", cal)), "2026-12-07");
  assert.equal(formatISO(adjust(sat, "PRECEDING", cal)), "2026-12-04");
  assert.equal(formatISO(adjust(parseISO("2026-12-25"), "FOLLOWING", cal)), "2026-12-28");
  // Month-end Saturday: modified following must not cross into next month
  assert.equal(formatISO(adjust(parseISO("2026-10-31"), "MODIFIED_FOLLOWING", cal)), "2026-10-30");
  assert.equal(formatISO(adjust(sat, "NONE", cal)), "2026-12-05");
});

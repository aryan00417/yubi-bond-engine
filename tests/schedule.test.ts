import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBond } from "../src/core/bond.js";
import { formatISO } from "../src/core/date.js";

const base = { id: "T", couponRate: 0.05, frequency: 2 as const, dayCount: "30/360US" as const };

test("10y semi bond has 20 periods, contiguous and regular", () => {
  const b = parseBond({ ...base, issueDate: "2026-01-15", maturityDate: "2036-01-15" });
  assert.equal(b.periods.length, 20);
  for (let i = 1; i < b.periods.length; i++) assert.equal(b.periods[i]!.accrualStart, b.periods[i - 1]!.accrualEnd);
});

test("end-of-month maturity keeps month-end coupon dates (no drift)", () => {
  const b = parseBond({ ...base, issueDate: "2025-08-31", maturityDate: "2027-08-31" });
  assert.deepEqual(b.periods.map((p) => formatISO(p.accrualEnd)), ["2026-02-28", "2026-08-31", "2027-02-28", "2027-08-31"]);
});

test("short first stub: first period starts at issue, shorter than nominal", () => {
  const b = parseBond({ ...base, issueDate: "2026-10-20", maturityDate: "2030-06-30" });
  const first = b.periods[0]!;
  assert.equal(formatISO(first.accrualStart), "2026-10-20");
  assert.equal(formatISO(first.accrualEnd), "2026-12-31");
  assert.ok(first.accrualStart > first.refStart);
  assert.ok(b.coupons[0]! < b.coupons[1]!);
});

test("weekend maturity pays on next business day but accrues on unadjusted date", () => {
  const b = parseBond({ ...base, frequency: 4, issueDate: "2025-03-01", maturityDate: "2028-09-30" });
  const last = b.periods[b.periods.length - 1]!;
  assert.equal(formatISO(last.accrualEnd), "2028-09-30"); // Saturday
  assert.equal(formatISO(last.payDate), "2028-10-02"); // Monday
});

test("invalid specs are rejected", () => {
  assert.throws(() => parseBond({ ...base, issueDate: "2030-01-01", maturityDate: "2029-01-01" }));
  assert.throws(() => parseBond({ ...base, couponRate: -0.01, issueDate: "2026-01-01", maturityDate: "2030-01-01" }));
  assert.throws(() => parseBond({ ...base, couponRate: 5, issueDate: "2026-01-01", maturityDate: "2030-01-01" }));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { priceBond, yieldFromPrice, cashflows, EngineError, type BondSpec } from "../src/index.js";
import { parseBond } from "../src/core/bond.js";
import { parseISO } from "../src/core/date.js";
import { prepare, dirtyFromYield, riskAtYield, yieldFromClean } from "../src/core/pricing.js";

const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b} (tol ${tol})`);

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const par10: BondSpec = { id: "PAR", couponRate: 0.05, frequency: 2, dayCount: "30/360US", issueDate: "2026-01-15", maturityDate: "2036-01-15" };

test("INVARIANT: par bond priced at its coupon yield on issue date is exactly 100", () => {
  const r = priceBond(par10, { settle: "2026-01-15", yield: 0.05 });
  close(r.cleanPrice, 100, 1e-10);
  assert.equal(r.accruedInterest, 0);
});

test("INVARIANT: on a coupon date clean == dirty (accrued = 0) and price is above par when yield < coupon", () => {
  const r = priceBond(par10, { settle: "2027-01-15", yield: 0.04 });
  assert.equal(r.accruedInterest, 0);
  assert.equal(r.cleanPrice, r.dirtyPrice);
  assert.ok(r.cleanPrice > 100);
});

test("zero-coupon matches closed form 100 / (1 + y/f)^(f*T)", () => {
  const spec: BondSpec = { id: "Z", couponRate: 0, frequency: 2, dayCount: "30/360US", issueDate: "2026-01-15", maturityDate: "2031-01-15" };
  const r = priceBond(spec, { settle: "2026-01-15", yield: 0.06 });
  close(r.cleanPrice, 100 / Math.pow(1.03, 10), 1e-10);
});

test("accrued interest: 30/360, 2.5 coupon, 2 months into a semi period", () => {
  const r = priceBond(par10, { settle: "2026-03-15", yield: 0.05 });
  close(r.accruedInterest, 100 * 0.05 * 60 / 360, 1e-12);
});

test("single remaining flow uses simple-interest discounting", () => {
  const r = priceBond(par10, { settle: "2035-10-15", yield: 0.05 });
  const w = 90 / 180;
  close(r.dirtyPrice, 102.5 / (1 + (w * 0.05) / 2), 1e-12);
});

test("INVARIANT: price is strictly decreasing in yield (convexity positive)", () => {
  const b = parseBond(par10);
  const p = prepare(b, parseISO("2026-06-01"));
  let prev = Infinity;
  for (let y = -0.02; y <= 0.4; y += 0.0025) {
    const v = dirtyFromYield(p, y);
    assert.ok(v < prev, `not monotone at y=${y}`);
    prev = v;
  }
});

test("INVARIANT: price -> yield -> price round-trip over 5,000 random bonds/yields (seeded)", () => {
  const rnd = mulberry32(2026);
  const dcs = ["30/360US", "30E/360", "ACT/360", "ACT/365F", "ACT/ACT-ISDA", "ACT/ACT-ICMA"] as const;
  const freqs = [1, 2, 4, 12] as const;
  let worst = 0;
  for (let i = 0; i < 5000; i++) {
    const issueY = 2015 + Math.floor(rnd() * 10);
    const tenor = 1 + Math.floor(rnd() * 30);
    const spec: BondSpec = {
      id: `R${i}`,
      couponRate: Math.round(rnd() * 1400) / 10000,
      frequency: freqs[Math.floor(rnd() * 4)]!,
      dayCount: dcs[Math.floor(rnd() * 6)]!,
      issueDate: `${issueY}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`,
      maturityDate: `${issueY + tenor}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`,
    };
    const settle = `${issueY + Math.floor(rnd() * tenor * 0.5)}-06-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
    const y = -0.01 + rnd() * 0.3;
    let fwd;
    try { fwd = priceBond(spec, { settle, yield: y }); } catch (e) { if (e instanceof EngineError) continue; throw e; }
    const back = yieldFromPrice(spec, { settle, cleanPrice: fwd.cleanPrice });
    worst = Math.max(worst, Math.abs(back.yield - y));
  }
  assert.ok(worst < 1e-9, `worst round-trip yield error ${worst}`);
});

test("risk: DV01 and convexity agree with bump-and-reprice", () => {
  const b = parseBond({ ...par10, maturityDate: "2046-01-15" });
  const p = prepare(b, parseISO("2026-05-20"));
  const y = 0.06, h = 1e-5;
  const up = dirtyFromYield(p, y + h), dn = dirtyFromYield(p, y - h), mid = dirtyFromYield(p, y);
  const r = riskAtYield(p, y);
  close(r.modified, -(up - dn) / (2 * h) / mid, 1e-6, "modified duration");
  close(r.convexity, (up - 2 * mid + dn) / (h * h) / mid, 1e-3, "convexity");
  close(r.dv01, (dn - up) / 2 * (1e-4 / h), 1e-6, "dv01");
  assert.ok(r.macaulay > r.modified);
});

test("zero-coupon: Macaulay duration equals time to maturity", () => {
  const spec: BondSpec = { id: "Z", couponRate: 0, frequency: 2, dayCount: "30/360US", issueDate: "2026-01-15", maturityDate: "2036-01-15" };
  const r = priceBond(spec, { settle: "2026-01-15", yield: 0.05 });
  close(r.macaulay, 10, 1e-10);
});

test("EDGE: negative and very high yields still solve", () => {
  const b = parseBond(par10);
  const p = prepare(b, parseISO("2026-06-01"));
  for (const y of [-0.05, -0.5, 0.0, 1.5, 9.0]) {
    const price = dirtyFromYield(p, y) - p.accrued;
    close(yieldFromClean(p, price).yield, y, 1e-9, `y=${y}`);
  }
});

test("EDGE: deep discount / premium prices and solver safety", () => {
  const p = prepare(parseBond(par10), parseISO("2026-06-01"));
  assert.ok(yieldFromClean(p, 5).yield > 0.5);
  assert.ok(yieldFromClean(p, 300).yield < 0);
});

test("EDGE: invalid inputs raise typed errors", () => {
  const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as EngineError).code; } return "none"; };
  assert.equal(code(() => priceBond(par10, { settle: "2025-12-31", yield: 0.05 })), "SETTLEMENT_BEFORE_ISSUE");
  assert.equal(code(() => priceBond(par10, { settle: "2036-01-15", yield: 0.05 })), "SETTLEMENT_AT_OR_AFTER_MATURITY");
  assert.equal(code(() => yieldFromPrice(par10, { settle: "2026-06-01", cleanPrice: -5 })), "INVALID_PRICE");
  assert.equal(code(() => yieldFromPrice(par10, { settle: "2026-06-01", cleanPrice: Number.NaN })), "INVALID_PRICE");
  assert.equal(code(() => priceBond(par10, { settle: "2026-02-30", yield: 0.05 })), "INVALID_DATE");
});

test("DETERMINISM: identical inputs give bit-identical outputs", () => {
  const a = priceBond(par10, { settle: "2026-08-09", yield: 0.0537 });
  const b = priceBond(par10, { settle: "2026-08-09", yield: 0.0537 });
  assert.deepEqual(a, b);
});

test("cashflows: only future flows, principal on last", () => {
  const cf = cashflows(par10, "2030-01-15");
  assert.equal(cf.length, 12);
  assert.equal(cf[cf.length - 1]!.principal, 100);
  assert.equal(cf[0]!.principal, 0);
});

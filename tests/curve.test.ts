import { test } from "node:test";
import assert from "node:assert/strict";
import { YieldCurve, priceOnCurve, zSpreadFromPrice, curveDv01 } from "../src/curve/curve.js";
import { parseBond, type BondSpec } from "../src/core/bond.js";
import { parseISO } from "../src/core/date.js";
import { EngineError } from "../src/core/errors.js";

const close = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const pts = [{ tenorYears: 1, zeroRate: 0.05 }, { tenorYears: 2, zeroRate: 0.055 }, { tenorYears: 5, zeroRate: 0.06 }, { tenorYears: 10, zeroRate: 0.065 }];
const spec: BondSpec = { id: "C", couponRate: 0.06, frequency: 2, dayCount: "30/360US", issueDate: "2026-06-15", maturityDate: "2031-06-15" };
const settleISO = "2026-12-04";

test("curve: exact at nodes, both interpolators", () => {
  for (const interpolation of ["LINEAR_ZERO", "LOG_LINEAR_DF"] as const) {
    const c = new YieldCurve({ valuationDate: settleISO, interpolation, points: pts });
    for (const p of pts) close(c.zeroRate(p.tenorYears), p.zeroRate, 1e-12, interpolation);
  }
});

test("INVARIANT: discount factors are in (0,1], and decreasing for a positive-rate curve", () => {
  for (const interpolation of ["LINEAR_ZERO", "LOG_LINEAR_DF"] as const) {
    const c = new YieldCurve({ valuationDate: settleISO, interpolation, points: pts });
    let prev = 1;
    for (let t = 0.01; t <= 40; t += 0.05) {
      const df = c.discountFactor(t);
      assert.ok(df > 0 && df <= 1 && df <= prev + 1e-15, `t=${t}`);
      prev = df;
    }
  }
  assert.equal(new YieldCurve({ valuationDate: settleISO, points: pts }).discountFactor(0), 1);
});

test("curve: flat extrapolation outside the node range", () => {
  const c = new YieldCurve({ valuationDate: settleISO, points: pts });
  close(c.zeroRate(0.1), 0.05, 1e-12);
  close(c.zeroRate(50), 0.065, 1e-12);
});

test("INVARIANT: flat curve + zero spread equals discounting every flow at exp(-r t)", () => {
  const c = new YieldCurve({ valuationDate: settleISO, points: [{ tenorYears: 1, zeroRate: 0.05 }, { tenorYears: 30, zeroRate: 0.05 }] });
  const bond = parseBond(spec);
  const r = priceOnCurve(bond, c, parseISO(settleISO), 0);
  let manual = 0;
  const s = parseISO(settleISO);
  const first = bond.periods.findIndex((p) => p.payDate > s);
  for (let j = first; j < bond.periods.length; j++) {
    manual += (bond.coupons[j]! + (j === bond.periods.length - 1 ? 100 : 0)) * Math.exp(-0.05 * ((bond.periods[j]!.payDate - s) / 365));
  }
  close(r.dirty, manual, 1e-10);
  assert.ok(r.impliedYield !== undefined && Math.abs(r.impliedYield - 0.05) < 0.003);
});

test("INVARIANT: price strictly decreases in spread; z-spread round-trips", () => {
  const c = new YieldCurve({ valuationDate: settleISO, interpolation: "LOG_LINEAR_DF", points: pts });
  const bond = parseBond(spec);
  const s = parseISO(settleISO);
  let prev = Infinity;
  for (let z = -0.02; z <= 0.2; z += 0.005) {
    const p = priceOnCurve(bond, c, s, z).clean;
    assert.ok(p < prev);
    prev = p;
  }
  for (const z of [-0.01, 0, 0.0125, 0.08, 0.5]) {
    const px = priceOnCurve(bond, c, s, z).clean;
    close(zSpreadFromPrice(bond, c, s, px).zSpread, z, 1e-10, `z=${z}`);
  }
});

test("curve DV01 is positive and close to the bond's modified-duration DV01", () => {
  const c = new YieldCurve({ valuationDate: settleISO, points: pts });
  const bond = parseBond(spec);
  const d = curveDv01(bond, c, parseISO(settleISO));
  assert.ok(d > 0.02 && d < 0.06, `dv01 ${d}`);
});

test("EDGE: invalid curves and mismatched valuation date are rejected", () => {
  const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as EngineError).code; } return "none"; };
  assert.equal(code(() => new YieldCurve({ valuationDate: settleISO, points: [] })), "INVALID_CURVE");
  assert.equal(code(() => new YieldCurve({ valuationDate: settleISO, points: [{ tenorYears: 2, zeroRate: 0.05 }, { tenorYears: 1, zeroRate: 0.05 }] })), "INVALID_CURVE");
  assert.equal(code(() => new YieldCurve({ valuationDate: settleISO, points: [{ tenorYears: 1, zeroRate: 7 }] })), "INVALID_CURVE");
  assert.equal(code(() => new YieldCurve({ valuationDate: "2026-02-30", points: pts })), "INVALID_DATE");
  const c = new YieldCurve({ valuationDate: settleISO, points: pts });
  assert.equal(code(() => priceOnCurve(parseBond(spec), c, parseISO("2026-12-05"))), "INVALID_CURVE");
});

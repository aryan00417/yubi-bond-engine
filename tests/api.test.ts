import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type http from "node:http";
import { createServer } from "../src/server/app.js";

let server: http.Server;
let base = "";
before(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => server.close(() => r())));

const spec = { id: "API", couponRate: 0.05, frequency: 2, dayCount: "30/360US", issueDate: "2026-01-15", maturityDate: "2036-01-15" };
const post = (path: string, body: unknown) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("GET /api/health", async () => {
  const r = await fetch(base + "/api/health");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: "ok" });
});

test("POST /api/price returns par = 100 at coupon yield on issue date", async () => {
  const r = await post("/api/price", { spec, settle: "2026-01-15", yield: 0.05 });
  assert.equal(r.status, 200);
  const j = (await r.json()) as { cleanPrice: number };
  assert.ok(Math.abs(j.cleanPrice - 100) < 1e-10);
});

test("POST /api/yield inverts /api/price", async () => {
  const p = (await (await post("/api/price", { spec, settle: "2027-03-20", yield: 0.0612 })).json()) as { cleanPrice: number };
  const y = (await (await post("/api/yield", { spec, settle: "2027-03-20", cleanPrice: p.cleanPrice })).json()) as { yield: number };
  assert.ok(Math.abs(y.yield - 0.0612) < 1e-10);
});

test("batch isolates per-item failures", async () => {
  const r = await post("/api/price/batch", { items: [
    { spec, settle: "2026-06-01", yield: 0.05 },
    { spec, settle: "2026-06-01", cleanPrice: 99 },
    { spec, settle: "2020-01-01", yield: 0.05 },
  ] });
  const j = (await r.json()) as { ok: number; failed: number; results: { ok: boolean; error?: { code: string } }[] };
  assert.equal(r.status, 200);
  assert.equal(j.ok, 2);
  assert.equal(j.failed, 1);
  assert.equal(j.results[2]!.error!.code, "SETTLEMENT_BEFORE_ISSUE");
});

test("curve endpoint: price then recover the z-spread", async () => {
  const curve = { valuationDate: "2026-12-04", interpolation: "LOG_LINEAR_DF", points: [{ tenorYears: 1, zeroRate: 0.05 }, { tenorYears: 10, zeroRate: 0.065 }] };
  const a = (await (await post("/api/curve/price", { spec, curve, zSpread: 0.012 })).json()) as { clean: number };
  const b = (await (await post("/api/curve/price", { spec, curve, cleanPrice: a.clean })).json()) as { zSpread: number };
  assert.ok(Math.abs(b.zSpread - 0.012) < 1e-10);
});

test("elasticity endpoint", async () => {
  const observations = [95, 97, 99, 101, 103].map((p) => ({ price: p, quantity: 1000 * Math.pow(p / 100, -2) }));
  const j = (await (await post("/api/elasticity/fit", { observations, marginalCost: 50 })).json()) as { elasticity: number; optimalPrice: number };
  assert.ok(Math.abs(j.elasticity + 2) < 1e-9);
  assert.ok(Math.abs(j.optimalPrice - 100) < 1e-6);
});

test("ADVERSARIAL: malformed and hostile inputs get clean 4xx, never 500", async () => {
  const cases: [string, () => Promise<Response>, number][] = [
    ["bad JSON", () => fetch(base + "/api/price", { method: "POST", body: "{not json" }), 400],
    ["array body", () => post("/api/price", [1, 2, 3]), 400],
    ["missing spec", () => post("/api/price", { settle: "2026-06-01", yield: 0.05 }), 400],
    ["string yield", () => post("/api/price", { spec, settle: "2026-06-01", yield: "5%" }), 400],
    ["bad frequency", () => post("/api/price", { spec: { ...spec, frequency: 3 }, settle: "2026-06-01", yield: 0.05 }), 400],
    ["bad daycount", () => post("/api/price", { spec: { ...spec, dayCount: "ACT/999" }, settle: "2026-06-01", yield: 0.05 }), 400],
    ["impossible date", () => post("/api/price", { spec, settle: "2026-02-30", yield: 0.05 }), 400],
    ["yield below -100%", () => post("/api/price", { spec, settle: "2026-06-01", yield: -2.5 }), 400],
    ["settle after maturity", () => post("/api/price", { spec, settle: "2040-01-01", yield: 0.05 }), 422],
    ["negative price", () => post("/api/yield", { spec, settle: "2026-06-01", cleanPrice: -10 }), 422],
    ["batch too big", () => post("/api/price/batch", { items: new Array(10001).fill({}) }), 400],
    ["unknown route", () => fetch(base + "/api/nope"), 404],
    ["wrong method", () => fetch(base + "/api/price"), 405],
    ["oversized body", () => fetch(base + "/api/price", { method: "POST", body: "x".repeat(5 * 1024 * 1024 + 10) }), 413],
  ];
  for (const [name, fn, status] of cases) {
    const r = await fn();
    assert.equal(r.status, status, name);
    const j = (await r.json()) as { error: { code: string } };
    assert.ok(j.error.code, name);
  }
});

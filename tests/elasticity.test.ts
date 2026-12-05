import { test } from "node:test";
import assert from "node:assert/strict";
import { fitConstantElasticity, arcElasticity, optimalPrice, revenueMultiplier, demandAt } from "../src/market/elasticity.js";
import { EngineError } from "../src/core/errors.js";

const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("INVARIANT: noise-free data recovers the true elasticity exactly (R2 = 1)", () => {
  const obs = Array.from({ length: 10 }, (_, i) => { const p = 95 + i; return { price: p, quantity: 4000 * Math.pow(p, -3.1) }; });
  const fit = fitConstantElasticity(obs);
  close(fit.elasticity, -3.1, 1e-9);
  close(fit.r2, 1, 1e-9);
  close(demandAt(fit, 100), 4000 * Math.pow(100, -3.1), 1e-6);
});

test("noisy data: CI contains the true elasticity", () => {
  let a = 11; const rnd = () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; };
  const obs = Array.from({ length: 60 }, (_, i) => { const p = 90 + i * 0.3; return { price: p, quantity: 9000 * Math.pow(p / 100, -1.8) * Math.exp((rnd() - 0.5) * 0.1) }; });
  const fit = fitConstantElasticity(obs);
  assert.ok(fit.ci95[0] < -1.8 && -1.8 < fit.ci95[1], JSON.stringify(fit));
});

test("arc elasticity: 10% price rise, ~20% quantity drop => about -2", () => {
  const e = arcElasticity({ price: 100, quantity: 1000 }, { price: 110, quantity: 800 });
  close(e, (-200 / 900) / (10 / 105), 1e-12);
});

test("Lerner rule and revenue multiplier", () => {
  close(optimalPrice(-2, 50)!, 100, 1e-12);
  assert.equal(optimalPrice(-0.8, 50), null); // inelastic: no finite optimum
  assert.equal(optimalPrice(-2, 0), null);
  assert.ok(revenueMultiplier(-2.4, 0.01) < 1);   // elastic: raising price cuts revenue
  assert.ok(revenueMultiplier(-0.5, 0.01) > 1);   // inelastic: raising price lifts revenue
});

test("EDGE: bad observations are rejected", () => {
  const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as EngineError).code; } return "none"; };
  assert.equal(code(() => fitConstantElasticity([{ price: 1, quantity: 1 }, { price: 2, quantity: 1 }])), "INVALID_OBSERVATIONS");
  assert.equal(code(() => fitConstantElasticity([{ price: 1, quantity: 1 }, { price: 1, quantity: 2 }, { price: 1, quantity: 3 }])), "INVALID_OBSERVATIONS");
  assert.equal(code(() => fitConstantElasticity([{ price: -1, quantity: 1 }, { price: 2, quantity: 1 }, { price: 3, quantity: 1 }])), "INVALID_OBSERVATIONS");
  assert.equal(code(() => arcElasticity({ price: 100, quantity: 5 }, { price: 100, quantity: 6 })), "INVALID_OBSERVATIONS");
});

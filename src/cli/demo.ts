import { readFileSync } from "node:fs";
import { priceBond, yieldFromPrice, cashflows, fitConstantElasticity, optimalPrice, revenueMultiplier, type BondSpec, type PricingResult, type CurveSpec } from "../index.js";
import { parseBond } from "../core/bond.js";
import { parseISO } from "../core/date.js";
import { YieldCurve, priceOnCurve, zSpreadFromPrice, curveDv01 } from "../curve/curve.js";

interface Case { label: string; spec: BondSpec; settle: string; yield?: number; cleanPrice?: number }
const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const cases: Case[] = read("../../data/sample-bonds.json");

const f = (x: number, dp: number) => x.toFixed(dp);
console.log("Yubi Challenge - Problem 1: Bond Pricing Engine (demo)\n");
console.log("== 1. Yield <-> price, risk measures ==");
console.log("bond".padEnd(10), "settle".padEnd(11), "yield%".padStart(9), "clean".padStart(11), "accrued".padStart(10), "dirty".padStart(11), "modDur".padStart(8), "convex".padStart(9), "DV01".padStart(8));

for (const c of cases) {
  const r: PricingResult = c.yield !== undefined
    ? priceBond(c.spec, { settle: c.settle, yield: c.yield })
    : yieldFromPrice(c.spec, { settle: c.settle, cleanPrice: c.cleanPrice! });
  console.log(
    r.bondId.padEnd(10), r.settle.padEnd(11), f(r.yield * 100, 4).padStart(9), f(r.cleanPrice, 6).padStart(11),
    f(r.accruedInterest, 6).padStart(10), f(r.dirtyPrice, 6).padStart(11), f(r.modified, 4).padStart(8), f(r.convexity, 3).padStart(9), f(r.dv01, 5).padStart(8),
  );
  if (c.yield !== undefined) {
    const back = yieldFromPrice(c.spec, { settle: c.settle, cleanPrice: r.cleanPrice });
    if (Math.abs(back.yield - c.yield) > 1e-10) throw new Error(`round-trip failed for ${r.bondId}`);
  }
}

const sample = cases[1]!;
console.log(`\nNext 4 cash flows for ${sample.spec.id}:`);
for (const cf of cashflows(sample.spec, sample.settle).slice(0, 4)) {
  console.log(`  pay ${cf.payDate}  accrual ${cf.accrualStart} -> ${cf.accrualEnd}  coupon ${f(cf.coupon, 6)}  principal ${f(cf.principal, 2)}`);
}

console.log("\n== 2. Curve pricing and z-spread (corporate vs government curve) ==");
const curveSpec: CurveSpec = read("../../data/sample-curve.json");
const curve = new YieldCurve(curveSpec);
const settle = parseISO(curveSpec.valuationDate);
const corp = parseBond(sample.spec);
const riskFree = priceOnCurve(corp, curve, settle, 0);
const z = zSpreadFromPrice(corp, curve, settle, sample.cleanPrice!);
console.log(`${corp.id}: risk-free clean ${f(riskFree.clean, 4)} | market clean ${f(sample.cleanPrice!, 4)} | z-spread ${f(z.zSpread * 1e4, 2)} bp (${z.iterations} iterations)`);
console.log(`curve DV01 (parallel +1bp): ${f(curveDv01(corp, curve, settle, z.zSpread), 5)} per 100 par`);
const back = priceOnCurve(corp, curve, settle, z.zSpread);
if (Math.abs(back.clean - sample.cleanPrice!) > 1e-9) throw new Error("z-spread round-trip failed");

console.log("\n== 3. Price elasticity of demand ==");
const d = read("../../data/sample-demand.json") as { marginalCost: number; observations: { price: number; quantity: number }[] };
const fit = fitConstantElasticity(d.observations);
console.log(`elasticity ${f(fit.elasticity, 3)}  (95% CI ${f(fit.ci95[0], 3)} .. ${f(fit.ci95[1], 3)}), R2 ${f(fit.r2, 4)}, n=${fit.n}`);
console.log(`profit-maximising quote for marginal cost ${d.marginalCost}: ${f(optimalPrice(fit.elasticity, d.marginalCost)!, 4)}`);
console.log(`a 1% price rise multiplies revenue by ${f(revenueMultiplier(fit.elasticity, 0.01), 5)}`);

console.log("\nOK - all self-checks passed.");

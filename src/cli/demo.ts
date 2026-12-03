import { readFileSync } from "node:fs";
import { priceBond, yieldFromPrice, cashflows, type BondSpec, type PricingResult } from "../index.js";

interface Case { label: string; spec: BondSpec; settle: string; yield?: number; cleanPrice?: number }
const cases: Case[] = JSON.parse(readFileSync(new URL("../../data/sample-bonds.json", import.meta.url), "utf8"));

const f = (x: number, dp: number) => x.toFixed(dp);
console.log("Yubi Challenge - Problem 1: Bond Pricing Engine (demo)\n");
console.log("bond".padEnd(10), "settle".padEnd(11), "yield%".padStart(9), "clean".padStart(11), "accrued".padStart(10), "dirty".padStart(11), "modDur".padStart(8), "convex".padStart(9), "DV01".padStart(8));

for (const c of cases) {
  const r: PricingResult = c.yield !== undefined
    ? priceBond(c.spec, { settle: c.settle, yield: c.yield })
    : yieldFromPrice(c.spec, { settle: c.settle, cleanPrice: c.cleanPrice! });
  console.log(
    r.bondId.padEnd(10), r.settle.padEnd(11), f(r.yield * 100, 4).padStart(9), f(r.cleanPrice, 6).padStart(11),
    f(r.accruedInterest, 6).padStart(10), f(r.dirtyPrice, 6).padStart(11), f(r.modified, 4).padStart(8), f(r.convexity, 3).padStart(9), f(r.dv01, 5).padStart(8),
  );
  // Self-check: round-trip price -> yield must recover the input yield.
  if (c.yield !== undefined) {
    const back = yieldFromPrice(c.spec, { settle: c.settle, cleanPrice: r.cleanPrice });
    const diff = Math.abs(back.yield - c.yield);
    if (diff > 1e-10) throw new Error(`round-trip failed for ${r.bondId}: ${diff}`);
  }
}

const sample = cases[1]!;
console.log(`\nCash-flow schedule (next 4) for ${sample.spec.id}:`);
for (const cf of cashflows(sample.spec, sample.settle).slice(0, 4)) {
  console.log(`  pay ${cf.payDate}  accrual ${cf.accrualStart} -> ${cf.accrualEnd}  coupon ${f(cf.coupon, 6)}  principal ${f(cf.principal, 2)}`);
}
console.log("\nOK - all round-trip checks passed.");

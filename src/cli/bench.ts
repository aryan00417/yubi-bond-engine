import { parseBond } from "../core/bond.js";
import { parseISO } from "../core/date.js";
import { prepare, dirtyFromYield, yieldFromClean } from "../core/pricing.js";

const bond = parseBond({ id: "BENCH", couponRate: 0.06, frequency: 2, dayCount: "30/360US", issueDate: "2020-01-15", maturityDate: "2050-01-15" });
const p = prepare(bond, parseISO("2026-12-04"));

function time(label: string, n: number, fn: (i: number) => void) {
  for (let i = 0; i < Math.min(n, 20000); i++) fn(i); // warm-up
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < n; i++) fn(i);
  const s = Number(process.hrtime.bigint() - t0) / 1e9;
  console.log(`${label.padEnd(28)} ${(n / s / 1e6).toFixed(2).padStart(8)} M/s   ${((s / n) * 1e9).toFixed(0).padStart(7)} ns/op`);
}
let sink = 0;
console.log(`node ${process.version}, 30y semi bond (${p.n} flows)`);
time("price from yield", 2_000_000, (i) => { sink += dirtyFromYield(p, 0.01 + (i % 1000) * 1e-5); });
time("yield from price (Newton)", 200_000, (i) => { sink += yieldFromClean(p, 80 + (i % 400) * 0.05).yield; });
if (sink === 42) console.log(sink);

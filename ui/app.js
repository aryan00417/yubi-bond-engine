"use strict";
const SVGNS = "http://www.w3.org/2000/svg";
const DAYCOUNTS = ["30/360US", "30E/360", "ACT/360", "ACT/365F", "ACT/ACT-ISDA", "ACT/ACT-ICMA"];
const PRESETS = {
  "Government 4.50% 2034": { id: "GOV-2034", c: 4.5, f: 2, dc: "ACT/ACT-ICMA", i: "2024-05-15", m: "2034-05-15", mode: "yield", v: 4.25 },
  "Corporate 7.25% 2031": { id: "CORP-2031", c: 7.25, f: 2, dc: "30/360US", i: "2021-08-31", m: "2031-08-31", mode: "price", v: 101.35 },
  "NCD 9.10% 2028": { id: "NCD-2028", c: 9.1, f: 4, dc: "ACT/365F", i: "2025-03-01", m: "2028-09-30", mode: "yield", v: 9.75 },
};
const DEFAULT_CURVE = "0.25, 5.25\n0.5, 5.35\n1, 5.50\n2, 5.65\n3, 5.80\n5, 6.00\n7, 6.15\n10, 6.30\n30, 6.50";
const DEFAULT_OBS = "99, 9067\n99.08, 8814\n99.16, 8322\n99.24, 8004\n99.32, 7428\n99.4, 7251\n99.48, 6808\n99.56, 6428\n99.64, 6128\n99.72, 6003\n99.8, 5719\n99.88, 5379\n99.96, 5114\n100.04, 4888";

const $ = (s) => document.querySelector(s);
// All dynamic text goes through textContent: no HTML injection path exists.
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  Object.assign(n, props || {});
  for (const k of kids) n.append(k);
  return n;
}
const nf = (dp) => new Intl.NumberFormat("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const fmt = (x, dp) => (Number.isFinite(x) ? nf(dp).format(x) : "n/a");
const showError = (msg) => { const e = $("#error"); e.textContent = msg; e.hidden = !msg; };

async function api(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ? j.error.message : `Request failed (HTTP ${r.status})`);
  return j;
}
async function withBusy(btn, label, fn) {
  const text = btn.textContent;
  btn.disabled = true; btn.textContent = label; showError("");
  try { await fn(); } catch (e) { showError(e.message); } finally { btn.disabled = false; btn.textContent = text; }
}

/** hero: [{k, main, tail}] shown large; rest: [[k, v]] shown as ruled stats. */
function summary(target, hero, rest) {
  const figs = hero.map((h) => {
    const v = el("div", { className: "v", textContent: h.main });
    if (h.tail) v.append(el("span", { className: "dim", textContent: h.tail }));
    return el("div", { className: "fig" }, el("div", { className: "k", textContent: h.k }), v);
  });
  const stats = rest.map(([k, v]) => el("div", { className: "stat" }, el("div", { className: "k", textContent: k }), el("div", { className: "v", textContent: v })));
  target.replaceChildren(el("div", { className: "hero" }, ...figs), el("div", { className: "rest" }, ...stats));
}
/** Price shown to 4 dp prominently, remaining 2 dp muted: precision without noise. */
function price6(x) { const s = x.toFixed(6); return { main: fmt(Number(s.slice(0, -2)), 4), tail: s.slice(-2) }; }

function svg(tag, attrs, text) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}
function niceTicks(lo, hi, n = 5) {
  const raw = (hi - lo) / (n - 1), mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
  const step = (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step + 0);
  return { ticks: out, dp: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
}
function chart(root, { line, dots, mark, xName, yName, dpX = 1, dpY = 1 }) {
  const W = 520, H = 280, L = 58, R = 14, T = 22, B = 34;
  const all = [...(line || []), ...(dots || []), ...(mark ? [mark] : [])];
  let x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
  let y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
  const pad = (y1 - y0) * 0.05 || 1; y0 -= pad; y1 += pad;
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  const sx = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y) => H - B - ((y - y0) / (y1 - y0)) * (H - T - B);
  const kids = [];
  const yt = niceTicks(y0, y1), xt = niceTicks(x0, x1);
  for (const yv of yt.ticks) {
    kids.push(svg("line", { class: "grid", x1: L, y1: sy(yv), x2: W - R, y2: sy(yv) }));
    kids.push(svg("text", { x: L - 8, y: sy(yv) + 3.5, "text-anchor": "end" }, fmt(yv, yt.dp)));
  }
  for (const xv of xt.ticks) kids.push(svg("text", { x: sx(xv), y: H - B + 17, "text-anchor": "middle" }, fmt(xv, xt.dp)));
  kids.push(svg("line", { class: "axis", x1: L, y1: H - B, x2: W - R, y2: H - B }));
  kids.push(svg("text", { x: L, y: 11 }, `${yName}  \u00b7  ${xName}`));
  if (line && line.length) kids.push(svg("polyline", { class: "line", points: line.map((p) => `${sx(p[0]).toFixed(2)},${sy(p[1]).toFixed(2)}`).join(" ") }));
  for (const p of dots || []) kids.push(svg("circle", { class: "pt", cx: sx(p[0]), cy: sy(p[1]), r: 2.75 }));
  if (mark) kids.push(svg("circle", { class: "mark", cx: sx(mark[0]), cy: sy(mark[1]), r: 4.5 }));

  const hv = svg("g", { visibility: "hidden" });
  const xh = svg("line", { class: "xhair", y1: T, y2: H - B });
  const dot = svg("circle", { class: "mark", r: 3.5 });
  const read = svg("text", { class: "read", y: 11, "text-anchor": "end", x: W - R });
  hv.append(xh, dot, read);
  root.replaceChildren(...kids, hv);
  if (line && line.length > 1) {
    root.onmousemove = (ev) => {
      const box = root.getBoundingClientRect();
      const px = ((ev.clientX - box.left) * W) / box.width;
      if (px < L || px > W - R) { hv.setAttribute("visibility", "hidden"); return; }
      const xv = x0 + ((px - L) / (W - L - R)) * (x1 - x0);
      let best = line[0];
      for (const p of line) if (Math.abs(p[0] - xv) < Math.abs(best[0] - xv)) best = p;
      xh.setAttribute("x1", sx(best[0])); xh.setAttribute("x2", sx(best[0]));
      dot.setAttribute("cx", sx(best[0])); dot.setAttribute("cy", sy(best[1]));
      read.textContent = `${xName} ${fmt(best[0], dpX + 1)}  \u00b7  ${yName} ${fmt(best[1], dpY + 1)}`;
      hv.setAttribute("visibility", "visible");
    };
    root.onmouseleave = () => hv.setAttribute("visibility", "hidden");
  }
}

// ---------- tabs ----------
function openTab(name) {
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== `tab-${name}`;
  $("#c-val").textContent = $("#f-settle").value || "not set";
  showError("");
}
for (const b of document.querySelectorAll("#tabs button")) b.addEventListener("click", () => openTab(b.dataset.tab));

// ---------- price ----------
$("#f-dc").replaceChildren(...DAYCOUNTS.map((d) => el("option", { textContent: d })));
$("#preset").replaceChildren(...Object.keys(PRESETS).map((k) => el("option", { textContent: k })));
function loadPreset(name) {
  const p = PRESETS[name];
  $("#f-id").value = p.id; $("#f-coupon").value = p.c; $("#f-freq").value = String(p.f); $("#f-dc").value = p.dc;
  $("#f-issue").value = p.i; $("#f-mat").value = p.m; $("#f-settle").value = "2026-12-04";
  $("#f-mode").value = p.mode; $("#f-value").value = p.v;
}
$("#preset").addEventListener("change", (e) => { loadPreset(e.target.value); $("#price-form").requestSubmit(); });
const readSpec = () => ({
  id: $("#f-id").value, couponRate: Number($("#f-coupon").value) / 100, frequency: Number($("#f-freq").value),
  dayCount: $("#f-dc").value, issueDate: $("#f-issue").value, maturityDate: $("#f-mat").value,
});

async function runPrice() {
  const spec = readSpec(), settle = $("#f-settle").value, v = Number($("#f-value").value);
  const r = $("#f-mode").value === "yield"
    ? await api("/api/price", { spec, settle, yield: v / 100 })
    : await api("/api/yield", { spec, settle, cleanPrice: v });
  const clean = price6(r.cleanPrice), dirty = price6(r.dirtyPrice);
  summary($("#metrics"),
    [{ k: "Clean price", ...clean }, { k: "Yield to maturity", main: fmt(r.yield * 100, 4) + "%" }, { k: "Dirty price", ...dirty }],
    [["Accrued interest", fmt(r.accruedInterest, 6)], ["Mod. duration", fmt(r.modified, 4)], ["Mac. duration", fmt(r.macaulay, 4)], ["Convexity", fmt(r.convexity, 3)], ["DV01 per 100", fmt(r.dv01, 5)]]);
  const cf = await api("/api/cashflows", { spec, settle });
  const head = el("tr", {}, ...["Pay date", "Accrual start", "Accrual end", "Coupon", "Principal"].map((t) => el("th", { textContent: t })));
  $("#cf").replaceChildren(el("thead", {}, head), el("tbody", {}, ...cf.cashflows.map((c) =>
    el("tr", {}, ...[c.payDate, c.accrualStart, c.accrualEnd, fmt(c.coupon, 4), fmt(c.principal, 2)].map((t) => el("td", { textContent: t }))))));
  const items = [];
  for (let y = 0; y <= 0.15 + 1e-9; y += 0.0025) items.push({ spec, settle, yield: y });
  const b = await api("/api/price/batch", { items });
  const line = b.results.filter((x) => x.ok).map((x) => [x.result.yield * 100, x.result.cleanPrice]);
  chart($("#chart-py"), { line, mark: [r.yield * 100, r.cleanPrice], xName: "yield %", yName: "clean price", dpX: 1, dpY: 1 });
  $("#c-val").textContent = settle;
}
$("#price-form").addEventListener("submit", (e) => { e.preventDefault(); withBusy($("#go-price"), "Pricing\u2026", runPrice); });

// ---------- curve ----------
$("#c-points").value = DEFAULT_CURVE;
$("#curve-form").addEventListener("submit", (e) => {
  e.preventDefault();
  withBusy($("#go-curve"), "Running\u2026", async () => {
    const points = $("#c-points").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [t, r] = l.split(",").map((x) => Number(x.trim()));
      return { tenorYears: t, zeroRate: r / 100 };
    });
    const body = { spec: readSpec(), curve: { valuationDate: $("#f-settle").value, interpolation: $("#c-interp").value, points } };
    const price = $("#c-price").value.trim();
    if (price) body.cleanPrice = Number(price); else body.zSpread = Number($("#c-z").value) / 1e4;
    const r = await api("/api/curve/price", body);
    const clean = price6(r.clean);
    summary($("#curve-out"),
      [{ k: "Z-spread", main: fmt(r.zSpread * 1e4, 2), tail: " bp" }, { k: "Clean price", ...clean }, { k: "Implied yield", main: r.impliedYield === undefined ? "n/a" : fmt(r.impliedYield * 100, 4) + "%" }],
      [["Method", r.mode === "zSpreadFromPrice" ? "Spread solved from price" : "Priced at given spread"], ["Dirty price", fmt(r.dirty, 6)], ["Accrued interest", fmt(r.accrued, 6)], ["Curve DV01 per 100", fmt(r.curveDv01, 5)]]);
  });
});

// ---------- elasticity ----------
$("#e-obs").value = DEFAULT_OBS;
$("#elast-form").addEventListener("submit", (e) => {
  e.preventDefault();
  withBusy($("#go-elast"), "Fitting\u2026", async () => {
    const observations = $("#e-obs").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [p, q] = l.split(",").map((x) => Number(x.trim()));
      return { price: p, quantity: q };
    });
    const dp = $("#e-dp").value;
    const r = await api("/api/elasticity/fit", { observations, marginalCost: Number($("#e-cost").value), priceChange: Number(dp) / 100 });
    summary($("#elast-out"),
      [{ k: "Price elasticity", main: fmt(r.elasticity, 2) }, { k: "95% interval", main: `${fmt(r.ci95[0], 1)} to ${fmt(r.ci95[1], 1)}` }, { k: "R\u00b2", main: fmt(r.r2, 4) }],
      [["Regime", r.interpretation], ["Profit-maximising quote", r.optimalPrice == null ? "None (inelastic)" : fmt(r.optimalPrice, 4)], [`Revenue multiple at ${dp}% price change`, fmt(r.revenueMultiplier, 4)], ["Observations", String(r.n)]]);
    const ps = observations.map((o) => o.price), lo = Math.min(...ps), hi = Math.max(...ps);
    const line = [];
    for (let i = 0; i <= 40; i++) { const p = lo + ((hi - lo) * i) / 40; line.push([p, Math.exp(r.intercept) * Math.pow(p, r.elasticity)]); }
    chart($("#chart-el"), { line, dots: observations.map((o) => [o.price, o.quantity]), xName: "price", yName: "quantity", dpX: 2, dpY: 0 });
  });
});

loadPreset(Object.keys(PRESETS)[0]);
openTab("price");
$("#price-form").requestSubmit();

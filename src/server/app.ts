import http from "node:http";
import { readFileSync } from "node:fs";
import { EngineError } from "../core/errors.js";
import { parseBond } from "../core/bond.js";
import { parseISO } from "../core/date.js";
import { priceBond, yieldFromPrice, cashflows } from "../index.js";
import { YieldCurve, priceOnCurve, zSpreadFromPrice, curveDv01 } from "../curve/curve.js";
import { fitConstantElasticity, optimalPrice, revenueMultiplier } from "../market/elasticity.js";
import { asNumber, asObject, asString, parseCurve, parseObservations, parseSpec } from "./validate.js";

const MAX_BODY = 5 * 1024 * 1024;
const MAX_BATCH = 10_000;

class HttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

type Handler = (body: Record<string, unknown>) => unknown;

const routes: Record<string, Record<string, Handler>> = {
  "/api/health": { GET: () => ({ status: "ok" }) },

  "/api/price": {
    POST: (b) => priceBond(parseSpec(b.spec), { settle: asString(b.settle, "settle", 10), yield: asNumber(b.yield, "yield") }),
  },
  "/api/yield": {
    POST: (b) => yieldFromPrice(parseSpec(b.spec), { settle: asString(b.settle, "settle", 10), cleanPrice: asNumber(b.cleanPrice, "cleanPrice") }),
  },
  "/api/cashflows": {
    POST: (b) => ({ cashflows: cashflows(parseSpec(b.spec), asString(b.settle, "settle", 10)) }),
  },

  // Throughput path: up to 10k pricing requests per call, failures isolated per item.
  "/api/price/batch": {
    POST: (b) => {
      if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > MAX_BATCH) throw new HttpError(400, `items must have 1..${MAX_BATCH} entries`);
      const results = (b.items as unknown[]).map((raw, i) => {
        try {
          const it = asObject(raw, `items[${i}]`);
          const spec = parseSpec(it.spec);
          const settle = asString(it.settle, "settle", 10);
          const r = it.yield !== undefined
            ? priceBond(spec, { settle, yield: asNumber(it.yield, "yield") })
            : yieldFromPrice(spec, { settle, cleanPrice: asNumber(it.cleanPrice, "cleanPrice") });
          return { ok: true as const, result: r };
        } catch (e) {
          if (e instanceof EngineError) return { ok: false as const, error: { code: e.code, message: e.message } };
          throw e;
        }
      });
      const ok = results.filter((r) => r.ok).length;
      return { count: results.length, ok, failed: results.length - ok, results };
    },
  },

  // Price off a curve (+ optional z-spread), or solve the z-spread from a market clean price.
  "/api/curve/price": {
    POST: (b) => {
      const spec = parseSpec(b.spec);
      const curveSpec = parseCurve(b.curve);
      const curve = new YieldCurve(curveSpec);
      const bond = parseBond(spec);
      const settle = parseISO(curveSpec.valuationDate);
      if (b.cleanPrice !== undefined) {
        const { zSpread, iterations } = zSpreadFromPrice(bond, curve, settle, asNumber(b.cleanPrice, "cleanPrice"));
        const px = priceOnCurve(bond, curve, settle, zSpread);
        return { mode: "zSpreadFromPrice", zSpread, zSpreadBps: zSpread * 1e4, iterations, ...px, curveDv01: curveDv01(bond, curve, settle, zSpread) };
      }
      const spread = b.zSpread === undefined ? 0 : asNumber(b.zSpread, "zSpread");
      const px = priceOnCurve(bond, curve, settle, spread);
      return { mode: "priceOnCurve", zSpread: spread, ...px, curveDv01: curveDv01(bond, curve, settle, spread) };
    },
  },

  "/api/elasticity/fit": {
    POST: (b) => {
      const fit = fitConstantElasticity(parseObservations(b.observations));
      const out: Record<string, unknown> = { ...fit, interpretation: fit.elasticity < -1 ? "elastic" : fit.elasticity < 0 ? "inelastic" : "non-standard (upward-sloping)" };
      if (b.marginalCost !== undefined) out.optimalPrice = optimalPrice(fit.elasticity, asNumber(b.marginalCost, "marginalCost"));
      if (b.priceChange !== undefined) out.revenueMultiplier = revenueMultiplier(fit.elasticity, asNumber(b.priceChange, "priceChange"));
      return out;
    },
  },
};

// Static UI: exact-match whitelist, so path traversal is impossible by construction.
const STATIC: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};
function loadStatic(): Map<string, { type: string; body: Buffer }> {
  const m = new Map<string, { type: string; body: Buffer }>();
  for (const [path, [file, type]] of Object.entries(STATIC)) {
    try { m.set(path, { type, body: readFileSync(new URL(`../../ui/${file}`, import.meta.url)) }); } catch { /* UI optional */ }
  }
  return m;
}

const CLIENT_ERRORS = new Set(["INVALID_DATE", "INVALID_SPEC", "INVALID_YIELD", "INVALID_CURVE", "INVALID_OBSERVATIONS"]);

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body too large");
    chunks.push(c as Buffer);
  }
  if (size === 0) return {};
  try {
    const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return asObject(v, "body");
  } catch (e) {
    if (e instanceof EngineError) throw new HttpError(400, e.message);
    throw new HttpError(400, "body is not valid JSON");
  }
}

function send(res: http.ServerResponse, status: number, payload: unknown) {
  const data = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(data);
}

export function createServer(): http.Server {
  const assets = loadStatic();
  return http.createServer(async (req, res) => {
    try {
      const path = (req.url ?? "/").split("?")[0]!;
      const asset = req.method === "GET" ? assets.get(path) : undefined;
      if (asset) {
        res.writeHead(200, {
          "Content-Type": asset.type,
          "Content-Length": asset.body.length,
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
        });
        return void res.end(asset.body);
      }
      if (req.method === "OPTIONS") return send(res, 204, {});
      const route = routes[path];
      if (!route) throw new HttpError(404, `no route ${path}`);
      const handler = route[req.method ?? ""];
      if (!handler) throw new HttpError(405, `method ${req.method} not allowed on ${path}`);
      const body = req.method === "GET" ? {} : await readJson(req);
      send(res, 200, handler(body));
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: { code: "HTTP_ERROR", message: e.message } });
      if (e instanceof EngineError) return send(res, CLIENT_ERRORS.has(e.code) ? 400 : 422, { error: { code: e.code, message: e.message } });
      console.error(e); // never leak internals to the client
      send(res, 500, { error: { code: "INTERNAL", message: "internal error" } });
    }
  });
}

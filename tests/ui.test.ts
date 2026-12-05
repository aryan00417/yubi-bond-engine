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

test("UI: index, script and stylesheet are served with security headers", async () => {
  for (const [path, type] of [["/", "text/html"], ["/app.js", "text/javascript"], ["/styles.css", "text/css"]] as const) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200, path);
    assert.ok(r.headers.get("content-type")!.startsWith(type), path);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.ok(r.headers.get("content-security-policy")!.includes("default-src 'self'"));
  }
});

test("SECURITY: path traversal and non-whitelisted files are never served", async () => {
  for (const path of ["/../package.json", "/..%2fpackage.json", "/ui/app.js", "/package.json", "/src/index.ts", "/%2e%2e/package.json"]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 404, path);
    assert.ok(!(await r.text()).includes("devDependencies"), path);
  }
});

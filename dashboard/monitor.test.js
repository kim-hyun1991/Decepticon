import { test } from "node:test";
import assert from "node:assert/strict";
import app from "./src/index.js";
import { demo, snapshot } from "./src/metrics.js";
const env = { METRICS_URL: "https://metrics.invalid/summary" };
test("demo is explicit and conforms to schema", async () => {
  for (const h of [1, 6, 24]) {
    let result = await (await app.request("/api/metrics?hours=" + h)).json();
    assert.equal(result.mode, "demo");
    snapshot.parse(result);
  }
});
test("unsupported window rejected", async () =>
  assert.equal((await app.request("/api/metrics?hours=99")).status, 400));
test("collector window and sanitized payload", async (t) => {
  let url;
  t.mock.method(globalThis, "fetch", async (u) => {
    url = u;
    return Response.json({ ...demo(6), internal: "removed" });
  });
  const r = await app.request("/api/metrics?hours=6", {}, env);
  const data = await r.json();
  assert.equal(url.searchParams.get("hours"), "6");
  assert.equal(data.mode, "live");
  assert.equal(data.internal, undefined);
});
for (const [name, payload] of Object.entries({
  stale: { at: 1 },
  invalid: {
    samples: [
      [500, 1, 1, 1],
      [0, 0, 0, 0],
    ],
  },
  offline: null,
}))
  test(name + " does not fall back to demo", async (t) => {
    t.mock.method(globalThis, "fetch", async () =>
      payload
        ? Response.json({ ...demo(1), ...payload })
        : new Response(null, { status: 503 }),
    );
    assert.equal((await app.request("/api/metrics", {}, env)).status, 502);
  });

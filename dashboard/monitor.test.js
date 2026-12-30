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
import { queue, school, handleSchool } from "./src/school.js";
test("severity, recency and filtering", () => {
  const rows = demo(1).incidents.reverse();
  assert.deepEqual(
    queue(rows, 2).map((r) => r.kind),
    ["sharing", "login"],
  );
  assert.equal(queue(rows, 0)[0].kind, "malware");
});
test("missing feed is not an all-clear", () => {
  assert.match(
    school({}, () => ""),
    /미연결/,
  );
  assert.match(
    school({ incidents: [] }, () => ""),
    /수신 경보가 없습니다/,
  );
});
test("school rows strip extra fields and reject duplicate identifiers", () => {
  const d = demo(1);
  d.incidents[0].extra = "private";
  assert.equal(snapshot.parse(d).incidents[0].extra, undefined);
  d.incidents.push(d.incidents[0]);
  assert.equal(snapshot.safeParse(d).success, false);
});
test("checklist confirmation stays on its own incident", () => {
  let data = { mode: "demo", ...demo(1) };
  const render = () => school(data, () => ""),
    click = (dataset) => handleSchool({ dataset }, data);
  render();
  click({ step: "0" });
  assert.match(render(), /1 \/ 3/);
  click({ rank: "2" });
  assert.match(render(), /0 \/ 3/);
});

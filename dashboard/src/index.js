import { Hono } from "hono";
import { serveStatic } from "hono/cloudflare-workers";
import { snapshot, demo } from "./metrics.js";
import { cases } from "./cases.js";
import { operator, requireOperator } from "./operator.js";
import { runtime } from "./runtime.js";
import { journal } from "./journal.js";
const app = new Hono();
// Bump on each build so browsers never keep a stale app.js/style.css.
const ASSET_V = "2026-12-30.2";
app.route("/api/cases", cases);
app.route("/api/operator", operator);
app.use("/api/journal/*", requireOperator);
app.route("/api/journal", journal);
app.route("/api/ops", runtime);
app.use("/static/*", serveStatic({ root: "./" }));
app.get("/", (c) =>
  c.html(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Decepticon | Blue Cell Web Console</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23599bff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'/%3E%3C/svg%3E"><link rel="stylesheet" href="/static/style.css?v=${ASSET_V}"><body><aside></aside><header></header><main>지표 불러오는 중…</main><dialog></dialog><script src="/static/app.js?v=${ASSET_V}"></script></body></html>`,
  ),
);
app.get("/api/health", (c) => c.json({ status: "ok" }));
app.get("/api/metrics", async (c) => {
  c.header("Cache-Control", "no-store");
  const hours = Number(c.req.query("hours") ?? 1);
  if (![1, 6, 24].includes(hours)) return c.json({ error: "range" }, 400);
  const { METRICS_URL, METRICS_TOKEN } = c.env ?? {};
  if (!METRICS_URL && !METRICS_TOKEN)
    return c.json({ mode: "demo", ...demo(hours) });
  try {
    const url = new URL(METRICS_URL);
    if (url.protocol !== "https:") throw Error();
    url.searchParams.set("hours", hours);
    const res = await fetch(url, {
      headers: METRICS_TOKEN
        ? { Authorization: `Bearer ${METRICS_TOKEN}` }
        : {},
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error();
    const data = snapshot.parse(await res.json());
    if (Math.abs(Date.now() - data.at) > 120000) throw Error();
    return c.json({ mode: "live", ...data });
  } catch {
    return c.json(
      { error: "수집기 연결, 지표 형식 또는 수집 시각을 확인하세요." },
      502,
    );
  }
});
export default app;

import { Hono } from "hono";
import { serveStatic } from "hono/cloudflare-workers";
import { snapshot, demo } from "./metrics.js";
import { cases } from "./cases.js";
const app = new Hono();
app.route("/api/cases", cases);
app.use("/static/*", serveStatic({ root: "./" }));
app.get("/", (c) =>
  c.html(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Decepticon | Blue Cell Web Console</title><link rel="stylesheet" href="/static/style.css"><body><aside></aside><header></header><main>지표 불러오는 중…</main><dialog></dialog><script src="/static/app.js"></script></body></html>`,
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

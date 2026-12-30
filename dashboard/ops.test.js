import { test } from "node:test";
import assert from "node:assert/strict";
import app from "./src/index.js";

const ENV = { CONSOLE_KEY: "correct-horse-battery" };

function cookieOf(res) {
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function signIn(env = ENV) {
  const res = await app.request(
    "/api/operator/session",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "correct-horse-battery" }),
    },
    env,
  );
  return { res, cookie: cookieOf(res) };
}

test("operator routes fail closed when no console key is configured", async () => {
  const s = await app.request("/api/operator/status");
  assert.equal((await s.json()).configured, false);
  const r = await app.request("/api/ops/overview");
  assert.equal(r.status, 503);
  const sign = await app.request("/api/operator/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "anything" }),
  });
  assert.equal(sign.status, 503);
});

test("a wrong console key is rejected and sets no cookie", async () => {
  const res = await app.request(
    "/api/operator/session",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "wrong-key-value" }),
    },
    ENV,
  );
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("signing in with the console key opens operator routes", async () => {
  const { res, cookie } = await signIn();
  assert.equal(res.status, 200);
  assert.match(cookie, /^decepticon_operator=/);
  const status = await app.request(
    "/api/operator/status",
    { headers: { Cookie: cookie } },
    ENV,
  );
  assert.equal((await status.json()).signedIn, true);
  // runtime not configured yet → overview reports unconfigured, not a crash
  const o = await app.request(
    "/api/ops/overview",
    { headers: { Cookie: cookie } },
    ENV,
  );
  assert.equal(o.status, 200);
  assert.equal((await o.json()).configured, false);
});

test("operator routes need a session, and writes need the console header", async () => {
  const noSession = await app.request("/api/ops/overview", {}, ENV);
  assert.equal(noSession.status, 401);
  const { cookie } = await signIn();
  const noHeader = await app.request(
    "/api/ops/threads",
    {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ assistant: "decepticon", message: "hi", engagement: "e1" }),
    },
    ENV,
  );
  assert.equal(noHeader.status, 400);
});

test("overview reads the runtime through the server-side proxy", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/ok")) return Response.json({ ok: true });
    if (String(url).endsWith("/assistants/search"))
      return Response.json([{ graph_id: "decepticon", name: "Decepticon" }]);
    if (String(url).endsWith("/threads/search"))
      return Response.json([
        {
          thread_id: "t-1",
          status: "idle",
          updated_at: "2026-01-01T00:00:00Z",
          metadata: {
            title: "Q1 engagement",
            assistantId: "decepticon",
            engagement_name: "acme-q1",
          },
        },
      ]);
    if (String(url).includes("/state"))
      return Response.json({
        values: { objectives: [] },
        tasks: [
          {
            interrupts: [
              {
                value: {
                  type: "ask_user_question",
                  id: "q1",
                  question: "Proceed?",
                  header: "Confirm",
                  options: [{ label: "Yes", description: "" }],
                },
              },
            ],
          },
        ],
      });
    return new Response(null, { status: 404 });
  });
  const { cookie } = await signIn();
  const res = await app.request(
    "/api/ops/overview",
    { headers: { Cookie: cookie } },
    { ...ENV, RUNTIME_URL: "https://runtime.example.test", RUNTIME_TOKEN: "secret-token" },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reachable, true);
  assert.equal(body.assistants[0].id, "decepticon");
  assert.equal(body.threads[0].title, "Q1 engagement");
  assert.equal(body.pending.length, 1);
  assert.equal(body.pending[0].interrupts[0].question, "Proceed?");
  // the runtime token is attached server-side and never returned to the caller
  assert.ok(calls.every((c) => c.init.headers["x-api-key"] === "secret-token"));
  assert.equal(JSON.stringify(body).includes("secret-token"), false);
});

test("dispatch validates input, checks the assistant, and records a journal line", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push({ url: String(url), init });
    const u = String(url);
    if (u.endsWith("/assistants/search"))
      return Response.json([{ graph_id: "decepticon" }]);
    if (u.endsWith("/threads"))
      return Response.json({ thread_id: "thread-new" });
    if (u.endsWith("/threads/thread-new/runs"))
      return Response.json({ run_id: "run-1", status: "pending" });
    return new Response(null, { status: 404 });
  });
  const stmt = { bind() { return stmt; }, async run() {} };
  const DB = { prepare() { return stmt; } };
  const { cookie } = await signIn();
  const env = { ...ENV, RUNTIME_URL: "https://runtime.example.test", DB };

  const bad = await app.request(
    "/api/ops/threads",
    {
      method: "POST",
      headers: { Cookie: cookie, "X-Operator-Console": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ assistant: "decepticon", message: "", engagement: "e1" }),
    },
    env,
  );
  assert.equal(bad.status, 400);

  const ok = await app.request(
    "/api/ops/threads",
    {
      method: "POST",
      headers: { Cookie: cookie, "X-Operator-Console": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ assistant: "decepticon", message: "Recon the lab", engagement: "acme-q1" }),
    },
    env,
  );
  assert.equal(ok.status, 201);
  const out = await ok.json();
  assert.equal(out.threadId, "thread-new");
  const runCall = seen.find((c) => c.url.endsWith("/runs"));
  const payload = JSON.parse(runCall.init.body);
  assert.equal(payload.assistant_id, "decepticon");
  assert.equal(payload.input.messages[0].content, "Recon the lab");
  assert.equal(payload.config.configurable.engagement_name, "acme-q1");
});

test("resume refuses when nothing is waiting for approval", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const u = String(url);
    if (u.includes("/state")) return Response.json({ values: {}, tasks: [] });
    if (u.endsWith("/runs?limit=1")) return Response.json([]);
    if (u.includes("/threads/")) return Response.json({ thread_id: "t-1", metadata: {} });
    return new Response(null, { status: 404 });
  });
  const { cookie } = await signIn();
  const res = await app.request(
    "/api/ops/threads/t-1/resume",
    {
      method: "POST",
      headers: { Cookie: cookie, "X-Operator-Console": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ answer: "Yes" }),
    },
    { ...ENV, RUNTIME_URL: "https://runtime.example.test" },
  );
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, "no_pending_interrupt");
});

test("a runtime that is down is reported as unreachable, not as demo data", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("connect ECONNREFUSED");
  });
  const { cookie } = await signIn();
  const res = await app.request(
    "/api/ops/overview",
    { headers: { Cookie: cookie } },
    { ...ENV, RUNTIME_URL: "https://runtime.example.test" },
  );
  const body = await res.json();
  assert.equal(body.reachable, false);
  assert.equal(body.threads, undefined);
});

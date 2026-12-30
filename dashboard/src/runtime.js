import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { requireOperator } from "./operator.js";
import { record } from "./journal.js";

/**
 * Operator console API → Decepticon runtime (LangGraph-compatible HTTP, port 2024).
 *
 * The console keeps its own credentials server-side: the browser never sees
 * RUNTIME_URL or RUNTIME_TOKEN. Every call is allow-listed to the operations
 * the Decepticon TUI/launcher already use (docs/architecture/runtime-contract.md):
 * assistants.search, threads.create/search/get, threads/{id}/state,
 * threads/{id}/runs (create/list/cancel), and the operator routes for RoE.
 *
 * Nothing here widens scope: the runtime stays the authority for RoE, budgets
 * and time windows, and the console only forwards operator actions.
 */

const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const ASSISTANT = /^[a-z][a-z0-9_]{0,63}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const WORKSPACE_PATH = /^\/[A-Za-z0-9._/-]{0,127}$/;
const READ_TIMEOUT = 8000;
const STATE_TIMEOUT = 10000;
const ACTIVE_RUN = new Set(["pending", "running"]);

function allowedOrigin(parsed) {
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    (host === "langgraph" && parsed.port === "2024")
  );
}

export function runtimeConfig(c) {
  const raw = c.env?.RUNTIME_URL;
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.username || parsed.password || !allowedOrigin(parsed)) return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  return {
    base: parsed.origin + path,
    token:
      typeof c.env?.RUNTIME_TOKEN === "string" ? c.env.RUNTIME_TOKEN.trim() : "",
  };
}

async function call(cfg, method, path, body, timeout = READ_TIMEOUT) {
  const res = await fetch(cfg.base + path, {
    method,
    headers: {
      ...(cfg.token ? { "x-api-key": cfg.token } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const detail =
      typeof data?.detail === "string"
        ? data.detail.slice(0, 500)
        : typeof data?.error === "string"
          ? data.error.slice(0, 500)
          : "";
    const error = new Error("runtime_rejected");
    error.status = res.status;
    error.detail = detail;
    throw error;
  }
  return data;
}

/* ── normalisation ─────────────────────────────────────────────── */

function str(value, max = 300) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function normalizeThread(thread) {
  const meta =
    thread && typeof thread.metadata === "object" && thread.metadata
      ? thread.metadata
      : {};
  const id = str(thread?.thread_id, 128);
  return {
    id,
    title: str(meta.title, 140) || `세션 ${id.slice(0, 8)}`,
    assistant: str(meta.assistantId, 64),
    engagement: str(meta.engagement_name, 80),
    workspace: str(meta.workspace_path, 140),
    status: str(thread?.status, 24) || "idle",
    createdAt: thread?.created_at ?? "",
    updatedAt: thread?.updated_at ?? "",
  };
}

export function stateInterrupts(state) {
  const out = [];
  const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
  for (const task of tasks) {
    const list = Array.isArray(task?.interrupts) ? task.interrupts : [];
    for (const item of list) {
      const v = item?.value;
      if (!v || typeof v !== "object") continue;
      if (v.type === "ask_user_question") {
        out.push({
          type: "question",
          id: str(v.id, 80),
          question: str(v.question, 2000),
          header: str(v.header, 120),
          options: (Array.isArray(v.options) ? v.options : [])
            .slice(0, 8)
            .map((o) => ({
              label: str(o?.label, 200),
              description: str(o?.description, 300),
            }))
            .filter((o) => o.label),
          multiSelect: v.multi_select === true,
          allowOther: v.allow_other !== false,
        });
      } else {
        out.push({
          type: "other",
          id: "",
          question: "",
          header: "",
          options: [],
          multiSelect: false,
          allowOther: true,
          payload: JSON.stringify(v).slice(0, 2000),
        });
      }
    }
  }
  return out;
}

export function normalizeObjectives(values) {
  const list = Array.isArray(values?.objectives) ? values.objectives : [];
  return list.slice(0, 200).map((o) => ({
    id: str(o?.id, 40),
    title: str(o?.title, 300),
    phase: str(o?.phase, 40),
    status: str(o?.status, 20) || "pending",
    priority: typeof o?.priority === "number" ? o.priority : null,
    owner: str(o?.owner, 60),
    mitre: (Array.isArray(o?.mitre) ? o.mitre : []).slice(0, 6).map((m) => str(m, 20)),
    blockedBy: (Array.isArray(o?.blocked_by) ? o.blocked_by : [])
      .slice(0, 6)
      .map((m) => str(m, 40)),
    outcome: o?.outcome == null ? "" : str(String(o.outcome), 80),
  }));
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((p) =>
        typeof p === "string" ? p : p && typeof p.text === "string" ? p.text : "",
      )
      .join("");
  return "";
}

export function normalizeMessages(values) {
  const list = Array.isArray(values?.messages) ? values.messages : [];
  return list.slice(-40).map((m) => {
    const role = String(m?.type ?? m?.role ?? "");
    return {
      role: role === "human" ? "user" : role === "ai" ? "assistant" : role,
      name: str(m?.name, 60),
      text: textOf(m?.content).slice(0, 1500),
    };
  });
}

function normalizeRuns(runs) {
  return (Array.isArray(runs) ? runs : [])
    .map((r) => ({
      id: str(r?.run_id, 128),
      status: str(r?.status, 24),
      assistant: str(r?.assistant_id, 64),
      createdAt: r?.created_at ?? "",
      updatedAt: r?.updated_at ?? "",
    }))
    .filter((r) => r.id);
}

function failure(c, err) {
  if (err?.message === "runtime_rejected") {
    if (err.status === 404) return c.json({ error: "not_found" }, 404);
    if (err.status === 409) return c.json({ error: "run_conflict" }, 409);
    return c.json({ error: "runtime_rejected", detail: err.detail ?? "" }, 502);
  }
  return c.json({ error: "runtime_unreachable" }, 502);
}

/* ── routes ────────────────────────────────────────────────────── */

export const runtime = new Hono();
runtime.use("*", requireOperator);

runtime.get("/overview", async (c) => {
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ configured: false, reachable: false });
  try {
    const [, assistants, threads] = await Promise.all([
      call(cfg, "GET", "/ok"),
      call(cfg, "POST", "/assistants/search", { limit: 100 }),
      call(cfg, "POST", "/threads/search", {
        limit: 30,
        offset: 0,
        sort_by: "updated_at",
        sort_order: "desc",
      }),
    ]);
    const rows = (Array.isArray(threads) ? threads : [])
      .map(normalizeThread)
      .filter((t) => t.id);
    const pending = [];
    const scanned = rows.slice(0, 20);
    const states = await Promise.allSettled(
      scanned.map((t) =>
        call(
          cfg,
          "GET",
          `/threads/${encodeURIComponent(t.id)}/state?subgraphs=false`,
          undefined,
          STATE_TIMEOUT,
        ),
      ),
    );
    states.forEach((r, i) => {
      if (r.status !== "fulfilled") return;
      const interrupts = stateInterrupts(r.value);
      if (!interrupts.length) return;
      const t = scanned[i];
      t.pending = interrupts.length;
      pending.push({
        threadId: t.id,
        title: t.title,
        engagement: t.engagement,
        assistant: t.assistant,
        updatedAt: t.updatedAt,
        interrupts,
      });
    });
    return c.json({
      configured: true,
      reachable: true,
      assistants: (Array.isArray(assistants) ? assistants : [])
        .map((a) => ({
          id: str(a?.graph_id ?? a?.assistant_id, 64),
          name: str(a?.name, 120),
        }))
        .filter((a) => a.id),
      threads: rows,
      pending,
    });
  } catch (err) {
    return c.json({
      configured: true,
      reachable: false,
      error: err?.message === "runtime_rejected" ? "runtime_rejected" : "runtime_unreachable",
    });
  }
});

runtime.get("/threads/:id", async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "invalid_thread" }, 400);
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  try {
    const [thread, state, runs] = await Promise.all([
      call(cfg, "GET", `/threads/${id}`),
      call(cfg, "GET", `/threads/${id}/state?subgraphs=false`, undefined, STATE_TIMEOUT),
      call(cfg, "GET", `/threads/${id}/runs?limit=20`),
    ]);
    const values = state?.values ?? {};
    return c.json({
      ...normalizeThread(thread),
      objectives: normalizeObjectives(values),
      messages: normalizeMessages(values),
      interrupts: stateInterrupts(state),
      runs: normalizeRuns(runs),
    });
  } catch (err) {
    return failure(c, err);
  }
});

const dispatchSchema = z.object({
  assistant: z.string().regex(ASSISTANT),
  message: z.string().trim().min(1).max(4000),
  engagement: z.string().regex(SLUG),
  workspace: z.string().regex(WORKSPACE_PATH).optional(),
});

runtime.post("/threads", bodyLimit({ maxSize: 16384 }), async (c) => {
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = dispatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  const { assistant, message, engagement } = body.data;
  const workspace = body.data.workspace ?? "/workspace";
  if (workspace.includes("..")) return c.json({ error: "invalid_workspace" }, 400);
  try {
    const known = await call(cfg, "POST", "/assistants/search", {
      graph_id: assistant,
      limit: 1,
    });
    if (
      !Array.isArray(known) ||
      !known.some((row) => row && row.graph_id === assistant)
    )
      return c.json({ error: "assistant_not_registered" }, 400);
    const thread = await call(cfg, "POST", "/threads", {
      metadata: {
        assistantId: assistant,
        engagement_name: engagement,
        workspace_path: workspace,
        title: message.slice(0, 100),
        lastUsed: new Date().toISOString(),
      },
    });
    const threadId = str(thread?.thread_id, 128);
    if (!ID.test(threadId))
      return c.json({ error: "runtime_rejected", detail: "thread id" }, 502);
    const run = await call(cfg, "POST", `/threads/${threadId}/runs`, {
      assistant_id: assistant,
      input: { messages: [{ role: "user", content: message }] },
      config: { configurable: { engagement_name: engagement, workspace_path: workspace } },
      multitask_strategy: "enqueue",
    });
    await record(c.env.DB, {
      kind: "dispatch",
      threadId,
      summary: `${assistant} 세션 시작 · ${engagement}`,
      detail: message,
    });
    return c.json(
      {
        threadId,
        runId: str(run?.run_id, 128),
        status: str(run?.status, 24) || "pending",
      },
      201,
    );
  } catch (err) {
    return failure(c, err);
  }
});

const messageSchema = z.object({ message: z.string().trim().min(1).max(4000) });

runtime.post("/threads/:id/messages", bodyLimit({ maxSize: 16384 }), async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "invalid_thread" }, 400);
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = messageSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  try {
    const [thread, runs] = await Promise.all([
      call(cfg, "GET", `/threads/${id}`),
      call(cfg, "GET", `/threads/${id}/runs?limit=1`),
    ]);
    const base = normalizeThread(thread);
    const latest = normalizeRuns(runs)[0];
    const assistant = base.assistant || latest?.assistant || "decepticon";
    if (!ASSISTANT.test(assistant))
      return c.json({ error: "assistant_unknown" }, 409);
    const run = await call(cfg, "POST", `/threads/${id}/runs`, {
      assistant_id: assistant,
      input: { messages: [{ role: "user", content: body.data.message }] },
      multitask_strategy: "enqueue",
    });
    await record(c.env.DB, {
      kind: "message",
      threadId: id,
      summary: `메시지 전송 · ${assistant}`,
      detail: body.data.message,
    });
    return c.json(
      { threadId: id, runId: str(run?.run_id, 128), status: str(run?.status, 24) || "pending" },
      201,
    );
  } catch (err) {
    return failure(c, err);
  }
});

const resumeSchema = z.object({
  answer: z.union([
    z.string().trim().min(1).max(2000),
    z.array(z.string().trim().min(1).max(200)).min(1).max(8),
    z.boolean(),
  ]),
});

runtime.post("/threads/:id/resume", bodyLimit({ maxSize: 16384 }), async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "invalid_thread" }, 400);
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = resumeSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  try {
    const [state, thread, runs] = await Promise.all([
      call(cfg, "GET", `/threads/${id}/state?subgraphs=false`, undefined, STATE_TIMEOUT),
      call(cfg, "GET", `/threads/${id}`),
      call(cfg, "GET", `/threads/${id}/runs?limit=1`),
    ]);
    if (!stateInterrupts(state).length)
      return c.json({ error: "no_pending_interrupt" }, 409);
    const latest = normalizeRuns(runs)[0];
    if (latest && ACTIVE_RUN.has(latest.status))
      return c.json({ error: "run_active" }, 409);
    const base = normalizeThread(thread);
    const assistant = base.assistant || latest?.assistant || "decepticon";
    if (!ASSISTANT.test(assistant))
      return c.json({ error: "assistant_unknown" }, 409);
    const run = await call(cfg, "POST", `/threads/${id}/runs`, {
      assistant_id: assistant,
      command: { resume: body.data.answer },
      multitask_strategy: "enqueue",
    });
    await record(c.env.DB, {
      kind: "resume",
      threadId: id,
      summary: `승인 응답 · ${assistant}`,
      detail: Array.isArray(body.data.answer)
        ? body.data.answer.join(", ")
        : String(body.data.answer),
    });
    return c.json(
      { threadId: id, runId: str(run?.run_id, 128), status: str(run?.status, 24) || "pending" },
      201,
    );
  } catch (err) {
    return failure(c, err);
  }
});

runtime.post("/threads/:id/cancel", async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "invalid_thread" }, 400);
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  try {
    const runs = normalizeRuns(await call(cfg, "GET", `/threads/${id}/runs?limit=3`));
    const active = runs.find((r) => ACTIVE_RUN.has(r.status));
    if (!active) return c.json({ cancelled: false });
    await call(cfg, "POST", `/threads/${id}/runs/${active.id}/cancel`, {});
    await record(c.env.DB, {
      kind: "cancel",
      threadId: id,
      summary: `실행 취소 요청 · ${active.id.slice(0, 12)}`,
      detail: "",
    });
    return c.json({ cancelled: true, runId: active.id });
  } catch (err) {
    return failure(c, err);
  }
});

runtime.get("/bundles", async (c) => {
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  try {
    const data = await call(cfg, "GET", "/_decepticon/bundles");
    return c.json(data ?? {});
  } catch (err) {
    return failure(c, err);
  }
});

runtime.post("/roe/validate", bodyLimit({ maxSize: 1048576 }), async (c) => {
  const cfg = runtimeConfig(c);
  if (!cfg) return c.json({ error: "runtime_not_configured" }, 503);
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object")
    return c.json({ error: "invalid" }, 400);
  try {
    const data = await call(cfg, "POST", "/_decepticon/roe/validate", body);
    return c.json({
      valid: true,
      sha256: str(data?.sha256, 64),
      engagementName: str(data?.engagement_name, 120),
    });
  } catch (err) {
    if (err?.message === "runtime_rejected")
      return c.json({ valid: false, detail: err.detail ?? "" }, err.status ?? 422);
    return failure(c, err);
  }
});

import { Hono } from "hono";
import { z } from "zod";

/**
 * Operator journal — an append-only record of console actions.
 *
 * Every dispatch/message/approval/cancel the console forwards to the runtime
 * is written here so an operator can reconstruct what was asked of the agent
 * and when. It is not the engagement evidence (that lives in the runtime
 * workspace); it only explains which console action produced which thread.
 */

const MAX_ROWS = 200;

export async function record(db, entry) {
  if (!db) return;
  try {
    await db
      .prepare(
        "INSERT INTO operator_journal (at, kind, thread_id, summary, detail) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        Date.now(),
        String(entry.kind).slice(0, 24),
        entry.threadId ? String(entry.threadId).slice(0, 128) : null,
        String(entry.summary ?? "").slice(0, 300),
        String(entry.detail ?? "").slice(0, 2000),
      )
      .run();
  } catch {
    /* journal is best-effort; never fail the operator action because of it */
  }
}

export const journal = new Hono();

journal.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT at, kind, thread_id AS threadId, summary, detail FROM operator_journal ORDER BY id DESC LIMIT ?",
  )
    .bind(MAX_ROWS)
    .all();
  return c.json(results ?? []);
});

const noteSchema = z.object({
  threadId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/).optional(),
  summary: z.string().trim().min(1).max(300),
  detail: z.string().max(2000).optional().default(""),
});

journal.post("/", async (c) => {
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = noteSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  await record(c.env.DB, {
    kind: "note",
    threadId: body.data.threadId ?? null,
    summary: body.data.summary,
    detail: body.data.detail,
  });
  return c.json({ saved: true }, 201);
});

import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
export const cases = new Hono();
const schema = z.object({
  incident: z.string().regex(/^(demo|live):[a-zA-Z0-9_-]{1,40}$/),
  owner: z.enum(["미지정", "정보보호팀", "전산실", "개인정보 담당"]),
  status: z.enum(["신규", "조사 중", "조치 완료"]),
  note: z.string().trim().min(1).max(600),
});
cases.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  const token = getCookie(c, "blue_workspace");
  const valid = z.uuid().safeParse(token).success;
  if (!valid && c.req.method !== "GET")
    return c.json({ error: "workspace" }, 403);
  const id = valid ? token : crypto.randomUUID();
  if (!valid)
    setCookie(c, "blue_workspace", id, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/api/cases",
      secure: new URL(c.req.url).protocol === "https:",
      maxAge: 2592000,
    });
  c.set("workspace", id);
  await next();
});
cases.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT incident,owner,status,note,saved FROM case_updates WHERE workspace=? ORDER BY id DESC LIMIT 500",
  )
    .bind(c.get("workspace"))
    .all();
  return c.json(results);
});
cases.post("/", bodyLimit({ maxSize: 8192 }), async (c) => {
  if (
    c.req.header("X-Blue-Console") !== "1" ||
    c.req.header("Content-Type") !== "application/json"
  )
    return c.json({ error: "format" }, 400);
  const body = schema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  const { incident, owner, status, note } = body.data;
  const saved = Date.now();
  await c.env.DB.prepare(
    "INSERT INTO case_updates(workspace,incident,owner,status,note,saved) VALUES(?,?,?,?,?,?)",
  )
    .bind(c.get("workspace"), incident, owner, status, note, saved)
    .run();
  return c.json({ ...body.data, saved }, 201);
});

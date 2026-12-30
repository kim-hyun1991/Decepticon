import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

/**
 * Operator sign-in for the agent operations console.
 *
 * The console key is a server secret (`CONSOLE_KEY`). A successful sign-in
 * issues an HMAC-signed, HttpOnly, SameSite=Strict cookie valid for 8 hours.
 * The cookie is not a user account: it only proves the browser knows the
 * configured console key. When `CONSOLE_KEY` is missing or too short every
 * operator route fails closed (503) — nothing is left public.
 */

export const COOKIE = "decepticon_operator";
const COOKIE_PATH = "/";
const TTL_SECONDS = 8 * 60 * 60;
const MIN_KEY_LENGTH = 8;
const enc = new TextEncoder();

function toBase64(buffer) {
  let out = "";
  for (const byte of new Uint8Array(buffer))
    out += String.fromCharCode(byte);
  return btoa(out);
}

async function mac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function sameString(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function secretOf(c) {
  const key = c.env?.CONSOLE_KEY;
  return typeof key === "string" && key.trim().length >= MIN_KEY_LENGTH
    ? key.trim()
    : null;
}

export function operatorConfigured(c) {
  return secretOf(c) !== null;
}

export async function operatorSignedIn(c) {
  const secret = secretOf(c);
  if (!secret) return false;
  const token = getCookie(c, COOKIE);
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  if (Number(exp) * 1000 <= Date.now()) return false;
  const expected = await mac(secret, `operator:v1:${exp}`);
  return sameString(sig, expected);
}

export async function requireOperator(c, next) {
  if (!operatorConfigured(c))
    return c.json({ error: "operator_not_configured" }, 503);
  if (!(await operatorSignedIn(c)))
    return c.json({ error: "operator_signin_required" }, 401);
  if (
    c.req.method !== "GET" &&
    c.req.method !== "HEAD" &&
    c.req.header("X-Operator-Console") !== "1"
  )
    return c.json({ error: "operator_header_required" }, 400);
  await next();
}

export const operator = new Hono();

operator.get("/status", async (c) =>
  c.json({
    configured: operatorConfigured(c),
    signedIn: await operatorSignedIn(c),
  }),
);

operator.post("/session", bodyLimit({ maxSize: 2048 }), async (c) => {
  const secret = secretOf(c);
  if (!secret) return c.json({ error: "operator_not_configured" }, 503);
  if (c.req.header("Content-Type") !== "application/json")
    return c.json({ error: "format" }, 400);
  const body = z
    .object({ key: z.string().min(1).max(512) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid" }, 400);
  const given = await mac(secret, `compare:${body.data.key}`);
  const wanted = await mac(secret, `compare:${secret}`);
  if (!sameString(given, wanted))
    return c.json({ error: "operator_key_rejected" }, 401);
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  setCookie(c, COOKIE, `${exp}.${await mac(secret, `operator:v1:${exp}`)}`, {
    httpOnly: true,
    sameSite: "Strict",
    path: COOKIE_PATH,
    secure: new URL(c.req.url).protocol === "https:",
    maxAge: TTL_SECONDS,
  });
  return c.json({ signedIn: true, expiresAt: exp * 1000 });
});

operator.delete("/session", async (c) => {
  deleteCookie(c, COOKIE, { path: COOKIE_PATH });
  return c.json({ signedIn: false });
});

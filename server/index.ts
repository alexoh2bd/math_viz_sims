import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createChatGptAuth } from "./chatgpt-auth.ts";
import { chatgptRoutes } from "./chatgpt-routes.ts";
import { openDb } from "./db.ts";

const port = Number(process.env.PORT ?? 8811);
const db = openDb(process.env.DB_PATH ?? "data/sessions.db");

const app = new Hono();

const chatgptAuth = createChatGptAuth({
  file: process.env.CHATGPT_AUTH_PATH ?? "data/chatgpt-auth.json",
  appUrl: process.env.APP_URL ?? "http://localhost:5173/",
});
app.route("/api/chatgpt", chatgptRoutes(chatgptAuth));

app.get("/api/health", (c) =>
  c.json({ ok: true, anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY) }),
);

app.post("/api/sessions", async (c) => {
  const body = await c.req.json<{ learnerId?: unknown; lessonId?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  if (typeof body.learnerId !== "string" || typeof body.lessonId !== "string") {
    return c.json({ error: "learnerId and lessonId are required" }, 400);
  }
  const id = randomUUID();
  db.prepare("INSERT INTO sessions (id, learner_id, lesson_id, started_at) VALUES (?, ?, ?, ?)").run(
    id, body.learnerId, body.lessonId, new Date().toISOString(),
  );
  return c.json({ id });
});

app.post("/api/sessions/:id/events", async (c) => {
  const id = c.req.param("id");
  if (!db.prepare("SELECT 1 FROM sessions WHERE id = ?").get(id)) return c.json({ error: "no such session" }, 404);
  const body = await c.req.json<{ kind?: unknown; payload?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  if (typeof body.kind !== "string") return c.json({ error: "kind is required" }, 400);
  db.prepare("INSERT INTO events (session_id, at, kind, payload) VALUES (?, ?, ?, ?)").run(
    id, new Date().toISOString(), body.kind, JSON.stringify(body.payload ?? {}),
  );
  return c.json({ ok: true });
});

app.get("/api/sessions/:id/events", (c) => {
  const rows = db
    .prepare("SELECT at, kind, payload FROM events WHERE session_id = ? ORDER BY id")
    .all(c.req.param("id")) as { at: string; kind: string; payload: string }[];
  return c.json(rows.map((r) => ({ at: r.at, kind: r.kind, payload: JSON.parse(r.payload) as unknown })));
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server on http://localhost:${info.port}`);
});

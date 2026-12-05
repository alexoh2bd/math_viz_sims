import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { openDb } from "./db.ts";
import { draftLesson } from "./lesson-drafts.ts";

const port = Number(process.env.PORT ?? 8811);
const db = openDb(process.env.DB_PATH ?? "data/sessions.db");

const app = new Hono();

app.get("/api/health", (c) =>
  c.json({ ok: true, anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY) }),
);

app.get("/api/lessons", (c) => {
  const learner = c.req.header("x-learner-id");
  if (!learner || learner.length > 128) return c.json({ error: "A learner ID is required." }, 400);
  const sessions = db.prepare(`
    SELECT lesson_id AS id, MAX(started_at) AS date FROM sessions
    WHERE learner_id = ? GROUP BY lesson_id ORDER BY date DESC LIMIT 30
  `).all(learner);
  const drafts = db.prepare(`
    SELECT id, topic, brief, created_at AS date FROM lesson_drafts
    WHERE learner_id = ? ORDER BY created_at DESC LIMIT 30
  `).all(learner);
  return c.json({ sessions, drafts });
});

app.post("/api/lessons", async (c) => {
  const learner = c.req.header("x-learner-id");
  const body = await c.req.json<{ topic?: unknown }>().catch(() => null);
  const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
  if (!learner || learner.length > 128 || !topic || topic.length > 2000) {
    return c.json({ error: "Enter a concept between 1 and 2,000 characters." }, 400);
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return c.json({ error: "Set ANTHROPIC_API_KEY on the server to create new lesson drafts." }, 503);

  try {
    const brief = await draftLesson(apiKey, topic);
    const id = randomUUID();
    const date = new Date().toISOString();
    db.prepare("INSERT INTO lesson_drafts VALUES (?, ?, ?, ?, ?)").run(id, learner, topic, brief, date);
    return c.json({ id, topic, brief, date }, 201);
  } catch {
    return c.json({ error: "The lesson draft could not be created. Try again in a moment." }, 502);
  }
});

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

app.get("/", serveStatic({ path: "./dist/index.html" }));
app.get("/assets/*", serveStatic({ root: "./dist" }));

export default app;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`server on http://localhost:${info.port}`);
  });
}

import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createChatGptAuth } from "./chatgpt-auth.ts";
import { createChatGptModel } from "./chatgpt-model.ts";
import { chatgptRoutes, tutorProvider } from "./chatgpt-routes.ts";
import { apiRoutes } from "./api.ts";
import { currentUser } from "./auth.ts";
import { openDb } from "./db.ts";
import { createTts } from "./tts.ts";
import { createStt } from "./stt.ts";
import { createOpenRouterModel } from "./openrouter.ts";
import { createTutor } from "./tutor.ts";

const port = Number(process.env.PORT ?? 8811);
const db = openDb(process.env.DB_PATH ?? "data/sessions.db");

const chatgptAuth = createChatGptAuth({
  file: process.env.CHATGPT_AUTH_PATH ?? "data/chatgpt-auth.json",
  appUrl: process.env.APP_URL ?? "http://localhost:5173/",
});
const openRouterKey = process.env.OPENROUTER_API_KEY;
// TUTOR_PROVIDER=chatgpt: the signed-in ChatGPT plan; otherwise OpenRouter, if it has a key.
const tutorModel =
  tutorProvider() === "chatgpt" ? createChatGptModel({ auth: chatgptAuth })
  : openRouterKey ? createOpenRouterModel({ apiKey: openRouterKey })
  : null;
const tutor = createTutor({ model: tutorModel });
const transcribe = createStt({ apiKey: process.env.ELEVENLABS_API_KEY });
const speak = createTts({ apiKey: process.env.ELEVENLABS_API_KEY, cacheDir: process.env.TTS_CACHE_DIR ?? "data/tts" });

const app = new Hono();
app.route("/api", apiRoutes(db));

app.route("/api/chatgpt", chatgptRoutes(chatgptAuth));

app.get("/api/health", (c) =>
  c.json({ ok: true, tutor: tutorModel ? tutorProvider() : false, voice: Boolean(process.env.ELEVENLABS_API_KEY) }),
);

// GET so an <audio> element can stream it directly. `text` is tutor text with $TeX$.
app.get("/api/speech", (c) => speak(c.req.query("text") ?? ""));

// One spoken turn from the learner: the raw recording in, { text } out.
app.post("/api/transcribe", async (c) => transcribe(await c.req.arrayBuffer(), c.req.header("content-type") ?? ""));

// One tutor turn, streamed back as newline-delimited JSON (see TutorEvent).
app.post("/api/tutor", async (c) => tutor(await c.req.json().catch(() => null)));

app.post("/api/sessions", async (c) => {
  const body = await c.req.json<{ learnerId?: unknown; lessonId?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  if (typeof body.learnerId !== "string" || typeof body.lessonId !== "string") {
    return c.json({ error: "learnerId and lessonId are required" }, 400);
  }
  const id = randomUUID();
  db.prepare("INSERT INTO sessions (id, learner_id, user_id, lesson_id, started_at) VALUES (?, ?, ?, ?, ?)").run(
    id, body.learnerId, currentUser(db, c)?.id ?? null, body.lessonId, new Date().toISOString(),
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

import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createChatGptAuth } from "./chatgpt-auth.ts";
import { createChatGptModel } from "./chatgpt-model.ts";
import { chatgptRoutes } from "./chatgpt-routes.ts";
import { apiRoutes } from "./api.ts";
import { currentUser } from "./auth.ts";
import { openDb } from "./db.ts";
import { createTts } from "./tts.ts";
import { createStt } from "./stt.ts";
import { createOpenRouterModel, createOpenRouterQuestions } from "./openrouter.ts";
import { createSuggester, SuggestError } from "./suggest.ts";
import { createTutor } from "./tutor.ts";
import { createSceneAgentTutor } from "./scene-agent.ts";

const port = Number(process.env.PORT ?? 8811);
const db = openDb(process.env.DB_PATH ?? "data/sessions.db");

const chatgptAuth = createChatGptAuth({
  file: process.env.CHATGPT_AUTH_PATH ?? "data/chatgpt-auth.json",
  appUrl: process.env.APP_URL ?? "http://localhost:5173/",
});
const openRouterKey = process.env.OPENROUTER_API_KEY;
// Both models stay ready; each tutor turn says which to use. ChatGPT needs a sign-in first.
const tutor = createTutor({
  models: {
    chatgpt: createChatGptModel({ auth: chatgptAuth }),
    ...(openRouterKey ? { openrouter: createOpenRouterModel({ apiKey: openRouterKey }) } : {}),
  },
});
// PROTOTYPE (docs/scene-agent.md): the same tutor with edit_scene, for lesson.html?agent.
const sceneAgentTutor = createSceneAgentTutor({
  models: {
    chatgpt: createChatGptModel({ auth: chatgptAuth }),
    ...(openRouterKey ? { openrouter: createOpenRouterModel({ apiKey: openRouterKey }) } : {}),
  },
});
// Suggested questions run on the cheap model only: they are offered, never relied on.
const suggest = createSuggester({ model: openRouterKey ? createOpenRouterQuestions({ apiKey: openRouterKey, model: process.env.QUESTIONS_MODEL }) : undefined });
const transcribe = createStt({ apiKey: process.env.ELEVENLABS_API_KEY });
const speak = createTts({ apiKey: process.env.ELEVENLABS_API_KEY, cacheDir: process.env.TTS_CACHE_DIR ?? "data/tts" });

const app = new Hono();
app.route("/api", apiRoutes(db));

app.route("/api/chatgpt", chatgptRoutes(chatgptAuth));

app.get("/api/health", (c) =>
  c.json({ ok: true, openrouter: Boolean(openRouterKey), voice: Boolean(process.env.ELEVENLABS_API_KEY) }),
);

// GET so an <audio> element can stream it directly. `text` is tutor text with $TeX$.
app.get("/api/speech", (c) => speak(c.req.query("text") ?? ""));

// One spoken turn from the learner: the raw recording in, { text } out.
app.post("/api/transcribe", async (c) => transcribe(await c.req.arrayBuffer(), c.req.header("content-type") ?? ""));

// One tutor turn, streamed back as newline-delimited JSON (see TutorEvent).
app.post("/api/tutor", async (c) => tutor(await c.req.json().catch(() => null)));
app.post("/api/tutor-agent", async (c) => sceneAgentTutor(await c.req.json().catch(() => null)));

// Two or three questions the learner could ask next (see server/suggest.ts).
app.post("/api/suggest", async (c) => {
  try {
    return c.json(await suggest(await c.req.json().catch(() => null)));
  } catch (err) {
    if (err instanceof SuggestError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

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

const MAX_BATCH = 200;

app.post("/api/sessions/:id/events", async (c) => {
  const id = c.req.param("id");
  if (!db.prepare("SELECT 1 FROM sessions WHERE id = ?").get(id)) return c.json({ error: "no such session" }, 404);
  // One event, or a batch: { events: [{ kind, payload, ago }] }, ago being how many ms before now it happened.
  const body = await c.req.json<{ kind?: unknown; payload?: unknown; events?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  const events: Record<string, unknown>[] = Array.isArray(body.events) ? (body.events as Record<string, unknown>[]) : [body];
  if (!events.length || events.length > MAX_BATCH || events.some((e) => typeof e?.kind !== "string")) {
    return c.json({ error: `kind is required, for 1 to ${MAX_BATCH} events` }, 400);
  }
  const now = Date.now();
  const insert = db.prepare("INSERT INTO events (session_id, at, kind, payload) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const e of events) {
      // A client may say an event is older than now, by at most a minute; never newer.
      const ago = typeof e.ago === "number" && Number.isFinite(e.ago) ? Math.min(60_000, Math.max(0, e.ago)) : 0;
      insert.run(id, new Date(now - ago).toISOString(), e.kind as string, JSON.stringify(e.payload ?? {}));
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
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

import { Hono } from "hono";
import type { ChatGptAuth } from "./chatgpt-auth.ts";
import { createChatGptModel } from "./chatgpt-model.ts";

/** Which model the tutor uses: TUTOR_PROVIDER=chatgpt, otherwise OpenRouter. */
export function tutorProvider(env: NodeJS.ProcessEnv = process.env): "chatgpt" | "openrouter" {
  return env.TUTOR_PROVIDER === "chatgpt" ? "chatgpt" : "openrouter";
}

// The OAuth callback itself is served by the listener in chatgpt-auth.ts on
// 127.0.0.1:1455, because OpenAI only redirects to a loopback address.
export function chatgptRoutes(auth: ChatGptAuth) {
  return new Hono()
    .get("/login", async (c) => c.redirect(await auth.startLogin({ consent: c.req.query("consent") === "1" })))
    .get("/status", (c) => c.json({ ...auth.status(), provider: tutorProvider() }))
    .get("/models", async (c) => c.json(await createChatGptModel({ auth }).listModels()))
    .post("/logout", async (c) => c.json(await auth.logout()));
}

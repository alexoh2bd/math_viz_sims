import { Hono } from "hono";
import type { ChatGptAuth } from "./chatgpt-auth.ts";

/** Which model the tutor uses: TUTOR_PROVIDER=chatgpt, otherwise OpenRouter. */
export function tutorProvider(env: NodeJS.ProcessEnv = process.env): "chatgpt" | "openrouter" {
  return env.TUTOR_PROVIDER === "chatgpt" ? "chatgpt" : "openrouter";
}

// The OAuth callback itself is served by the listener in chatgpt-auth.ts on
// 127.0.0.1:1455, the redirect URI OpenAI has registered for the Codex client.
export function chatgptRoutes(auth: ChatGptAuth) {
  return new Hono()
    .get("/login", async (c) => c.redirect(await auth.startLogin()))
    .get("/status", (c) => c.json({ ...auth.status(), provider: tutorProvider() }))
    .post("/logout", (c) => {
      auth.logout();
      return c.json({ signedIn: false });
    });
}

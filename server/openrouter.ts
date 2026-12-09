import type { QuestionModel } from "./suggest.ts";
import type { TutorModel } from "./tutor.ts";

/** A cheap, fast model; answer checking never depends on it. */
export const OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash-1017";

/** The tutor's model over OpenRouter's OpenAI-compatible chat completions. */
export function createOpenRouterModel(opts: { apiKey: string; fetch?: typeof fetch }): TutorModel {
  const doFetch = opts.fetch ?? fetch;
  return {
    async streamChat({ system, messages, tools, onText }) {
      const res = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          stream: true,
          // Thinking first costs seconds of silence; the lesson, not the model, decides what is right.
          reasoning: { enabled: false },
          // Providers for the same model differ a lot in time to first token; a reply that starts late feels broken.
          provider: { sort: "latency" },
          max_tokens: 400,
          temperature: 0.5,
          messages: [{ role: "system", content: system }, ...messages],
          tools,
        }),
      });
      if (!res.ok || !res.body) throw new Error(`openrouter ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);

      let text = "";
      const calls: { id: string; name: string; args: string }[] = [];
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith("data:")) continue; // blank lines and ": keep-alive" comments
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          const json = JSON.parse(data) as {
            error?: { message?: string };
            choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[];
          };
          if (json.error) throw new Error(`openrouter: ${json.error.message ?? "error"}`);
          const delta = json.choices?.[0]?.delta;
          if (delta?.content) {
            text += delta.content;
            onText(delta.content);
          }
          for (const tc of delta?.tool_calls ?? []) {
            const c = (calls[tc.index] ??= { id: "", name: "", args: "" });
            if (tc.id) c.id = tc.id;
            if (tc.function?.name) c.name += tc.function.name;
            if (tc.function?.arguments) c.args += tc.function.arguments;
          }
        }
      }
      const toolCalls = calls
        .filter((c) => c.name)
        .map((c, i) => ({ id: c.id || `call_${i}`, type: "function" as const, function: { name: c.name, arguments: c.args || "{}" } }));
      return { text, toolCalls };
    },
  };
}

/**
 * The model that writes suggested questions: the same cheap model, asked for
 * JSON only, short, and a little warmer so the questions vary.
 */
export function createOpenRouterQuestions(opts: { apiKey: string; fetch?: typeof fetch; model?: string }): QuestionModel {
  const doFetch = opts.fetch ?? fetch;
  return {
    async completeJson({ system, user, signal }) {
      const res = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal,
        headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: opts.model ?? OPENROUTER_MODEL,
          reasoning: { enabled: false },
          provider: { sort: "latency" },
          response_format: { type: "json_object" },
          max_tokens: 260,
          temperature: 0.8,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
      });
      if (!res.ok) throw new Error(`openrouter ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
      const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
      return json.choices?.[0]?.message?.content ?? "";
    },
  };
}

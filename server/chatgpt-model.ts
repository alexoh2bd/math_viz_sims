// The tutor's streaming chat call on the user's ChatGPT plan, through the public
// Responses API with the Sign in with ChatGPT access token:
// https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
// Callers speak OpenAI chat-completions shapes (the same ones the OpenRouter tutor
// uses); this file converts to and from the Responses format, following the
// preview rules in .../preview-limitations:
//   - store: false and stream: true, the full history in `input` every time
//   - system prompt via `instructions`; system-role items are rejected
//   - function tools inside a namespace, here an additional_tools input item
//   - no temperature, max_output_tokens, metadata, previous_response_id, ...

import type { ChatGptAuth } from "./chatgpt-auth.ts";

export const OPENAI_API = "https://api.openai.com/v1";
// The fast, affordable model in the Codex catalog. Check what an account can use
// with listModels(); not every model is available to every plan.
export const DEFAULT_CHATGPT_MODEL = "gpt-6-luna";

// ---- OpenAI chat-completions shapes (what the tutor already uses) ----

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ChatTool {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

export interface StreamChatRequest {
  system: string;
  messages: ChatMessage[];
  tools?: ChatTool[];
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}

export interface StreamChatResult {
  text: string;
  toolCalls: ToolCall[];
}

/**
 * A failed ChatGPT-plan request. `code` is OpenAI's error code when there is one, e.g.
 * subscription_sharing_usage_limit_exceeded: send the user to SIWC.usageUrl ("Manage usage").
 */
export class ChatGptPlanError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export interface ChatGptModelOptions {
  auth: Pick<ChatGptAuth, "getAccessToken">;
  model?: string;
  /** Reasoning effort; "low" is the lowest gpt-6-luna accepts. */
  effort?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export function createChatGptModel(opts: ChatGptModelOptions) {
  const model = opts.model ?? DEFAULT_CHATGPT_MODEL;
  const baseUrl = (opts.baseUrl ?? OPENAI_API).replace(/\/$/, "");
  const doFetch = opts.fetch ?? fetch;

  return {
    model,

    async streamChat(req: StreamChatRequest): Promise<StreamChatResult> {
      const res = await doFetch(`${baseUrl}/responses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await opts.auth.getAccessToken()}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(toResponsesRequest(req, model, opts.effort ?? "low")),
        signal: req.signal,
      });
      if (!res.ok || !res.body) throw await httpError(res);
      return readResponsesStream(res.body, req.onText, res.headers.get("x-request-id") ?? undefined);
    },

    /** Models the signed-in account can use, in the server's order. */
    async listModels(): Promise<{ slug: string; displayName: string }[]> {
      const res = await doFetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${await opts.auth.getAccessToken()}` },
      });
      if (!res.ok) throw await httpError(res);
      const body = (await res.json()) as { models?: { slug: string; display_name?: string; visibility?: string }[] };
      return (body.models ?? [])
        .filter((m) => m.visibility === "list")
        .map((m) => ({ slug: m.slug, displayName: m.display_name ?? m.slug }));
    },
  };
}

async function httpError(res: Response): Promise<ChatGptPlanError> {
  const text = await res.text().catch(() => "");
  let code: string | undefined;
  let detail = text.slice(0, 500);
  try {
    // Either the standard { error: { code, message } } or a bare { detail } from admission.
    const body = JSON.parse(text) as { error?: { code?: string; message?: string }; detail?: string };
    code = body.error?.code;
    detail = body.error?.message ?? body.detail ?? detail;
  } catch {}
  const requestId = res.headers.get("x-request-id") ?? undefined;
  return new ChatGptPlanError(`ChatGPT plan request failed (HTTP ${res.status}${code ? `, ${code}` : ""}): ${detail}`, res.status, code, requestId);
}

// ---- chat-completions -> Responses ----

type ResponsesItem = Record<string, unknown>;

function toResponsesRequest(req: StreamChatRequest, model: string, effort: string) {
  const input: ResponsesItem[] = [];
  if (req.tools?.length) {
    input.push({
      type: "additional_tools",
      role: "developer",
      tools: [
        {
          type: "namespace",
          name: "functions",
          description: "",
          tools: req.tools.map((t) => ({
            type: "function",
            name: t.function.name,
            description: t.function.description ?? "",
            strict: false,
            parameters: t.function.parameters ?? { type: "object", properties: {} },
          })),
        },
      ],
    });
  }
  for (const m of req.messages) {
    if (m.role === "system") input.push(message("developer", "input_text", m.content));
    else if (m.role === "user") input.push(message("user", "input_text", m.content));
    else if (m.role === "tool") input.push({ type: "function_call_output", call_id: m.tool_call_id, output: m.content });
    else if (m.role === "assistant") {
      if (m.content) input.push(message("assistant", "output_text", m.content));
      for (const c of m.tool_calls ?? []) {
        input.push({ type: "function_call", namespace: "functions", name: c.function.name, arguments: c.function.arguments, call_id: c.id });
      }
    }
  }
  return { model, instructions: req.system, input, reasoning: { effort }, store: false, stream: true };
}

function message(role: string, type: "input_text" | "output_text", text: string): ResponsesItem {
  return { type: "message", role, content: [{ type, text }] };
}

// ---- Responses SSE -> text + chat-completions tool calls ----

async function readResponsesStream(
  body: ReadableStream<Uint8Array>,
  onText: ((delta: string) => void) | undefined,
  requestId: string | undefined,
): Promise<StreamChatResult> {
  let text = "";
  const toolCalls: ToolCall[] = [];
  for await (const event of sseEvents(body)) {
    switch (event.type) {
      case "response.output_text.delta": {
        const delta = typeof event.delta === "string" ? event.delta : "";
        text += delta;
        if (delta) onText?.(delta);
        break;
      }
      case "response.output_item.done": {
        const item = event.item as Record<string, unknown> | undefined;
        if (item?.type === "function_call") {
          toolCalls.push({
            id: String(item.call_id),
            type: "function",
            function: { name: String(item.name), arguments: typeof item.arguments === "string" ? item.arguments : "{}" },
          });
        }
        break;
      }
      case "response.completed":
        return { text, toolCalls };
      case "response.incomplete": {
        const reason = (event.response as { incomplete_details?: { reason?: string } } | undefined)?.incomplete_details?.reason;
        throw new ChatGptPlanError(`ChatGPT response incomplete: ${reason ?? "unknown reason"}`, undefined, "incomplete", requestId);
      }
      case "response.failed": {
        // Usage limits arrive here too, after streaming has begun.
        const error = (event.response as { error?: { code?: string; message?: string } } | undefined)?.error;
        throw new ChatGptPlanError(`ChatGPT response failed: ${error?.message ?? error?.code ?? "unknown error"}`, undefined, error?.code, requestId);
      }
      case "error": {
        const code = typeof event.code === "string" ? event.code : undefined;
        throw new ChatGptPlanError(`ChatGPT stream error: ${String(event.message ?? code ?? "unknown")}`, undefined, code, requestId);
      }
    }
  }
  throw new ChatGptPlanError("ChatGPT stream ended before response.completed", undefined, undefined, requestId);
}

async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, "\n");
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data && data !== "[DONE]") yield JSON.parse(data) as Record<string, unknown>;
    }
  }
}

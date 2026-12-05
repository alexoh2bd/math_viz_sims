// The tutor's streaming chat call, sent to the ChatGPT-subscription backend the
// Codex CLI uses. Callers speak OpenAI chat-completions shapes (the same ones the
// OpenRouter tutor uses); this file converts to and from the Responses API format.
//
// From github.com/openai/codex (codex-rs):
//   model-provider-info/src/lib.rs   base URL https://chatgpt.com/backend-api/codex
//   codex-api/src/endpoint/responses.rs  POST {base}/responses, Accept: text/event-stream
//   http-client/src/openai_headers.rs    chatgpt-account-id header
//   core/src/client.rs                   request body: store false, stream true,
//                                        tool_choice auto, instructions as a developer message
//   tools/src/tool_spec.rs               "Responses Lite" models get their function tools as an
//                                        additional_tools input item in the "functions" namespace
//   models-manager/models.json           gpt-6-luna: "Fast and affordable", lowest effort "low",
//                                        Responses Lite; gpt-5.5 is the one non-Lite model
//   codex-api/src/sse/responses.rs       stream events handled below

import { randomUUID } from "node:crypto";
import { CODEX_OAUTH, type ChatGptAuth } from "./chatgpt-auth.ts";

export const CHATGPT_BACKEND = "https://chatgpt.com/backend-api/codex";
export const DEFAULT_CHATGPT_MODEL = "gpt-6-luna";
// Models Codex sends top-level `tools` for; all others use Responses Lite.
const NON_LITE_MODELS = new Set(["gpt-5.5"]);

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

export interface ChatGptModelOptions {
  auth: Pick<ChatGptAuth, "getAccess">;
  model?: string;
  /** Reasoning effort; "low" is the lowest the current Codex models accept. */
  effort?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

export function createChatGptModel(opts: ChatGptModelOptions) {
  const model = opts.model ?? DEFAULT_CHATGPT_MODEL;
  const baseUrl = (opts.baseUrl ?? CHATGPT_BACKEND).replace(/\/$/, "");
  const doFetch = opts.fetch ?? fetch;
  const lite = !NON_LITE_MODELS.has(model);

  async function send(body: string, forceRefresh: boolean, signal?: AbortSignal) {
    const { accessToken, accountId } = await opts.auth.getAccess({ forceRefresh });
    return doFetch(`${baseUrl}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "chatgpt-account-id": accountId,
        originator: CODEX_OAUTH.originator,
        "session-id": randomUUID(),
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body,
      signal,
    });
  }

  return {
    model,
    async streamChat(req: StreamChatRequest): Promise<StreamChatResult> {
      const body = JSON.stringify(toResponsesRequest(req, model, opts.effort ?? "low", lite));
      let res = await send(body, false, req.signal);
      // Codex refreshes once after a 401 and retries.
      if (res.status === 401) res = await send(body, true, req.signal);
      if (!res.ok || !res.body) {
        const detail = await res.text().catch(() => "");
        throw new Error(`ChatGPT backend HTTP ${res.status}: ${detail.slice(0, 500)}`);
      }
      return readResponsesStream(res.body, req.onText);
    },
  };
}

// ---- chat-completions -> Responses ----

type ResponsesItem = Record<string, unknown>;

function toResponsesRequest(req: StreamChatRequest, model: string, effort: string, lite: boolean) {
  const input: ResponsesItem[] = [];
  const functions = (req.tools ?? []).map((t) => ({
    type: "function",
    name: t.function.name,
    description: t.function.description ?? "",
    strict: false,
    parameters: t.function.parameters ?? { type: "object", properties: {} },
  }));
  if (lite && functions.length > 0) {
    input.push({
      type: "additional_tools",
      role: "developer",
      tools: [{ type: "namespace", name: "functions", description: "", tools: functions }],
    });
  }
  if (req.system) input.push(message("developer", "input_text", req.system));
  for (const m of req.messages) {
    if (m.role === "system") input.push(message("developer", "input_text", m.content));
    else if (m.role === "user") input.push(message("user", "input_text", m.content));
    else if (m.role === "tool") input.push({ type: "function_call_output", call_id: m.tool_call_id, output: m.content });
    else if (m.role === "assistant") {
      if (m.content) input.push(message("assistant", "output_text", m.content));
      for (const c of m.tool_calls ?? []) {
        input.push({
          type: "function_call",
          name: c.function.name,
          ...(lite ? { namespace: "functions" } : {}),
          arguments: c.function.arguments,
          call_id: c.id,
        });
      }
    }
  }
  return {
    model,
    stream: true,
    input,
    ...(!lite && functions.length > 0 ? { tools: functions } : {}),
    tool_choice: "auto",
    parallel_tool_calls: true,
    reasoning: { effort },
    store: false,
    include: [],
  };
}

function message(role: string, type: "input_text" | "output_text", text: string): ResponsesItem {
  return { type: "message", role, content: [{ type, text }] };
}

// ---- Responses SSE -> text + chat-completions tool calls ----

async function readResponsesStream(
  body: ReadableStream<Uint8Array>,
  onText?: (delta: string) => void,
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
      case "response.incomplete":
        return { text, toolCalls };
      case "response.failed": {
        const error = (event.response as { error?: { message?: string } } | undefined)?.error;
        throw new Error(`ChatGPT response failed: ${error?.message ?? "unknown error"}`);
      }
      case "error":
        throw new Error(`ChatGPT stream error: ${String(event.message ?? event.code ?? "unknown")}`);
    }
  }
  throw new Error("ChatGPT stream ended before response.completed");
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

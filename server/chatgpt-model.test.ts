import { describe, expect, it } from "vitest";
import { CHATGPT_BACKEND, createChatGptModel, type ChatMessage, type ChatTool } from "./chatgpt-model.ts";

const tools: ChatTool[] = [
  {
    type: "function",
    function: {
      name: "highlight",
      description: "Highlight a scene object",
      parameters: { type: "object", properties: { target: { type: "string" } }, required: ["target"] },
    },
  },
];

const messages: ChatMessage[] = [
  { role: "user", content: "What is the circulation?" },
  {
    role: "assistant",
    content: "Let's look at the boundary.",
    tool_calls: [{ id: "call_1", type: "function", function: { name: "highlight", arguments: '{"target":"boundary"}' } }],
  },
  { role: "tool", tool_call_id: "call_1", content: "ok" },
];

const sse = (events: unknown[], chunkSize = 7) => {
  const text = events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  const bytes = new TextEncoder().encode(text);
  // Small chunks so events straddle chunk boundaries.
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize));
      c.close();
    },
  });
};

/** A fake chatgpt.com backend plus a fake auth that counts forced refreshes. */
function fakeBackend(responses: (() => Response)[]) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const forced: boolean[] = [];
  const auth = {
    async getAccess(o: { forceRefresh?: boolean } = {}) {
      forced.push(Boolean(o.forceRefresh));
      return { accessToken: o.forceRefresh ? "tok_2" : "tok_1", accountId: "acct_1" };
    },
  };
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) });
    return responses.shift()!();
  }) as typeof fetch;
  return { calls, forced, auth, fetchFn };
}

const done = { type: "response.completed", response: { id: "resp_1" } };

describe("streamChat request", () => {
  it("sends the Codex Responses Lite request to the ChatGPT backend", async () => {
    const b = fakeBackend([() => new Response(sse([done]))]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    await model.streamChat({ system: "You are a Socratic tutor.", messages, tools });

    const { url, headers, body } = b.calls[0]!;
    expect(url).toBe(`${CHATGPT_BACKEND}/responses`);
    expect(headers).toMatchObject({
      Authorization: "Bearer tok_1",
      "chatgpt-account-id": "acct_1",
      originator: "codex_cli_rs",
      Accept: "text/event-stream",
    });
    expect(body).toMatchObject({
      model: "gpt-6-luna",
      stream: true,
      store: false,
      tool_choice: "auto",
      reasoning: { effort: "low" },
    });
    expect(body.tools).toBeUndefined();
    expect(body.input).toEqual([
      {
        type: "additional_tools",
        role: "developer",
        tools: [
          {
            type: "namespace",
            name: "functions",
            description: "",
            tools: [
              {
                type: "function",
                name: "highlight",
                description: "Highlight a scene object",
                strict: false,
                parameters: tools[0]!.function.parameters,
              },
            ],
          },
        ],
      },
      { type: "message", role: "developer", content: [{ type: "input_text", text: "You are a Socratic tutor." }] },
      { type: "message", role: "user", content: [{ type: "input_text", text: "What is the circulation?" }] },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "Let's look at the boundary." }] },
      { type: "function_call", name: "highlight", namespace: "functions", arguments: '{"target":"boundary"}', call_id: "call_1" },
      { type: "function_call_output", call_id: "call_1", output: "ok" },
    ]);
  });

  it("sends top-level tools for a non-Lite model", async () => {
    const b = fakeBackend([() => new Response(sse([done]))]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn, model: "gpt-5.5" });
    await model.streamChat({ system: "sys", messages, tools });
    const body = b.calls[0]!.body as { tools: unknown[]; input: { type: string; namespace?: string }[] };
    expect(body.tools).toEqual([
      { type: "function", name: "highlight", description: "Highlight a scene object", strict: false, parameters: tools[0]!.function.parameters },
    ]);
    expect(body.input.some((i) => i.type === "additional_tools")).toBe(false);
    expect(body.input.find((i) => i.type === "function_call")!.namespace).toBeUndefined();
  });

  it("refreshes the token and retries once after a 401", async () => {
    const b = fakeBackend([() => new Response("expired", { status: 401 }), () => new Response(sse([done]))]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    await model.streamChat({ system: "sys", messages: [] });
    expect(b.forced).toEqual([false, true]);
    expect(b.calls[1]!.headers.Authorization).toBe("Bearer tok_2");
  });

  it("throws with the backend's message on other HTTP errors", async () => {
    const b = fakeBackend([() => new Response("usage limit reached", { status: 429 })]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    await expect(model.streamChat({ system: "sys", messages: [] })).rejects.toThrow(/429: usage limit reached/);
  });
});

describe("streamChat response", () => {
  it("streams text deltas and collects function calls in chat-completions shape", async () => {
    const b = fakeBackend([
      () =>
        new Response(
          sse([
            { type: "response.created", response: { id: "resp_1" } },
            { type: "response.output_item.added", item: { type: "message" } },
            { type: "response.output_text.delta", delta: "What happens " },
            { type: "response.output_text.delta", delta: "on the boundary?" },
            { type: "response.output_item.done", item: { type: "message", content: [] } },
            { type: "response.function_call_arguments.delta", delta: '{"tar' },
            {
              type: "response.output_item.done",
              item: { type: "function_call", call_id: "call_9", name: "highlight", namespace: "functions", arguments: '{"target":"curl"}' },
            },
            { type: "response.output_item.done", item: { type: "function_call", call_id: "call_10", name: "camera", arguments: "{}" } },
            done,
          ]),
        ),
    ]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    const deltas: string[] = [];
    const result = await model.streamChat({ system: "sys", messages, tools, onText: (d) => deltas.push(d) });

    expect(deltas).toEqual(["What happens ", "on the boundary?"]);
    expect(result).toEqual({
      text: "What happens on the boundary?",
      toolCalls: [
        { id: "call_9", type: "function", function: { name: "highlight", arguments: '{"target":"curl"}' } },
        { id: "call_10", type: "function", function: { name: "camera", arguments: "{}" } },
      ],
    });
  });

  it("throws when the response fails", async () => {
    const b = fakeBackend([
      () => new Response(sse([{ type: "response.failed", response: { error: { message: "model overloaded" } } }])),
    ]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    await expect(model.streamChat({ system: "sys", messages: [] })).rejects.toThrow("model overloaded");
  });

  it("throws when the stream ends without response.completed", async () => {
    const b = fakeBackend([() => new Response(sse([{ type: "response.output_text.delta", delta: "Hi" }]))]);
    const model = createChatGptModel({ auth: b.auth, fetch: b.fetchFn });
    await expect(model.streamChat({ system: "sys", messages: [] })).rejects.toThrow(/ended before/);
  });
});

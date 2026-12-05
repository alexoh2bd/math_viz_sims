import { describe, expect, it } from "vitest";
import { ChatGptPlanError, createChatGptModel, type ChatMessage, type ChatTool } from "./chatgpt-model.ts";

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
  { role: "system", content: "The learner is on step 2." },
];

const sse = (events: unknown[], chunkSize = 7) => {
  const text = events.map((e) => `event: ${(e as { type: string }).type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join("");
  const bytes = new TextEncoder().encode(text);
  // Small chunks so events straddle chunk boundaries.
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize));
      c.close();
    },
  });
};

/** A fake api.openai.com that records requests and replays canned responses. */
function fakeApi(...responses: (() => Response)[]) {
  const calls: { url: string; headers: Record<string, string>; body?: Record<string, unknown> }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: init!.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return responses.shift()!();
  }) as typeof fetch;
  const model = createChatGptModel({ auth: { getAccessToken: async () => "tok_1" }, fetch: fetchFn });
  return { calls, model };
}

const done = { type: "response.completed", response: { id: "resp_1" } };

describe("streamChat request", () => {
  it("sends a Responses request to the public API with the plan-usage rules", async () => {
    const api = fakeApi(() => new Response(sse([done])));
    await api.model.streamChat({ system: "You are a Socratic tutor.", messages, tools });

    const { url, headers, body } = api.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(headers).toMatchObject({ Authorization: "Bearer tok_1", Accept: "text/event-stream" });
    expect(body).toEqual({
      model: "gpt-6-luna",
      instructions: "You are a Socratic tutor.",
      reasoning: { effort: "low" },
      store: false,
      stream: true,
      input: [
        {
          type: "additional_tools",
          role: "developer",
          tools: [
            {
              type: "namespace",
              name: "functions",
              description: "",
              tools: [
                { type: "function", name: "highlight", description: "Highlight a scene object", strict: false, parameters: tools[0]!.function.parameters },
              ],
            },
          ],
        },
        { type: "message", role: "user", content: [{ type: "input_text", text: "What is the circulation?" }] },
        { type: "message", role: "assistant", content: [{ type: "output_text", text: "Let's look at the boundary." }] },
        { type: "function_call", namespace: "functions", name: "highlight", arguments: '{"target":"boundary"}', call_id: "call_1" },
        { type: "function_call_output", call_id: "call_1", output: "ok" },
        { type: "message", role: "developer", content: [{ type: "input_text", text: "The learner is on step 2." }] },
      ],
    });
  });

  it("omits the tools item when there are no tools", async () => {
    const api = fakeApi(() => new Response(sse([done])));
    await api.model.streamChat({ system: "sys", messages: [{ role: "user", content: "hi" }] });
    expect(api.calls[0]!.body!.input).toEqual([{ type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }]);
  });

  it("reports HTTP errors with OpenAI's code and request id", async () => {
    const api = fakeApi(() =>
      Response.json({ error: { code: "subscription_sharing_usage_limit_exceeded", message: "limit" } }, { status: 429, headers: { "x-request-id": "req_9" } }),
    );
    const err = (await api.model.streamChat({ system: "sys", messages: [] }).catch((e: unknown) => e)) as ChatGptPlanError;
    expect(err).toBeInstanceOf(ChatGptPlanError);
    expect({ status: err.status, code: err.code, requestId: err.requestId }).toEqual({
      status: 429,
      code: "subscription_sharing_usage_limit_exceeded",
      requestId: "req_9",
    });
  });

  it("reports an admission error that has only a detail message", async () => {
    const api = fakeApi(() => Response.json({ detail: "direct routing unavailable" }, { status: 503 }));
    await expect(api.model.streamChat({ system: "sys", messages: [] })).rejects.toThrow(/503.*direct routing unavailable/);
  });
});

describe("streamChat response", () => {
  it("streams text deltas and collects function calls in chat-completions shape", async () => {
    const api = fakeApi(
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
    );
    const deltas: string[] = [];
    const result = await api.model.streamChat({ system: "sys", messages, tools, onText: (d) => deltas.push(d) });

    expect(deltas).toEqual(["What happens ", "on the boundary?"]);
    expect(result).toEqual({
      text: "What happens on the boundary?",
      toolCalls: [
        { id: "call_9", type: "function", function: { name: "highlight", arguments: '{"target":"curl"}' } },
        { id: "call_10", type: "function", function: { name: "camera", arguments: "{}" } },
      ],
    });
  });

  it("surfaces a usage limit that arrives mid-stream as response.failed", async () => {
    const api = fakeApi(
      () =>
        new Response(
          sse([
            { type: "response.output_text.delta", delta: "Let's" },
            { type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "Usage limit reached" } } },
          ]),
        ),
    );
    const err = (await api.model.streamChat({ system: "sys", messages: [] }).catch((e: unknown) => e)) as ChatGptPlanError;
    expect(err.code).toBe("subscription_sharing_usage_limit_exceeded");
  });

  it("does not treat response.incomplete as success", async () => {
    const api = fakeApi(() => new Response(sse([{ type: "response.incomplete", response: { incomplete_details: { reason: "content_filter" } } }])));
    await expect(api.model.streamChat({ system: "sys", messages: [] })).rejects.toThrow("content_filter");
  });

  it("throws when the stream ends without response.completed", async () => {
    const api = fakeApi(() => new Response(sse([{ type: "response.output_text.delta", delta: "Hi" }])));
    await expect(api.model.streamChat({ system: "sys", messages: [] })).rejects.toThrow(/ended before/);
  });
});

describe("listModels", () => {
  it("returns the account's listed models in server order", async () => {
    const api = fakeApi(() =>
      Response.json({
        models: [
          { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list" },
          { slug: "internal", display_name: "Internal", visibility: "hide" },
          { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list" },
        ],
      }),
    );
    expect(await api.model.listModels()).toEqual([
      { slug: "gpt-6.2-sol", displayName: "GPT-6.2-Sol" },
      { slug: "gpt-6-luna", displayName: "GPT-6-Luna" },
    ]);
    expect(api.calls[0]).toMatchObject({ url: "https://api.openai.com/v1/models", headers: { Authorization: "Bearer tok_1" } });
  });
});

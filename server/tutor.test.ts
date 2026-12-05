import { describe, expect, test } from "vitest";
import { SentenceSplitter } from "../shared/sentences.ts";
import { cubicSwirl } from "../shared/lessons/cubic-swirl.ts";
import { createTutor, systemPrompt, toAction, type TutorEvent, type TutorRequest } from "./tutor.ts";

/** An OpenRouter stand-in: each call returns the next scripted stream of deltas, and records what it was sent. */
function fakeOpenRouter(rounds: object[][]) {
  const sent: { messages: { role: string; content: string | null }[] }[] = [];
  const fetchFn: typeof fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)) as (typeof sent)[number]);
    const deltas = rounds[sent.length - 1] ?? [{ content: "" }];
    const body = deltas.map((d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`).join("") + ": keep-alive\n\ndata: [DONE]\n\n";
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  return { fetchFn, sent };
}

const turn = (over: Partial<TutorRequest> = {}): TutorRequest => ({
  lessonId: "cubic-swirl",
  step: 1,
  solved: ["spin"],
  scene: "radius of C: 1.00",
  history: [{ role: "tutor", text: "Type the curl." }, { role: "learner", text: "why is there a minus sign?" }],
  ...over,
});

async function events(res: Response): Promise<TutorEvent[]> {
  return (await res.text()).trim().split("\n").map((l) => JSON.parse(l) as TutorEvent);
}
const replyText = (es: TutorEvent[]) => es.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("");

describe("tutor", () => {
  test("streams the reply and passes scene tool calls on as actions", async () => {
    const { fetchFn } = fakeOpenRouter([
      [
        { content: "Look at the rim. " },
        { content: "What happens to $x^3$ there?" },
        { tool_calls: [{ index: 0, id: "c1", function: { name: "highlight", arguments: '{"tar' } }] },
        { tool_calls: [{ index: 0, function: { arguments: 'get":"rim"}' } }] },
      ],
    ]);
    const res = await createTutor({ apiKey: "k", fetch: fetchFn })(turn());
    expect(res.headers.get("content-type")).toBe("application/x-ndjson");
    const es = await events(res);
    expect(replyText(es)).toBe("Look at the rim. What happens to $x^3$ there?");
    expect(es).toContainEqual({ type: "action", action: { type: "highlight", target: "rim" } });
    expect(es.at(-1)).toEqual({ type: "done" });
  });

  test("when the model only uses a tool, it is asked again so the learner gets words", async () => {
    const { fetchFn, sent } = fakeOpenRouter([
      [{ tool_calls: [{ index: 0, id: "c1", function: { name: "camera", arguments: '{"view":"top"}' } }] }],
      [{ content: "From above, which wheels turn fastest?" }],
    ]);
    const es = await events(await createTutor({ apiKey: "k", fetch: fetchFn })(turn()));
    expect(es).toContainEqual({ type: "action", action: { type: "camera", view: "top" } });
    expect(replyText(es)).toBe("From above, which wheels turn fastest?");
    expect(sent[1]!.messages.at(-1)).toMatchObject({ role: "tool" });
  });

  test("the learner's words reach the model as the last user message", async () => {
    const { fetchFn, sent } = fakeOpenRouter([[{ content: "Good question." }]]);
    await events(await createTutor({ apiKey: "k", fetch: fetchFn })(turn()));
    expect(sent[0]!.messages[0]!.role).toBe("system");
    expect(sent[0]!.messages.at(-1)).toEqual({ role: "user", content: "why is there a minus sign?" });
    expect(sent[0]!.messages.at(-2)).toEqual({ role: "assistant", content: "Type the curl." });
  });

  test("a failing provider ends the stream with an error, not a hang", async () => {
    const tutor = createTutor({ apiKey: "k", fetch: async () => new Response("rate limited", { status: 429 }) });
    const es = await events(await tutor(turn()));
    expect(es.map((e) => e.type)).toEqual(["error", "done"]);
  });

  test("rejects malformed turns and reports a missing key", async () => {
    const tutor = createTutor({ apiKey: "k", fetch: fakeOpenRouter([]).fetchFn });
    expect((await tutor(turn({ lessonId: "nope" }))).status).toBe(400);
    expect((await tutor(turn({ step: 9 }))).status).toBe(400);
    expect((await tutor(turn({ history: [{ role: "learner", text: "hi" }, { role: "tutor", text: "hello" }] }))).status).toBe(400);
    expect((await tutor(null)).status).toBe(400);
    expect((await createTutor({ apiKey: undefined })(turn())).status).toBe(503);
  });
});

describe("the tutor's instructions", () => {
  test("keep the current step's answer secret until it is solved", () => {
    const open = systemPrompt(cubicSwirl, turn());
    expect(open).toContain("secret, never reveal it: $3x^2 + 3y^2$");
    expect(open).toContain("The scene right now:\nradius of C: 1.00");
    const done = systemPrompt(cubicSwirl, turn({ solved: ["spin", "curl"] }));
    expect(done).not.toContain("never reveal");
    expect(done).toContain("you may discuss it freely");
  });

  test("say when the last message was a wrong answer", () => {
    expect(systemPrompt(cubicSwirl, turn({ wrongAnswer: true }))).toContain("marked it wrong");
    expect(systemPrompt(cubicSwirl, turn())).not.toContain("marked it wrong");
  });
});

describe("scene tools", () => {
  test("valid calls become scene actions", () => {
    expect(toAction(cubicSwirl, "set_radius", '{"value":1.5}')).toEqual({ type: "setRadius", value: 1.5 });
    expect(toAction(cubicSwirl, "show_layer", '{"layer":"solid","on":true}')).toEqual({ type: "showLayer", layer: "solid", on: true });
    expect(toAction(cubicSwirl, "annotate", '{"x":1,"y":0,"z":1,"text":"steepest here"}')).toEqual({ type: "annotate", at: [1, 0, 1], text: "steepest here" });
  });

  test("out-of-range or unknown calls are refused with a reason", () => {
    expect(toAction(cubicSwirl, "set_radius", '{"value":9}')).toMatch(/between 0.4 and 2/);
    expect(toAction(cubicSwirl, "highlight", '{"target":"sky"}')).toMatch(/one of/);
    expect(toAction(cubicSwirl, "annotate", '{"x":99,"y":0,"z":1,"text":"x"}')).toMatch(/within/);
    expect(toAction(cubicSwirl, "teleport", "{}")).toMatch(/no tool/);
    expect(toAction(cubicSwirl, "camera", "{not json")).toMatch(/JSON/);
  });
});

describe("sentences for the voice", () => {
  const split = (pieces: string[]) => {
    const out: string[] = [];
    const s = new SentenceSplitter((x) => out.push(x));
    for (const p of pieces) s.push(p);
    s.flush();
    return out;
  };

  test("splits on sentence ends as text streams in", () => {
    expect(split(["Look at the ri", "m. What do you", " see? Tell me."])).toEqual(["Look at the rim.", "What do you see?", "Tell me."]);
  });

  test("does not split inside maths or decimals", () => {
    expect(split(["The volume is $4.712$. ", "Close to 4.7 units. Yes."])).toEqual(["The volume is $4.712$.", "Close to 4.7 units.", "Yes."]);
    expect(split(["Is it $a. b$? Maybe."])).toEqual(["Is it $a. b$?", "Maybe."]);
  });
});

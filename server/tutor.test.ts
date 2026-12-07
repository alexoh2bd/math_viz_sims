import { describe, expect, test } from "vitest";
import { SentenceSplitter } from "../shared/sentences.ts";
import { cubicSwirl } from "../shared/lessons/cubic-swirl.ts";
import { createChatGptModel } from "./chatgpt-model.ts";
import { createOpenRouterModel } from "./openrouter.ts";
import { createTutor, systemPrompt, toAction, toolsFor, toTask, type TutorEvent, type TutorRequest } from "./tutor.ts";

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
  provider: "openrouter",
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
    const res = await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn })  } })(turn());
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
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn })  } })(turn()));
    expect(es).toContainEqual({ type: "action", action: { type: "camera", view: "top" } });
    expect(replyText(es)).toBe("From above, which wheels turn fastest?");
    expect(sent[1]!.messages.at(-1)).toMatchObject({ role: "tool" });
  });

  test("the learner's words reach the model as the last user message", async () => {
    const { fetchFn, sent } = fakeOpenRouter([[{ content: "Good question." }]]);
    await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn })  } })(turn()));
    expect(sent[0]!.messages[0]!.role).toBe("system");
    expect(sent[0]!.messages.at(-1)).toEqual({ role: "user", content: "why is there a minus sign?" });
    expect(sent[0]!.messages.at(-2)).toEqual({ role: "assistant", content: "Type the curl." });
  });

  test("a hands-on task reaches the learner, one at a time", async () => {
    const ask = (id: string, args: object) => ({ index: Number(id.slice(1)), id, function: { name: "ask_in_scene", arguments: JSON.stringify(args) } });
    const { fetchFn, sent } = fakeOpenRouter([
      [
        { content: "Try one right in the middle." },
        { tool_calls: [ask("c0", { prompt: "Drop a wheel at the centre", kind: "wheel", max: 0.2 })] },
        { tool_calls: [ask("c1", { prompt: "Now walk round", kind: "walk" })] },
      ],
    ]);
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn })  } })(turn()));
    expect(es.filter((e) => e.type === "task")).toEqual([{ type: "task", task: { prompt: "Drop a wheel at the centre", kind: "wheel", min: 0, max: 0.2 } }]);
    expect(sent).toHaveLength(1);
  });

  test("speaking up unprompted: the model is told why, even after its own last line", async () => {
    const { fetchFn, sent } = fakeOpenRouter([[{ content: "Which wheel looks fastest so far?" }]]);
    const quiet = turn({ history: [{ role: "tutor", text: "Drop a few wheels." }], nudge: "idle" });
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn })  } })(quiet));
    expect(replyText(es)).toBe("Which wheel looks fastest so far?");
    expect(sent[0]!.messages.at(-1)).toEqual({ role: "user", content: "(No message: the learner has been quiet for a while.)" });
  });

  test("a turn on the learner's ChatGPT plan streams words and sets tasks the same way", async () => {
    const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
    let sent: { instructions: string; input: { type: string; role?: string }[] } | undefined;
    const model = createChatGptModel({
      auth: { getAccessToken: async () => "token" },
      fetch: async (_url, init) => {
        sent = JSON.parse(String(init?.body)) as typeof sent;
        return new Response(
          sse([
            { type: "response.output_text.delta", delta: "Try the very middle." },
            { type: "response.output_item.done", item: { type: "function_call", call_id: "c1", name: "ask_in_scene", arguments: '{"prompt":"Drop a wheel at the centre","kind":"wheel","max":0.15}' } },
            { type: "response.completed" },
          ]),
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    const es = await events(await createTutor({ models: { chatgpt: model } })(turn({ provider: "chatgpt" })));
    expect(replyText(es)).toBe("Try the very middle.");
    expect(es).toContainEqual({ type: "task", task: { prompt: "Drop a wheel at the centre", kind: "wheel", min: 0, max: 0.15 } });
    expect(sent!.instructions).toContain("You are the tutor");
    expect(sent!.input.at(-1)).toMatchObject({ type: "message", role: "user" });
  });

  test("a failing provider ends the stream with an error, not a hang", async () => {
    const tutor = createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: async () => new Response("rate limited", { status: 429 }) })  } });
    const es = await events(await tutor(turn()));
    expect(es.map((e) => e.type)).toEqual(["error", "done"]);
  });

  test("rejects malformed turns and reports a missing key", async () => {
    const tutor = createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fakeOpenRouter([]).fetchFn })  } });
    expect((await tutor(turn({ lessonId: "nope" }))).status).toBe(400);
    expect((await tutor(turn({ step: 9 }))).status).toBe(400);
    expect((await tutor(turn({ history: [{ role: "learner", text: "hi" }, { role: "tutor", text: "hello" }] }))).status).toBe(400);
    expect((await tutor(null)).status).toBe(400);
    expect((await tutor(turn({ nudge: "bored" as never }))).status).toBe(400);
    expect((await tutor(turn({ provider: "gemini" as never }))).status).toBe(400);
    expect((await tutor(turn({ provider: "chatgpt" }))).status).toBe(503);
    expect((await createTutor({ models: {} })(turn())).status).toBe(503);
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

describe("stuck learners", () => {
  test("after three wrong answers the tutor is told to change tack", () => {
    expect(systemPrompt(cubicSwirl, turn({ tries: 2 }))).not.toContain("stuck");
    expect(systemPrompt(cubicSwirl, turn({ tries: 3 }))).toContain("3 wrong answers on this step, so they are stuck");
  });
});

describe("scene tasks from the tutor", () => {
  test("fill in open bounds from the lesson", () => {
    expect(toTask(cubicSwirl, '{"prompt":"Make the circle as big as it goes","kind":"radius","min":1.9}')).toEqual({
      prompt: "Make the circle as big as it goes", kind: "radius", min: 1.9, max: 2,
    });
    expect(toTask(cubicSwirl, '{"prompt":"Walk round C","kind":"walk","min":5}')).toEqual({ prompt: "Walk round C", kind: "walk", min: 0, max: 0 });
  });

  test("refuse tasks the scene can't do", () => {
    expect(toTask(cubicSwirl, '{"prompt":"Grow it","kind":"radius","min":3}')).toMatch(/bounds/);
    expect(toTask(cubicSwirl, '{"prompt":"x","kind":"rings","min":10,"max":4}')).toMatch(/bounds/);
    expect(toTask(cubicSwirl, '{"prompt":"Fly","kind":"teleport"}')).toMatch(/kind must be/);
    expect(toTask(cubicSwirl, '{"kind":"walk"}')).toMatch(/prompt/);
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

describe("tools for other kinds of scene", () => {
  test("the island's tutor can move the hiker, turn it and set tasks there", async () => {
    const { islandHike } = await import("../shared/lessons/island-hike.ts");
    expect(toAction(islandHike, "move_hiker", '{"x":0.5,"y":-1}')).toEqual({ type: "setPoint", x: 0.5, y: -1 });
    expect(toAction(islandHike, "move_hiker", '{"x":9,"y":0}')).toMatch(/within/);
    expect(toAction(islandHike, "set_heading", '{"degrees":-90}')).toEqual({ type: "setHeading", degrees: 270 });
    expect(toAction(islandHike, "highlight", '{"target":"gradient"}')).toEqual({ type: "highlight", target: "gradient" });
    expect(toAction(islandHike, "set_radius", '{"value":1}')).toMatch(/no tool/);
    expect(toTask(islandHike, '{"prompt":"Walk to the summit","kind":"move","x":0,"y":0,"max":0.2}')).toEqual({ prompt: "Walk to the summit", kind: "move", min: 0, max: 0.2, x: 0, y: 0 });
    expect(toTask(islandHike, '{"prompt":"Face west","kind":"heading","min":170,"max":190}')).toEqual({ prompt: "Face west", kind: "heading", min: 170, max: 190 });
    expect(toTask(islandHike, '{"prompt":"x","kind":"wheel"}')).toMatch(/kind must be one of move, heading, rain/);
    expect(toolsFor(islandHike).map((t) => t.function.name)).toEqual(["highlight", "annotate", "camera", "show_layer", "move_hiker", "set_heading", "drop_rain", "ask_in_scene"]);
  });

  test("the bowl's tutor can move the skewer, sweep and change the water level", async () => {
    const { waterBowl } = await import("../shared/lessons/bowl.ts");
    expect(toAction(waterBowl, "set_skewer", '{"v":1.5}')).toEqual({ type: "setSkewer", u: undefined, v: 1.5 });
    expect(toAction(waterBowl, "set_sweep", '{"value":2}')).toMatch(/between 0 and 1/);
    expect(toAction(waterBowl, "set_param", '{"value":2}')).toEqual({ type: "setParam", value: 2 });
    expect(toTask(waterBowl, '{"prompt":"Push the straw out to the edge","kind":"skewer","min":1.9}')).toEqual({ prompt: "Push the straw out to the edge", kind: "skewer", min: 1.9, max: 2.6 });
    expect(systemPrompt(waterBowl, turn({ lessonId: "water-bowl", solved: [], step: 0 }))).toContain("cylindrical coordinates, integrated in the order dz dr dθ");
  });
});

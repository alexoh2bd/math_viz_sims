import { describe, expect, test } from "vitest";
import { cubicSwirl } from "../shared/lessons/cubic-swirl.ts";
import { createChatGptModel } from "./chatgpt-model.ts";
import { createOpenRouterModel } from "./openrouter.ts";
import { parseCue } from "../shared/cues.ts";
import { createTutor, systemPrompt, toolsFor, toTask, type TutorEvent, type TutorRequest } from "./tutor.ts";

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
  test("streams what the tutor says and what it writes apart, each cue in its place in what is said", async () => {
    const { fetchFn, sent } = fakeOpenRouter([
      [
        { content: "SAY: Look at the rim [[high" },
        { content: "light rim]]. And out here [[point 1 0]].\nWRI" },
        { content: "TE: What does the field do at the rim, compared with the centre?" },
      ],
    ]);
    const res = await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn());
    expect(res.headers.get("content-type")).toBe("application/x-ndjson");
    const es = await events(res);
    expect(replyText(es)).toBe("What does the field do at the rim, compared with the centre?");
    // Each action arrives right after the spoken words it goes with.
    const said = es.flatMap((e) => (e.type === "say" ? [e.text] : e.type === "action" ? [`<${e.cue}>`] : []));
    expect(said.join("")).toBe("Look at the rim<highlight rim>. And out here<point 1 0>.");
    expect(es).toContainEqual({ type: "action", action: { type: "highlight", target: "rim" }, cue: "highlight rim", channel: "say" });
    expect(es).toContainEqual({ type: "action", action: { type: "mark", mark: { kind: "point", at: [1, 0] } }, cue: "point 1 0", channel: "say" });
    expect(es.at(-1)).toEqual({ type: "done" });
    expect(sent).toHaveLength(1);
  });

  test("a reply without SAY and WRITE is all written", async () => {
    const { fetchFn } = fakeOpenRouter([[{ content: "Look at the rim [[highlight rim]]." }]]);
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn()));
    expect(replyText(es)).toBe("Look at the rim.");
    expect(es.some((e) => e.type === "say")).toBe(false);
    expect(es).toContainEqual({ type: "action", action: { type: "highlight", target: "rim" }, cue: "highlight rim", channel: "write" });
  });

  test("notes go to the board one line each, at most two a turn, without cues", async () => {
    const { fetchFn } = fakeOpenRouter([
      [
        { content: "SAY: Nice.\nWRITE: Right, that's the first piece.\nNOTE: $\\partial Q/\\partial" },
        { content: " x = 3x^2$ [[point 1 0]]\nNOTE: $P = -y^3$\nNOTE: one too many" },
      ],
    ]);
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn()));
    expect(es.filter((e) => e.type === "note")).toEqual([
      { type: "note", text: "$\\partial Q/\\partial x = 3x^2$" },
      { type: "note", text: "$P = -y^3$" },
    ]);
    expect(replyText(es)).toBe("Right, that's the first piece.");
    expect(es.some((e) => e.type === "action")).toBe(false);
  });

  test("a cue that doesn't read is left out, and the words around it still stand", async () => {
    const { fetchFn } = fakeOpenRouter([[{ content: "Here [[teleport 1 2]] it is, out at [[point 99 0]] the edge." }]]);
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn()));
    expect(replyText(es)).toBe("Here it is, out at the edge.");
    expect(es.some((e) => e.type === "action")).toBe(false);
  });

  test("when the model only sets a task, it is asked again so the learner gets words", async () => {
    const task = { prompt: "Drop a wheel at the centre", kind: "wheel", max: 0.2 };
    const { fetchFn, sent } = fakeOpenRouter([
      [{ tool_calls: [{ index: 0, id: "c1", function: { name: "ask_in_scene", arguments: JSON.stringify(task) } }] }],
      [{ content: "Watch how fast it turns." }],
    ]);
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn()));
    expect(es).toContainEqual({ type: "task", task: { ...task, min: 0 } });
    expect(replyText(es)).toBe("Watch how fast it turns.");
    expect(sent[1]!.messages.at(-1)).toMatchObject({ role: "tool" });
  });

  test("the tutor changes the scene itself with edit_scene, on top of what it has already drawn", async () => {
    const edit = (id: string, ops: object[]) => ({ index: Number(id.slice(1)), id, function: { name: "edit_scene", arguments: JSON.stringify({ ops }) } });
    const { fetchFn, sent } = fakeOpenRouter([
      [
        { content: "Look at the arrow there." },
        { tool_calls: [edit("c0", [{ op: "add", id: "T2", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0] }, { op: "update", id: "T1", at: [0, 0, 2] }, { op: "add", id: "Bad", kind: "point", at: ["q", 0, 0] }])] },
      ],
    ]);
    const before = [{ id: "T1", kind: "point", at: [0, 0, 1] }];
    const es = await events(await createTutor({ models: { openrouter: createOpenRouterModel({ apiKey: "k", fetch: fetchFn }) } })(turn({ objects: before } as never)));
    expect(es.filter((e) => e.type === "edit")).toEqual([
      { type: "edit", ops: [{ op: "add", id: "T2", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0] }, { op: "update", id: "T1", kind: "point", at: [0, 0, 2] }] },
    ]);
    expect((sent[0] as unknown as { tools: { function: { name: string } }[] }).tools.map((t) => t.function.name)).toEqual(["ask_in_scene", "edit_scene"]);
    // A reply already written stands: the result isn't worth another round.
    expect(sent).toHaveLength(1);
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
    expect((await tutor(turn({ notTheAnswer: { note: "hm" } as never }))).status).toBe(400);
    expect((await tutor(turn({ board: [{ by: "teacher", text: "x" }] as never }))).status).toBe(400);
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

  test("say when the last message was a wrong answer to the step", () => {
    const wrong = systemPrompt(cubicSwirl, turn({ notTheAnswer: { counted: true, note: "Check the sign." } }));
    expect(wrong).toContain("the lesson marked it wrong. The lesson's note for this mistake: Check the sign.");
    expect(systemPrompt(cubicSwirl, turn())).not.toContain("marked it wrong");
  });

  test("leave maths typed after the tutor's own question for the tutor to judge", () => {
    const p = systemPrompt(cubicSwirl, turn({ notTheAnswer: { counted: false, note: "That's dQ/dx." } }));
    expect(p).toContain("most likely answers your own question");
    expect(p).toContain("known mistake: That's dQ/dx.");
    expect(p).not.toContain("marked it wrong");
  });

  test("show the board: what solved steps established and the working on this step", () => {
    const p = systemPrompt(cubicSwirl, turn({ board: [{ by: "learner", text: "dQ/dx = 3x^2" }, { by: "tutor", text: "$P = -y^3$" }] }));
    expect(p).toContain(`What we know:\n- ${cubicSwirl.steps[0]!.result}`);
    expect(p).toContain("Working on this step:\n- (learner) dQ/dx = 3x^2\n- (your note) $P = -y^3$");
    expect(systemPrompt(cubicSwirl, turn({ step: 0, solved: [] }))).toContain("What we know:\n- nothing yet\nWorking on this step:\n- nothing written yet");
  });

  test("point the learner to where this step's answer goes", () => {
    expect(systemPrompt(cubicSwirl, turn({ step: 0, solved: [] }))).toContain("tell them to do it in the scene");
    expect(systemPrompt(cubicSwirl, turn())).toContain("tell them to type it in");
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

describe("other kinds of scene", () => {
  test("the island's tutor moves the hiker and turns it through cues, and sets tasks there", async () => {
    const { islandHike } = await import("../shared/lessons/island-hike.ts");
    expect(parseCue(islandHike, "move_hiker 0.5 -1")).toEqual({ type: "setPoint", x: 0.5, y: -1 });
    expect(parseCue(islandHike, "move_hiker 9 0")).toMatch(/within/);
    expect(parseCue(islandHike, "set_heading -90")).toEqual({ type: "setHeading", degrees: 270 });
    expect(parseCue(islandHike, "highlight gradient")).toEqual({ type: "highlight", target: "gradient" });
    expect(typeof parseCue(islandHike, "radius 1")).toBe("string");
    expect(toTask(islandHike, '{"prompt":"Walk to the summit","kind":"move","x":0,"y":0,"max":0.2}')).toEqual({ prompt: "Walk to the summit", kind: "move", min: 0, max: 0.2, x: 0, y: 0 });
    expect(toTask(islandHike, '{"prompt":"Face west","kind":"heading","min":170,"max":190}')).toEqual({ prompt: "Face west", kind: "heading", min: 170, max: 190 });
    expect(toTask(islandHike, '{"prompt":"x","kind":"wheel"}')).toMatch(/kind must be one of move, heading, rain/);
    expect(toolsFor(islandHike).map((t) => t.function.name)).toEqual(["ask_in_scene", "edit_scene"]);
    const prompt = systemPrompt(islandHike, turn({ lessonId: "island-hike", solved: [], step: 0 }));
    expect(prompt).toContain("[[move_hiker x y]]");
    expect(prompt).not.toContain("name tags");
  });

  test("the bowl's tutor moves the skewer and sweeps through cues", async () => {
    const { waterBowl } = await import("../shared/lessons/bowl.ts");
    expect(parseCue(waterBowl, "set_skewer 1.5")).toMatchObject({ type: "setSkewer" });
    expect(parseCue(waterBowl, "set_sweep 2")).toMatch(/between 0 and 1/);
    expect(parseCue(waterBowl, "set_param 2")).toEqual({ type: "setParam", value: 2 });
    expect(toTask(waterBowl, '{"prompt":"Push the straw out to the edge","kind":"skewer","min":1.9}')).toEqual({ prompt: "Push the straw out to the edge", kind: "skewer", min: 1.9, max: 2.6 });
    expect(systemPrompt(waterBowl, turn({ lessonId: "water-bowl", solved: [], step: 0 }))).toContain("cylindrical coordinates, integrated in the order dz dr dθ");
  });
});

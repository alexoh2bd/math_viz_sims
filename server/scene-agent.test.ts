import { describe, expect, test } from "vitest";
import { stokesHoop } from "../shared/lessons/stokes-hoop.ts";
import { type AgentEvent, createSceneAgentTutor, opsOf, runAgentTurn } from "./scene-agent.ts";
import type { ChatMessage, ToolCall, TutorModel, TutorRequest } from "./tutor.ts";

/** A model that plays back scripted rounds: text in pieces, then tool calls. It records what each round was sent. */
function fakeModel(rounds: { text?: string[]; calls?: [string, unknown][] }[]) {
  const seen: ChatMessage[][] = [];
  const tools: string[][] = [];
  const model: TutorModel = {
    async streamChat({ messages, tools: t, onText }) {
      seen.push(structuredClone(messages));
      tools.push(t.map((x) => x.function.name));
      const r = rounds[seen.length - 1] ?? {};
      for (const piece of r.text ?? []) onText(piece);
      const toolCalls: ToolCall[] = (r.calls ?? []).map(([name, args], i) => ({ id: `c${seen.length}_${i}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }));
      return { text: (r.text ?? []).join(""), toolCalls };
    },
  };
  return { model, seen, tools };
}

const req = (over: Partial<TutorRequest> = {}): TutorRequest => ({
  lessonId: "stokes-hoop",
  step: 0,
  solved: [],
  scene: "bead at t = 0.00",
  provider: "openrouter",
  history: [{ role: "learner", text: "what does r'(t) look like on the hoop?" }],
  ...over,
});

async function run(rounds: Parameters<typeof fakeModel>[0], over: Partial<TutorRequest> = {}, objects: unknown = []) {
  const f = fakeModel(rounds);
  const events: AgentEvent[] = [];
  const stats = await runAgentTurn(stokesHoop, req(over), objects, f.model, (e) => events.push(e));
  return { ...f, events, stats };
}

describe("tutor with edit_scene", () => {
  test("speaks, then draws in the same reply: one round, the object revealed where it was cued", async () => {
    const { events, stats, tools } = await run([
      {
        text: ["SAY: It points along the hoop, [[show ", "T1]] like this.\nWRITE: At $t=0$ the hoop heads straight in the $y$ direction. What is $\\mathbf r'(t)$ in general?"],
        calls: [["edit_scene", { ops: [{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0], label: "$\\mathbf r'(0)$" }] }]],
      },
    ]);
    expect(tools[0]).toEqual(["ask_in_scene", "edit_scene"]);
    expect(stats.rounds).toBe(1);
    const order = events.map((e) => (e.type === "say" ? `say:${e.text}` : e.type === "reveal" ? `reveal:${e.id}` : e.type));
    expect(order).toEqual(["say:It points along the hoop,", "reveal:T1", "say: like this.", "text", "edit"]);
    expect(events.find((e) => e.type === "edit")).toEqual({ type: "edit", ops: [{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0], label: "$\\mathbf r'(0)$" }] });
  });

  test("a refused op goes back to the model, which repairs it quietly: its words aren't said twice", async () => {
    const { events, stats, seen } = await run([
      { text: ["SAY: Here [[show P1]].\nWRITE: Look at that point."], calls: [["edit_scene", { ops: [{ op: "add", id: "P1", kind: "point", at: [4, 0, 0] }] }]] },
      { text: ["SAY: Sorry, again."], calls: [["edit_scene", { ops: [{ op: "add", id: "P1", kind: "point", at: [1, 0, 0] }] }]] },
    ]);
    expect(stats.rounds).toBe(2);
    const toolReply = seen[1]!.at(-1)!;
    expect(toolReply.role).toBe("tool");
    expect((toolReply as { content: string }).content).toMatch(/Refused: op 1 \(add P1\): it leaves the scene: x must stay within -1.5 to 1.5/);
    expect(events.filter((e) => e.type === "say").map((e) => (e as { text: string }).text).join("")).toBe("Here.");
    expect(events.filter((e) => e.type === "edit")).toEqual([{ type: "edit", ops: [{ op: "add", id: "P1", kind: "point", at: [1, 0, 0] }] }]);
    expect(stats.opsRefused).toBe(1);
  });

  test("a cue to an object never added asks for it", async () => {
    const { stats, seen } = await run([
      { text: ["SAY: Watch this [[show N1]].\nWRITE: The normal."] },
      { calls: [["edit_scene", { ops: [{ op: "add", id: "N1", kind: "vector", from: [0, 0, 0], vec: [0, 0, 1] }] }]] },
    ]);
    expect(stats.rounds).toBe(2);
    expect((seen[1]!.at(-1) as { content: string }).content).toMatch(/You cued \[\[show N1\]\] but never added N1/);
    expect(stats.danglingCues).toEqual([]);
  });

  test("draw first, then speak: two rounds", async () => {
    const f = fakeModel([
      { calls: [["edit_scene", { ops: [{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0] }] }]] },
      { text: ["SAY: Like this [[show T1]].\nWRITE: The tangent."] },
    ]);
    const events: AgentEvent[] = [];
    const stats = await runAgentTurn(stokesHoop, req(), [], f.model, (e) => events.push(e), "first");
    expect(stats.rounds).toBe(2);
    expect(events.map((e) => e.type)).toEqual(["edit", "say", "reveal", "say", "text"]);
    expect(stats.danglingCues).toEqual([]);
  });

  test("old cues still work beside the new ones, and [[show layer]] is still a layer", async () => {
    const { events } = await run([{ text: ["SAY: The hoop [[highlight curve]] and the wind [[show field]].\nWRITE: Look."] }]);
    expect(events.filter((e) => e.type === "action").map((e) => (e as { cue: string }).cue)).toEqual(["highlight curve", "show field"]);
    expect(events.some((e) => e.type === "reveal")).toBe(false);
  });

  test("updates are checked against the objects the client already has", async () => {
    const { stats } = await run(
      [{ text: ["SAY: Move it.\nWRITE: There."], calls: [["edit_scene", { ops: [{ op: "update", id: "T1", from: [0, 1, 0] }, { op: "update", id: "T9", at: [0, 0, 0] }] }]] }],
      {},
      [{ id: "T1", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0] }],
    );
    expect(stats.opsApplied).toBe(1);
    expect(stats.errors).toEqual(["op 2 (update T9): there is no object T9"]);
  });

  test("bad JSON in the call is refused in words the model can fix", async () => {
    const { seen } = await run([{ text: ["SAY: Hm.\nWRITE: Look."], calls: [["edit_scene", "{ops: [}"]] }, {}]);
    expect((seen[1]!.at(-1) as { content: string }).content).toMatch(/not valid JSON/);
  });

  test("the route streams the events as lines of JSON", async () => {
    const f = fakeModel([{ text: ["SAY: Here [[show T1]].\nWRITE: Look."], calls: [["edit_scene", { ops: [{ op: "add", id: "T1", kind: "point", at: [1, 0, 0] }] }]] }]);
    const res = await createSceneAgentTutor({ models: { openrouter: f.model } })({ ...req(), objects: [] });
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l) as AgentEvent);
    expect(lines.map((e) => e.type)).toEqual(["say", "reveal", "say", "text", "edit", "done"]);
  });

  test("ops are read leniently: a JSON string, one op alone, or an op without the list", () => {
    const op = { op: "remove", id: "all" };
    expect(opsOf({ ops: [op] })).toEqual([op]);
    expect(opsOf({ ops: JSON.stringify([op]) })).toEqual([op]);
    expect(opsOf({ ops: op })).toEqual([op]);
    expect(opsOf(op)).toEqual([op]);
    expect(opsOf({})).toBeUndefined();
  });

  test("a repair round's cues are dropped with its words, so it can't leave a new dangling cue", async () => {
    const { stats, events } = await run([
      { text: ["SAY: Here [[show P1]].\nWRITE: Look."], calls: [["edit_scene", { ops: [{ op: "add", id: "P1", kind: "point", at: [4, 0, 0] }] }]] },
      { text: ["SAY: Fixed [[show P2]] [[highlight curve]]."], calls: [["edit_scene", { ops: [{ op: "add", id: "P1", kind: "point", at: [1, 0, 0] }] }]] },
    ]);
    expect(stats.rounds).toBe(2);
    expect(events.filter((e) => e.type === "reveal" || e.type === "action").length).toBe(1);
  });
});

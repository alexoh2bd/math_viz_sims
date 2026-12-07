import { describe, expect, it } from "vitest";
import type { Lesson } from "./lesson.ts";
import { cubicSwirl as realLesson } from "./lessons/cubic-swirl.ts";
import { buildReplay, buildReport, GENERIC_WRONG, IDLE_CAP_MS, type LoggedEvent } from "./report.ts";

/** The lesson with its first step asked as a multiple choice, so picked answers can be tested. */
const cubicSwirl: Lesson = {
  ...realLesson,
  steps: [
    {
      ...realLesson.steps[0]!,
      predict: undefined,
      answer: {
        kind: "choice",
        correct: "edge",
        options: [
          { id: "centre", label: "Near the centre", feedback: "It barely turns at the centre.", mistake: "Thinks it spins fastest at the centre" },
          { id: "edge", label: "Near the edge" },
          { id: "same", label: "The same everywhere", feedback: "Compare the middle with the edge.", mistake: "Thinks the spin is the same everywhere" },
          { id: "none", label: "They don't spin", feedback: "Watch a wheel near the circle.", mistake: "Thinks the wheels don't spin" },
        ],
      },
    },
    ...realLesson.steps.slice(1),
  ],
};

const ana = { id: "ana", name: "Ana", email: "ana@example.com" };
const ben = { id: "ben", name: "Ben", email: "ben@example.com" };
const cy = { id: "cy", name: "Cy", email: "cy@example.com" };

/** Builds a log: each call appends one event `seconds` after the start. */
function logOf() {
  const events: LoggedEvent[] = [];
  const t0 = Date.parse("2026-12-01T10:00:00Z");
  return {
    events,
    add(userId: string, sessionId: string, seconds: number, kind: string, payload: Record<string, unknown> = {}) {
      events.push({ seq: events.length + 1, sessionId, userId, at: new Date(t0 + seconds * 1000).toISOString(), kind, payload });
    },
  };
}

const feedbackFor = (stepId: string, optionId: string) => {
  const a = cubicSwirl.steps.find((s) => s.id === stepId)!.answer;
  return a.kind === "choice" ? a.options.find((o) => o.id === optionId)!.feedback! : "";
};

describe("buildReport", () => {
  const log = logOf();
  // Ana: two wrong picks and a hint on step 1, then solves it; one sign slip on step 2, then solves it.
  log.add("ana", "a1", 0, "step_enter", { step: "spin" });
  log.add("ana", "a1", 20, "answer", { step: "spin", input: "centre", ok: false, feedback: feedbackFor("spin", "centre") });
  log.add("ana", "a1", 30, "hint", { step: "spin", n: 1 });
  log.add("ana", "a1", 50, "answer", { step: "spin", input: "same", ok: false, feedback: feedbackFor("spin", "same") });
  log.add("ana", "a1", 60, "answer", { step: "spin", input: "edge", ok: true, feedback: null });
  log.add("ana", "a1", 60, "step_solved", { step: "spin", hints: 1 });
  log.add("ana", "a1", 70, "step_enter", { step: "curl" });
  log.add("ana", "a1", 100, "answer", { step: "curl", input: "3x^2 - 3y^2", ok: false, feedback: "Check the sign" });
  log.add("ana", "a1", 130, "answer", { step: "curl", input: "3x^2+3y^2", ok: true, feedback: null });
  log.add("ana", "a1", 130, "step_solved", { step: "curl", hints: 0 });
  // Ana starts over later: replaying a solved step doesn't change her numbers.
  log.add("ana", "a2", 5000, "step_enter", { step: "spin" });
  log.add("ana", "a2", 5010, "answer", { step: "spin", input: "none", ok: false, feedback: feedbackFor("spin", "none") });
  // Ben: picks the centre on step 1, types an unmatched answer elsewhere, and walks away for an hour.
  log.add("ben", "b1", 0, "step_enter", { step: "spin" });
  log.add("ben", "b1", 40, "answer", { step: "spin", input: "centre", ok: false, feedback: feedbackFor("spin", "centre") });
  log.add("ben", "b1", 3640, "scene", { kind: "probe" });
  // Cy never opened the lesson.

  const report = buildReport(cubicSwirl, [ana, ben, cy], log.events);
  const row = (id: string) => report.students.find((s) => s.id === id)!;
  const step = (id: string) => report.steps.find((s) => s.id === id)!;

  it("gives each student a status per step", () => {
    expect(row("ana").steps.map((s) => s.status)).toEqual(["solved", "solved", "not_started", "not_started", "not_started"]);
    expect(row("ben").steps.map((s) => s.status)).toEqual(["in_progress", "not_started", "not_started", "not_started", "not_started"]);
    expect(row("cy").steps.every((s) => s.status === "not_started")).toBe(true);
    expect(row("cy").lastActive).toBeNull();
  });

  it("counts attempts, wrong answers and hints up to the first solve", () => {
    expect(row("ana").steps[0]).toMatchObject({ attempts: 3, wrong: 2, hints: 1, seconds: 60 });
    expect(row("ana").steps[1]).toMatchObject({ attempts: 2, wrong: 1, hints: 0, seconds: 60 });
  });

  it("caps idle time between events", () => {
    expect(row("ben").steps[0]!.seconds).toBe(40 + IDLE_CAP_MS / 1000);
  });

  it("summarises each step across the class", () => {
    expect(step("spin")).toMatchObject({ reached: 2, solved: 1, medianSeconds: 60, hints: 1, studentsUsingHints: 1, neededHelp: 1, wrong: 3 });
    expect(step("walk")).toMatchObject({ reached: 0, solved: 0, medianSeconds: null, neededHelp: 0, mistakes: [], questions: [] });
  });

  it("names each wrong choice's mistake and who made it, most students first", () => {
    const groups = step("spin").mistakes;
    expect(groups[0]).toEqual({
      mistake: "Thinks it spins fastest at the centre",
      feedback: feedbackFor("spin", "centre"),
      answers: 2,
      students: [{ id: "ana", name: "Ana" }, { id: "ben", name: "Ben" }],
      inputs: [{ text: "Near the centre", count: 2 }],
    });
    expect(groups.map((g) => g.mistake)).toEqual(["Thinks it spins fastest at the centre", "Thinks the spin is the same everywhere"]);
  });

  it("recognises a typed misconception by the feedback it got, and groups the rest as unnamed", () => {
    const sign = cubicSwirl.steps[1]!.answer;
    if (sign.kind !== "expression") throw new Error("curl is an expression step");
    const slip = sign.misconceptions![0]!;
    const l = logOf();
    l.add("ana", "s", 0, "answer", { step: "curl", input: "3x^2 - 3y^2", ok: false, feedback: slip.feedback, reply: "feedback" });
    l.add("ben", "t", 0, "answer", { step: "curl", input: "3x^2-3y^2", ok: false, feedback: slip.feedback, reply: "tutor" });
    l.add("ana", "s", 5, "answer", { step: "curl", input: "x + y", ok: false, feedback: null });
    l.add("ben", "t", 5, "answer", { step: "curl", input: "x+y", ok: false, feedback: null });
    const groups = buildReport(cubicSwirl, [ana, ben], l.events).steps[1]!.mistakes;
    expect(groups.map((g) => [g.mistake, g.feedback, g.answers, g.inputs])).toEqual([
      [slip.mistake, slip.feedback, 2, [{ text: "$\\displaystyle 3{ x}^{2}-3{ y}^{2}$", count: 2 }]],
      [null, null, 2, [{ text: "$\\displaystyle  x+ y$", count: 2 }]],
    ]);
  });

  it("shows typed maths as TeX, so the same answer from the maths field and from plain typing reads the same", () => {
    const l = logOf();
    l.add("ana", "s", 0, "answer", { step: "curl", input: "$x+y$", ok: false, feedback: null });
    l.add("ben", "t", 0, "answer", { step: "curl", input: "(y^2-x^2)/(x^2+y^2)^2", ok: false, feedback: null });
    const [group] = buildReport(cubicSwirl, [ana, ben], l.events).steps[1]!.mistakes;
    expect(group!.inputs).toEqual([
      { text: "$\\displaystyle x+y$", count: 1 },
      { text: "$\\displaystyle \\frac{{ y}^{2}-{ x}^{2}}{{\\left({ x}^{2}+{ y}^{2}\\right)}^{2}}$", count: 1 },
    ]);
  });

  it("collects what students asked the tutor on each step, until they solved it", () => {
    const l = logOf();
    l.add("ben", "b", 0, "step_enter", { step: "curl" });
    l.add("ben", "b", 10, "ask", { step: "curl", text: "why is it minus?" });
    l.add("ana", "a", 20, "ask", { step: "curl", text: " what's a curl " });
    l.add("ana", "a", 30, "step_solved", { step: "curl" });
    l.add("ana", "a", 40, "ask", { step: "curl", text: "cool" });
    const q = buildReport(cubicSwirl, [ana, ben], l.events).steps[1]!.questions;
    expect(q.map(({ name, text }) => [name, text])).toEqual([["Ben", "why is it minus?"], ["Ana", "what's a curl"]]);
  });

  it("ignores events of students outside the roster and steps the lesson doesn't have", () => {
    const l = logOf();
    l.add("stranger", "s", 0, "step_enter", { step: "spin" });
    l.add("ana", "a", 0, "step_enter", { step: "gone" });
    const r = buildReport(cubicSwirl, [ana], l.events);
    expect(r.students.map((s) => s.id)).toEqual(["ana"]);
    expect(r.steps.every((s) => s.reached === 0)).toBe(true);
  });
});

describe("explanations", () => {
  it("counts students who opened a step's explanation, and shows it in the replay", () => {
    const log = logOf();
    const step = cubicSwirl.steps.find((s) => s.explain)!;
    log.add("ana", "a1", 0, "step_enter", { step: step.id });
    log.add("ana", "a1", 5, "explain", { step: step.id });
    log.add("ana", "a1", 8, "explain", { step: step.id });
    log.add("ben", "b1", 0, "step_enter", { step: step.id });
    const report = buildReport(cubicSwirl, [ana, ben], log.events);
    expect(report.steps.find((s) => s.id === step.id)!.studentsExplained).toBe(1);
    expect(report.students.map((r) => r.steps.find((_, i) => cubicSwirl.steps[i]!.id === step.id)!.explained)).toEqual([true, false]);
    const items = buildReplay(cubicSwirl, log.events.filter((e) => e.userId === "ana"))[0]!.items;
    expect(items.find((i) => i.kind === "tutor" && i.tone === "explain")).toBeTruthy();
  });
});

describe("buildReplay", () => {
  it("rebuilds the conversation in order, session by session", () => {
    const log = logOf();
    log.add("ana", "a1", 0, "step_enter", { step: "spin" });
    log.add("ana", "a1", 10, "answer", { step: "spin", input: "centre", ok: false, feedback: feedbackFor("spin", "centre") });
    log.add("ana", "a1", 15, "hint", { step: "spin", n: 1 });
    log.add("ana", "a1", 20, "scene", { kind: "probe" });
    log.add("ana", "a1", 30, "answer", { step: "spin", input: "edge", ok: true, feedback: null });
    log.add("ana", "a1", 30, "step_solved", { step: "spin" });
    log.add("ana", "a1", 40, "step_enter", { step: "curl" });
    log.add("ana", "a1", 50, "answer", { step: "curl", input: "x+y", ok: false, feedback: null });
    log.add("ana", "a2", 900, "step_enter", { step: "spin" });

    const [first, second] = buildReplay(cubicSwirl, log.events);
    const spin = cubicSwirl.steps[0]!;
    const curl = cubicSwirl.steps[1]!;
    expect(first!.items.map(({ at: _, ...item }) => item)).toEqual([
      { kind: "tutor", text: [cubicSwirl.problem] },
      { kind: "step", index: 0, title: spin.title },
      { kind: "tutor", text: [spin.prompt] },
      { kind: "learner", text: "Near the centre" },
      { kind: "tutor", tone: "wrong", text: [feedbackFor("spin", "centre")] },
      { kind: "tutor", tone: "hint", text: [spin.hints[0]] },
      { kind: "learner", text: "Near the edge" },
      { kind: "tutor", tone: "right", text: [spin.insight] },
      { kind: "step", index: 1, title: curl.title },
      { kind: "tutor", text: [curl.predict!.prompt] },
      { kind: "learner", text: "$\\displaystyle  x+ y$" },
      { kind: "tutor", tone: "wrong", text: [GENERIC_WRONG] },
    ]);
    expect(second!.id).toBe("a2");
    expect(second!.startedAt).toBe(log.events.at(-1)!.at);
  });

  it("shows what went on the board: the learner's lines and the tutor's notes", () => {
    const log = logOf();
    log.add("ana", "a1", 0, "step_enter", { step: "curl" });
    log.add("ana", "a1", 5, "board_line", { step: "curl", text: "dQ/dx = 3x^2" });
    log.add("ana", "a1", 8, "ask", { step: "curl", text: "and dP/dy?" });
    log.add("ana", "a1", 9, "tutor", { step: "curl", reply: "Differentiate $P$ in $y$.", notes: ["$P = -y^3$"] });
    const items = buildReplay(cubicSwirl, log.events)[0]!.items.map(({ at: _, ...item }) => item);
    expect(items.slice(-4)).toEqual([
      { kind: "board", by: "learner", text: "$\\displaystyle \\frac{\\mathrm{d}Q}{\\mathrm{d}x} = 3{ x}^{2}$" },
      { kind: "learner", text: "and $\\frac{\\mathrm{d}P}{\\mathrm{d}y}$?" },
      { kind: "tutor", text: ["Differentiate $P$ in $y$."] },
      { kind: "board", by: "tutor", text: "$P = -y^3$" },
    ]);
  });

  it("includes the conversation with the tutor model: questions, scene tasks, and its replies to wrong answers", () => {
    const log = logOf();
    log.add("ana", "a1", 0, "step_enter", { step: "curl" });
    log.add("ana", "a1", 5, "ask", { step: "curl", text: "why the minus sign?" });
    log.add("ana", "a1", 7, "tutor", { step: "curl", reply: "What is $\\partial P/\\partial y$?", actions: [], nudge: null, ok: true });
    log.add("ana", "a1", 9, "task_done", { step: "curl", task: {}, did: "Dropped a wheel 0.12 from the centre; it spins at 0.04" });
    log.add("ana", "a1", 20, "answer", { step: "curl", input: "6x", ok: false, feedback: null, reply: "tutor" });
    log.add("ana", "a1", 22, "tutor", { step: "curl", reply: "Try one term at a time.", actions: [], nudge: null, ok: true });
    log.add("ana", "a1", 30, "tutor", { step: "curl", reply: "", actions: [], nudge: "idle", ok: false });

    const [session] = buildReplay(cubicSwirl, log.events);
    expect(session!.items.slice(3).map(({ at: _, ...item }) => item)).toEqual([
      { kind: "learner", text: "why the minus sign?" },
      { kind: "tutor", text: ["What is $\\partial P/\\partial y$?"] },
      { kind: "learner", text: "(in the scene) Dropped a wheel 0.12 from the centre; it spins at 0.04" },
      { kind: "learner", text: "$\\displaystyle 6 x$" },
      { kind: "tutor", text: ["Try one term at a time."] },
    ]);
  });
});

describe("buildReplay with guesses", () => {
  it("shows the guess, the step's own prompt after it, and the reveal for that guess on solving", () => {
    const log = logOf();
    log.add("ana", "a1", 0, "step_enter", { step: "spin" });
    log.add("ana", "a1", 5, "guess", { step: "spin", guess: "centre" });
    log.add("ana", "a1", 30, "step_solved", { step: "spin" });
    const spin = realLesson.steps[0]!;
    const [session] = buildReplay(realLesson, log.events);
    expect(session!.items.slice(2).map(({ at: _, ...item }) => item)).toEqual([
      { kind: "tutor", text: [spin.predict!.prompt] },
      { kind: "learner", text: "Near the centre" },
      { kind: "tutor", text: [spin.prompt] },
      { kind: "tutor", tone: "right", text: [spin.predict!.options[0]!.reveal, spin.insight] },
    ]);
  });
});

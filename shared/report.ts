// What a teacher sees, computed from the lesson log. Pure functions: the server
// loads events from the database and hands them here.
//
// One rule runs through the report: for each student and step, we count what
// happened up to the moment they first solved it (across all their sessions).
// Replaying a solved step later, after "Start over", doesn't change their numbers.

import type { Lesson, Step } from "./lesson.ts";

/** One row of the events table, as the client logged it (see client/src/log.ts). */
export type LoggedEvent = {
  /** The events table's id: the order events were logged in. */
  seq: number;
  sessionId: string;
  userId: string;
  at: string;
  kind: string;
  payload: unknown;
};

export type StepStatus = "not_started" | "in_progress" | "solved";

export type StudentStep = {
  status: StepStatus;
  /** Answers submitted, the right one included. */
  attempts: number;
  wrong: number;
  hints: number;
  /** Active time on the step until solved; see IDLE_CAP_MS. */
  seconds: number;
};

export type StudentRow = {
  id: string;
  name: string;
  email: string;
  /** One per lesson step, in lesson order. */
  steps: StudentStep[];
  lastActive: string | null;
};

/** Wrong answers that got the same feedback, i.e. the same misconception. */
export type WrongAnswerGroup = {
  /** The feedback shown (inline TeX), or null when no misconception matched. */
  feedback: string | null;
  answers: number;
  students: number;
  /** What students actually typed or picked, most common first. */
  inputs: { text: string; count: number }[];
};

export type StepSummary = {
  id: string;
  title: string;
  /** How the step is answered: typed (shown in mono), picked from options, or done in the scene. */
  answer: "typed" | "picked" | "scene";
  reached: number;
  solved: number;
  /** Median time to solve, over students who solved it. */
  medianSeconds: number | null;
  hints: number;
  studentsUsingHints: number;
  wrong: number;
  wrongAnswers: WrongAnswerGroup[];
};

export type Report = {
  lesson: { id: string; title: string; steps: { id: string; title: string }[] };
  students: StudentRow[];
  steps: StepSummary[];
};

export type ReportStudent = { id: string; name: string; email: string };

/**
 * Time between two events counts toward the step at most this much, so a
 * student who walks away mid-step doesn't look like they struggled for an hour.
 */
export const IDLE_CAP_MS = 3 * 60_000;

/** Shown in the lesson when a wrong answer matches no misconception (client/src/main.ts). */
export const GENERIC_WRONG = "Try again, or ask for a hint.";

const MAX_INPUTS = 6;

// ---------- reading payloads ----------

type Payload = Record<string, unknown>;
const asPayload = (p: unknown): Payload => (p && typeof p === "object" ? (p as Payload) : {});
const str = (p: Payload, k: string) => (typeof p[k] === "string" ? (p[k] as string) : null);

/** How the learner's answer looked in the conversation: a choice's label, or what they typed. */
function shownInput(step: Step, input: string): { text: string; mono: boolean } {
  if (step.answer.kind === "choice") {
    return { text: step.answer.options.find((o) => o.id === input)?.label ?? input, mono: false };
  }
  return { text: input, mono: true };
}

// ---------- report ----------

type Tally = StudentStep & { wrongInputs: { feedback: string | null; text: string }[] };

function tallyStudent(lesson: Lesson, events: LoggedEvent[]): { tallies: Map<string, Tally>; lastActive: string | null } {
  const tallies = new Map<string, Tally>(
    lesson.steps.map((s) => [s.id, { status: "not_started", attempts: 0, wrong: 0, hints: 0, seconds: 0, wrongInputs: [] }]),
  );
  const open = (stepId: string | null) => {
    const t = stepId ? tallies.get(stepId) : undefined;
    return t && t.status !== "solved" ? t : undefined;
  };

  // Each session has its own current step and clock; sessions may interleave (two tabs).
  const sessions = new Map<string, { step: string | null; lastAt: number }>();
  let lastActive: string | null = null;

  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    const p = asPayload(e.payload);
    const at = Date.parse(e.at);
    const s = sessions.get(e.sessionId) ?? { step: null, lastAt: at };
    sessions.set(e.sessionId, s);
    if (!lastActive || e.at > lastActive) lastActive = e.at;

    // The time since this session's previous event was spent on its current step.
    const current = open(s.step);
    if (current && at > s.lastAt) current.seconds += Math.min(at - s.lastAt, IDLE_CAP_MS) / 1000;
    s.lastAt = at;

    const stepId = str(p, "step");
    if (e.kind === "step_enter" && stepId) s.step = stepId;
    const t = open(stepId);
    if (!t) continue;
    if (t.status === "not_started") t.status = "in_progress";

    if (e.kind === "answer") {
      t.attempts++;
      if (p.ok !== true) {
        t.wrong++;
        const step = lesson.steps.find((x) => x.id === stepId)!;
        t.wrongInputs.push({ feedback: str(p, "feedback"), text: shownInput(step, str(p, "input") ?? "").text });
      }
    } else if (e.kind === "hint") {
      t.hints++;
    } else if (e.kind === "step_solved") {
      t.status = "solved";
    }
  }
  return { tallies, lastActive };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Inputs that differ only in spacing are the same answer. */
const inputKey = (s: string) => s.replace(/\s+/g, "");

function groupWrongAnswers(perStudent: { studentId: string; feedback: string | null; text: string }[]): WrongAnswerGroup[] {
  const groups = new Map<string | null, { answers: number; students: Set<string>; inputs: Map<string, { text: string; count: number }> }>();
  for (const w of perStudent) {
    const g = groups.get(w.feedback) ?? { answers: 0, students: new Set(), inputs: new Map() };
    groups.set(w.feedback, g);
    g.answers++;
    g.students.add(w.studentId);
    const key = inputKey(w.text);
    const input = g.inputs.get(key) ?? { text: w.text.trim(), count: 0 };
    g.inputs.set(key, input);
    input.count++;
  }
  return [...groups]
    .map(([feedback, g]) => ({
      feedback,
      answers: g.answers,
      students: g.students.size,
      inputs: [...g.inputs.values()].sort((a, b) => b.count - a.count).slice(0, MAX_INPUTS),
    }))
    .sort((a, b) => b.students - a.students || b.answers - a.answers);
}

/** Per-student, per-step progress and where the class goes wrong, for one lesson. */
export function buildReport(lesson: Lesson, students: ReportStudent[], events: LoggedEvent[]): Report {
  const byStudent = new Map<string, LoggedEvent[]>(students.map((s) => [s.id, []]));
  for (const e of events) byStudent.get(e.userId)?.push(e);

  const tallied = students.map((s) => ({ student: s, ...tallyStudent(lesson, byStudent.get(s.id)!) }));

  const rows: StudentRow[] = tallied.map(({ student, tallies, lastActive }) => ({
    id: student.id,
    name: student.name,
    email: student.email,
    lastActive,
    steps: lesson.steps.map((step) => {
      const { wrongInputs: _, ...cell } = tallies.get(step.id)!;
      return { ...cell, seconds: Math.round(cell.seconds) };
    }),
  }));

  const steps: StepSummary[] = lesson.steps.map((step) => {
    const cells = tallied.map(({ student, tallies }) => ({ studentId: student.id, t: tallies.get(step.id)! }));
    const solved = cells.filter((c) => c.t.status === "solved");
    return {
      id: step.id,
      title: step.title,
      answer: step.answer.kind === "choice" ? "picked" : step.answer.kind === "scene" ? "scene" : "typed",
      reached: cells.filter((c) => c.t.status !== "not_started").length,
      solved: solved.length,
      medianSeconds: median(solved.map((c) => Math.round(c.t.seconds))),
      hints: cells.reduce((n, c) => n + c.t.hints, 0),
      studentsUsingHints: cells.filter((c) => c.t.hints > 0).length,
      wrong: cells.reduce((n, c) => n + c.t.wrong, 0),
      wrongAnswers: groupWrongAnswers(cells.flatMap((c) => c.t.wrongInputs.map((w) => ({ studentId: c.studentId, ...w })))),
    };
  });

  return {
    lesson: { id: lesson.id, title: lesson.title, steps: lesson.steps.map((s) => ({ id: s.id, title: s.title })) },
    students: rows,
    steps,
  };
}

// ---------- replay ----------

export type ReplayItem =
  | { kind: "step"; at: string; index: number; title: string }
  | { kind: "tutor"; at: string; tone?: "hint" | "wrong" | "right"; text: string[] }
  | { kind: "learner"; at: string; text: string; mono: boolean };

export type ReplaySession = { id: string; startedAt: string; items: ReplayItem[] };

/**
 * One student's conversation, rebuilt from their log: what the tutor said, what
 * they answered, asked and did in the scene, and the replies they got, session
 * by session in order.
 */
export function buildReplay(lesson: Lesson, events: LoggedEvent[]): ReplaySession[] {
  const sessions = new Map<string, ReplaySession>();
  /** Each session's guesses, by step id, for the reveal once the step is solved. */
  const guesses = new Map<string, Map<string, string>>();
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    let session = sessions.get(e.sessionId);
    if (!session) {
      session = { id: e.sessionId, startedAt: e.at, items: [{ kind: "tutor", at: e.at, text: [lesson.problem] }] };
      sessions.set(e.sessionId, session);
    }
    const p = asPayload(e.payload);
    const index = lesson.steps.findIndex((s) => s.id === str(p, "step"));
    const step = lesson.steps[index];
    if (!step) continue;
    const add = (item: ReplayItem) => session.items.push(item);

    switch (e.kind) {
      case "step_enter":
        add({ kind: "step", at: e.at, index, title: step.title });
        // A step with a guess opens on the guess; its own prompt follows once the guess is in.
        add({ kind: "tutor", at: e.at, text: [step.predict?.prompt ?? step.prompt] });
        break;
      case "guess": {
        const option = step.predict?.options.find((o) => o.id === str(p, "guess"));
        if (!option) break;
        if (!guesses.has(e.sessionId)) guesses.set(e.sessionId, new Map());
        guesses.get(e.sessionId)!.set(step.id, option.id);
        add({ kind: "learner", at: e.at, text: option.label, mono: false });
        add({ kind: "tutor", at: e.at, text: [step.prompt] });
        break;
      }
      case "reflect": {
        const text = str(p, "text");
        if (text) add({ kind: "learner", at: e.at, text, mono: false });
        break;
      }
      case "answer": {
        add({ kind: "learner", at: e.at, ...shownInput(step, str(p, "input") ?? "") });
        // When the tutor model answered a wrong answer, its words come in the "tutor" event that follows.
        if (p.ok !== true && p.reply !== "tutor") add({ kind: "tutor", at: e.at, tone: "wrong", text: [str(p, "feedback") ?? GENERIC_WRONG] });
        break;
      }
      case "ask": {
        const text = str(p, "text");
        if (text) add({ kind: "learner", at: e.at, text, mono: false });
        break;
      }
      case "task_done": {
        const did = str(p, "did");
        if (did) add({ kind: "learner", at: e.at, text: `(in the scene) ${did}`, mono: false });
        break;
      }
      case "tutor": {
        const reply = str(p, "reply");
        if (reply) add({ kind: "tutor", at: e.at, text: [reply] });
        break;
      }
      case "hint": {
        const n = typeof p.n === "number" ? p.n : 0;
        const hint = step.hints[n - 1];
        if (hint) add({ kind: "tutor", at: e.at, tone: "hint", text: [hint] });
        break;
      }
      case "step_solved": {
        const guessed = step.predict?.options.find((o) => o.id === guesses.get(e.sessionId)?.get(step.id));
        add({ kind: "tutor", at: e.at, tone: "right", text: [...(guessed ? [guessed.reveal] : []), step.insight] });
        if (index === lesson.steps.length - 1) add({ kind: "tutor", at: e.at, text: [lesson.reflect.prompt] });
        break;
      }
    }
  }
  return [...sessions.values()];
}

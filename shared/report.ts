// What a teacher sees, computed from the lesson log. Pure functions: the server
// loads events from the database and hands them here.
//
// One rule runs through the report: for each student and step, we count what
// happened up to the moment they first solved it (across all their sessions).
// Replaying a solved step later, after "Start over", doesn't change their numbers.

import type { Lesson, Step } from "./lesson.ts";
import { learnerTex } from "./maths.ts";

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
  /** Opened the step's textbook-style explanation. */
  explained: boolean;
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

/** Wrong answers that are the same mistake. */
export type MistakeGroup = {
  /** The lesson's name for the mistake (inline TeX), or null for wrong answers the lesson doesn't name. */
  mistake: string | null;
  /** What the lesson replied to it (inline TeX), or null. */
  feedback: string | null;
  answers: number;
  /** Who made it, in roster order. */
  students: { id: string; name: string }[];
  /** What students actually typed or picked, most common first. Their maths is inline TeX. */
  inputs: { text: string; count: number }[];
};

/** Something a student said to the tutor that wasn't an answer: a question, a thought. Their maths is inline TeX. */
export type Question = { studentId: string; name: string; text: string; at: string };

export type StepSummary = {
  id: string;
  title: string;
  /** How the step is answered: typed, picked from options, or done in the scene. */
  answer: "typed" | "picked" | "scene";
  reached: number;
  solved: number;
  /** Median time to solve, over students who solved it. */
  medianSeconds: number | null;
  hints: number;
  studentsUsingHints: number;
  /** Students who needed help on the step; see neededHelp. */
  neededHelp: number;
  /** Students who opened the step's explanation. */
  studentsExplained: number;
  wrong: number;
  /** Most students first. */
  mistakes: MistakeGroup[];
  /** In the order they were asked. */
  questions: Question[];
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

/** A student needed help on a step when their wrong answers and hints add up to this. */
export const NEEDED_HELP_AT = 3;
export const neededHelp = (s: StudentStep) => s.wrong + s.hints >= NEEDED_HELP_AT;

/** Shown in the lesson when a wrong answer matches no misconception (client/src/main.ts). */
export const GENERIC_WRONG = "Try again, or ask for a hint.";

const MAX_INPUTS = 6;

// ---------- reading payloads ----------

type Payload = Record<string, unknown>;
const asPayload = (p: unknown): Payload => (p && typeof p === "object" ? (p as Payload) : {});
const str = (p: Payload, k: string) => (typeof p[k] === "string" ? (p[k] as string) : null);

/** How the learner's answer looked in the conversation: a choice's label, or what they wrote with its maths as inline TeX. */
function shownInput(step: Step, input: string): string {
  if (step.answer.kind === "choice") return step.answer.options.find((o) => o.id === input)?.label ?? input;
  return learnerTex(input);
}

/**
 * Which of the lesson's known mistakes a wrong answer was. The log records the
 * feedback the learner was shown, so a misconception is recognised by its
 * feedback; a choice by the option picked.
 */
function identifyMistake(step: Step, input: string, shownFeedback: string | null): { mistake: string | null; feedback: string | null } {
  const a = step.answer;
  if (a.kind === "choice") {
    const option = a.options.find((o) => o.id === input);
    if (option) return { mistake: option.mistake ?? `Picks “${option.label}”`, feedback: option.feedback ?? null };
  } else if (a.kind === "expression" || a.kind === "number" || a.kind === "vector") {
    const m = a.misconceptions?.find((x) => x.feedback === shownFeedback);
    if (m) return { mistake: m.mistake, feedback: m.feedback };
  }
  return { mistake: null, feedback: null };
}

// ---------- report ----------

type WrongInput = { mistake: string | null; feedback: string | null; text: string };
type Tally = StudentStep & { wrongInputs: WrongInput[]; questions: { text: string; at: string }[] };

function tallyStudent(lesson: Lesson, events: LoggedEvent[]): { tallies: Map<string, Tally>; lastActive: string | null } {
  const tallies = new Map<string, Tally>(
    lesson.steps.map((s) => [s.id, { status: "not_started", attempts: 0, wrong: 0, hints: 0, explained: false, seconds: 0, wrongInputs: [], questions: [] }]),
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
        const input = str(p, "input") ?? "";
        t.wrongInputs.push({ ...identifyMistake(step, input, str(p, "feedback")), text: shownInput(step, input) });
      }
    } else if (e.kind === "ask") {
      const text = str(p, "text")?.trim();
      if (text) t.questions.push({ text: learnerTex(text), at: e.at });
    } else if (e.kind === "hint") {
      t.hints++;
    } else if (e.kind === "explain") {
      t.explained = true;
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

function groupMistakes(roster: ReportStudent[], perStudent: (WrongInput & { studentId: string })[]): MistakeGroup[] {
  type Group = { feedback: string | null; answers: number; students: Set<string>; inputs: Map<string, { text: string; count: number }> };
  const groups = new Map<string | null, Group>();
  for (const w of perStudent) {
    const g = groups.get(w.mistake) ?? { feedback: w.feedback, answers: 0, students: new Set(), inputs: new Map() };
    groups.set(w.mistake, g);
    g.answers++;
    g.students.add(w.studentId);
    const key = inputKey(w.text);
    const input = g.inputs.get(key) ?? { text: w.text.trim(), count: 0 };
    g.inputs.set(key, input);
    input.count++;
  }
  return [...groups]
    .map(([mistake, g]) => ({
      mistake,
      feedback: g.feedback,
      answers: g.answers,
      students: roster.filter((s) => g.students.has(s.id)).map((s) => ({ id: s.id, name: s.name })),
      inputs: [...g.inputs.values()].sort((a, b) => b.count - a.count).slice(0, MAX_INPUTS),
    }))
    .sort((a, b) => b.students.length - a.students.length || b.answers - a.answers);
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
      const { wrongInputs: _, questions: __, ...cell } = tallies.get(step.id)!;
      return { ...cell, seconds: Math.round(cell.seconds) };
    }),
  }));

  const steps: StepSummary[] = lesson.steps.map((step) => {
    const cells = tallied.map(({ student, tallies }) => ({ student, t: tallies.get(step.id)! }));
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
      neededHelp: cells.filter((c) => neededHelp(c.t)).length,
      studentsExplained: cells.filter((c) => c.t.explained).length,
      wrong: cells.reduce((n, c) => n + c.t.wrong, 0),
      mistakes: groupMistakes(students, cells.flatMap((c) => c.t.wrongInputs.map((w) => ({ studentId: c.student.id, ...w })))),
      questions: cells
        .flatMap((c) => c.t.questions.map((q) => ({ studentId: c.student.id, name: c.student.name, ...q })))
        .sort((a, b) => a.at.localeCompare(b.at)),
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
  | { kind: "tutor"; at: string; tone?: "hint" | "wrong" | "right" | "explain"; text: string[] }
  /** What the learner said, picked or did; their maths is inline TeX. */
  | { kind: "learner"; at: string; text: string }
  /** A line put on the learner's board: one they wrote, or a note of the tutor's. Inline TeX. */
  | { kind: "board"; at: string; by: "learner" | "tutor"; text: string };

export type ReplaySession = { id: string; startedAt: string; items: ReplayItem[] };

/**
 * One student's conversation, rebuilt from their log: what the tutor said, what
 * they answered, asked and did in the scene, the replies they got, and what
 * went on their board, session by session in order.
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
        add({ kind: "learner", at: e.at, text: option.label });
        add({ kind: "tutor", at: e.at, text: [step.prompt] });
        break;
      }
      case "reflect": {
        const text = str(p, "text");
        if (text) add({ kind: "learner", at: e.at, text: learnerTex(text) });
        break;
      }
      case "answer": {
        add({ kind: "learner", at: e.at, text: shownInput(step, str(p, "input") ?? "") });
        // When the tutor model answered a wrong answer, its words come in the "tutor" event that follows.
        if (p.ok !== true && p.reply !== "tutor") add({ kind: "tutor", at: e.at, tone: "wrong", text: [str(p, "feedback") ?? GENERIC_WRONG] });
        break;
      }
      case "ask": {
        const text = str(p, "text");
        if (text) add({ kind: "learner", at: e.at, text: learnerTex(text) });
        break;
      }
      case "task_done": {
        const did = str(p, "did");
        if (did) add({ kind: "learner", at: e.at, text: `(in the scene) ${did}` });
        break;
      }
      case "tutor": {
        const reply = str(p, "reply");
        if (reply) add({ kind: "tutor", at: e.at, text: [reply] });
        const notes = Array.isArray(p.notes) ? p.notes.filter((n): n is string => typeof n === "string") : [];
        for (const text of notes) add({ kind: "board", at: e.at, by: "tutor", text });
        break;
      }
      case "board_line": {
        const text = str(p, "text");
        if (text) add({ kind: "board", at: e.at, by: "learner", text: learnerTex(text) });
        break;
      }
      case "hint": {
        const n = typeof p.n === "number" ? p.n : 0;
        const hint = step.hints[n - 1];
        if (hint) add({ kind: "tutor", at: e.at, tone: "hint", text: [hint] });
        break;
      }
      case "explain":
        if (step.explain) add({ kind: "tutor", at: e.at, tone: "explain", text: step.explain.split(/\n\n+/) });
        break;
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

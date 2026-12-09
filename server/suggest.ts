// Suggested questions: a cheap model reads where the learner is and writes two
// or three questions they could ask next, in their own voice. For a learner who
// doesn't know what to ask, a nudge towards the questions worth asking.
//
// It never decides anything: the questions are only offered, and whatever the
// learner sends goes to the tutor like any typed line. So the model can be the
// cheapest one that writes sensibly, and when it is slow, down or writes
// something unusable, the step's own authored questions stand in.

import type { Lesson } from "../shared/lesson.ts";
import { lessons } from "../shared/lessons/index.ts";
import { specFor } from "../shared/scenes/index.ts";
import type { ChatLine } from "./tutor.ts";

/** When the learner is offered questions, which decides what kind is useful. */
export const MOMENTS = ["start", "reply", "stuck", "solved"] as const;
export type Moment = (typeof MOMENTS)[number];

export const KINDS = ["meaning", "why", "what-if", "real-world", "next-step"] as const;
export type Kind = (typeof KINDS)[number];

export type Suggestion = {
  text: string;
  kind: Kind;
  /** A thing in the scene the question is about; the page highlights it while the question is hovered. */
  about?: string;
};

export type SuggestRequest = {
  lessonId: string;
  step: number;
  solved: string[];
  /** The scene as plain text (MathScene.describe()). */
  scene: string;
  history: ChatLine[];
  moment: Moment;
  /** Questions already offered or asked on this step, not to be offered again. */
  asked: string[];
};

export type SuggestResponse = { questions: Suggestion[]; source: "model" | "authored" | "none" };

/** One JSON completion from a cheap model. */
export type QuestionModel = { completeJson(req: { system: string; user: string; signal: AbortSignal }): Promise<string> };

const MAX = 3;
const MAX_LENGTH = 90;
const HISTORY = 6;
const TIMEOUT_MS = 4000;
const CACHE_SIZE = 500;

const STEER: Record<Moment, string> = {
  start: "The learner has just met this step. Offer questions that make the task clear: what a symbol or word means, what the picture shows, where to begin.",
  reply: "The tutor has just replied. Offer natural follow-ups to its last message: ask it to unpack a word or symbol it used, why a move works, or what would change if something were different. If it ended by asking the student something, at least two questions should help them answer that (what it means, where to look), without answering it.",
  stuck: "The learner seems stuck: wrong tries or a long pause. Offer questions that ask for a smaller next step or the idea they are missing, never for the answer.",
  solved: "The learner has just solved this step. Offer curious questions that go further: why it came out that way, what if something changed, where this shows up in the real world. Leave the next step's question to the next step: don't ask it, or hint at its answer.",
};

export function createSuggester(opts: { model?: QuestionModel; timeoutMs?: number }) {
  const cache = new Map<string, Suggestion[]>();
  return async function suggest(body: unknown): Promise<SuggestResponse> {
    const req = parseRequest(body);
    if (typeof req === "string") throw new SuggestError(req);
    const lesson = lessons[req.lessonId]!;
    const key = JSON.stringify([req.lessonId, req.step, req.moment, req.solved.includes(lesson.steps[req.step]!.id), req.history.slice(-4), req.asked]);
    const hit = cache.get(key);
    if (hit) return { questions: hit, source: "model" };
    if (opts.model) {
      try {
        const signal = AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS);
        const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }));
        const raw = await Promise.race([opts.model.completeJson({ system: systemPrompt(lesson, req), user: userPrompt(lesson, req), signal }), late]);
        const questions = clean(lesson, req, raw);
        if (questions.length >= 2) {
          if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
          cache.set(key, questions);
          return { questions, source: "model" };
        }
      } catch (err) {
        console.warn("suggest: falling back to authored questions", (err as Error).message);
      }
    }
    const authored = authoredFor(lesson, req);
    return { questions: authored, source: authored.length ? "authored" : "none" };
  };
}

export class SuggestError extends Error {}

export function systemPrompt(lesson: Lesson, req: SuggestRequest): string {
  const step = lesson.steps[req.step]!;
  const spec = specFor(lesson);
  const solvedNow = req.solved.includes(step.id);
  const targets = Object.entries(spec.targets as Record<string, string>).map(([t, d]) => `${t} (${d})`).join(", ");
  const examples = (step.asks ?? []).slice(0, 3);
  return `You suggest questions a student could ask their maths tutor next. The student is ${lesson.audience}. They are working through a lesson beside an interactive 3D scene, and sometimes they don't know what to ask: your questions show them the questions worth asking.

Write ${MAX} questions in the student's own voice: first person, plain and short (at most ${MAX_LENGTH} characters), the way a curious student would really type them. Maths as inline TeX between single dollar signs, sparingly.
${STEER[req.moment]}
Make them different from each other: mix kinds (meaning, why, what-if, real-world, next-step). Ground them in this lesson and what is on screen, not generic study tips.
${solvedNow ? "" : "Never put the answer to the current step into a question, nor anything that gives it away or hints at its form (which variables it has, its sign, its size); a question must not be the answer phrased as a question.\n"}Never repeat a question from the "already offered" list.
Each question may name one thing in the scene it is about, as "about", from: ${targets}. Leave it out if none fits.
${examples.length ? `Examples of the register: ${examples.map((e) => `"${e}"`).join(" ")}\n` : ""}
Reply with JSON only: {"questions":[{"text":"...","kind":"why","about":"curve"}]}`;
}

export function userPrompt(lesson: Lesson, req: SuggestRequest): string {
  const step = lesson.steps[req.step]!;
  const solvedNow = req.solved.includes(step.id);
  const next = lesson.steps[req.step + 1];
  const lines = req.history.slice(-HISTORY).map((l) => `${l.role === "learner" ? "Student" : "Tutor"}: ${l.text.replace(/\s+/g, " ").slice(0, 400)}`);
  return [
    `Lesson: ${lesson.title} (${lesson.topic}). The problem: ${lesson.problem}`,
    `Current step: "${step.title}". ${step.prompt}`,
    `What the step is for: ${step.goal}`,
    solvedNow ? `The student has solved this step: ${step.result ?? step.insight}` : "The student has not solved this step yet.",
    ...(solvedNow && next ? [`The next step, which is coming anyway: "${next.title}". ${next.predict?.prompt ?? next.prompt}`] : []),
    `On screen: ${req.scene.slice(0, 1500)}`,
    `The conversation so far:\n${lines.join("\n") || "(nothing yet)"}`,
    `Already offered or asked: ${req.asked.length ? req.asked.map((a) => `"${a}"`).join(", ") : "none"}`,
  ].join("\n\n");
}

/** The model's JSON, made safe to show: well-formed, short, new, on a real scene target, and no spoilers. */
export function clean(lesson: Lesson, req: SuggestRequest, raw: string): Suggestion[] {
  const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const list = (parsed as { questions?: unknown }).questions;
  if (!Array.isArray(list)) return [];
  const targets = new Set(Object.keys(specFor(lesson).targets as Record<string, string>));
  const seen = new Set(req.asked.map(norm));
  const out: Suggestion[] = [];
  for (const q of list as Record<string, unknown>[]) {
    if (!q || typeof q.text !== "string") continue;
    let text = q.text.replace(/\s+/g, " ").trim().replace(/^["“]|["”]$/g, "");
    if (text.length < 6 || text.length > MAX_LENGTH + 20) continue;
    if ((text.match(/\$/g) ?? []).length % 2) continue; // an unclosed formula
    if (!/[?]$/.test(text)) text += "?";
    if (seen.has(norm(text)) || givesAway(lesson, req, text)) continue;
    seen.add(norm(text));
    const kind = (KINDS as readonly unknown[]).includes(q.kind) ? (q.kind as Kind) : "why";
    const about = typeof q.about === "string" && targets.has(q.about) ? q.about : undefined;
    out.push(about ? { text, kind, about } : { text, kind });
    if (out.length === MAX) break;
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Whether a question would hand over the current step's answer (only while it is unsolved). */
export function givesAway(lesson: Lesson, req: SuggestRequest, text: string): boolean {
  const step = lesson.steps[req.step]!;
  if (req.solved.includes(step.id)) return false;
  const a = step.answer;
  const flat = text.replace(/\s|\$|\\/g, "").toLowerCase();
  const has = (s: string) => s.length > 1 && flat.includes(s.replace(/\s|\$|\\/g, "").toLowerCase());
  switch (a.kind) {
    case "number":
      return [a.target.toFixed(2), a.target.toFixed(3), ...(Math.abs(a.target - 2 * Math.PI) < 1e-6 ? ["2pi", "2π"] : []), ...(Math.abs(a.target - Math.PI) < 1e-6 ? ["=pi", "isπ"] : [])].some(has);
    case "expression":
      return has(a.target);
    case "vector":
      return has(a.target.join(","));
    case "choice": {
      const right = a.options.find((o) => o.id === a.correct);
      return right ? has(right.label) && right.label.length > 6 : false;
    }
    default:
      return false;
  }
}

function authoredFor(lesson: Lesson, req: SuggestRequest): Suggestion[] {
  const seen = new Set(req.asked.map(norm));
  return (lesson.steps[req.step]!.asks ?? []).filter((t) => !seen.has(norm(t))).slice(0, MAX).map((text) => ({ text, kind: "why" as const }));
}

function parseRequest(body: unknown): SuggestRequest | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "body must be a JSON object";
  if (typeof b.lessonId !== "string" || !lessons[b.lessonId]) return "unknown lesson";
  const lesson = lessons[b.lessonId]!;
  if (typeof b.step !== "number" || !Number.isInteger(b.step) || b.step < 0 || b.step >= lesson.steps.length) return "bad step";
  if (!(MOMENTS as readonly unknown[]).includes(b.moment)) return `moment must be one of ${MOMENTS.join(", ")}`;
  if (typeof b.scene !== "string" || b.scene.length > 6000) return "scene must be a short text";
  const strings = (v: unknown, max: number) => (Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length <= 300) ? (v as string[]) : null);
  const solved = strings(b.solved, 50);
  const asked = strings(b.asked ?? [], 40);
  if (!solved || !asked) return "solved and asked must be short lists of text";
  if (!Array.isArray(b.history) || b.history.length > 200) return "history must be a list";
  const history: ChatLine[] = [];
  for (const l of b.history as Record<string, unknown>[]) {
    if (!l || (l.role !== "learner" && l.role !== "tutor") || typeof l.text !== "string" || l.text.length > 4000) return "bad history line";
    history.push({ role: l.role, text: l.text });
  }
  return { lessonId: b.lessonId, step: b.step, solved, scene: b.scene, history, moment: b.moment as Moment, asked };
}

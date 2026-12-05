import { compile, type EvalFunction } from "mathjs";
import type { Answer, CheckResult, SceneState } from "./lesson.ts";

/** Accept the symbols people type or paste: π, ², ×, a Unicode minus. */
function normalise(input: string): string {
  return input
    .replaceAll("π", "pi")
    .replaceAll("²", "^2")
    .replaceAll("³", "^3")
    .replaceAll("⁴", "^4")
    .replaceAll("×", "*")
    .replaceAll("·", "*")
    .replaceAll("−", "-")
    .trim();
}

function parse(input: string): EvalFunction | null {
  try {
    return compile(normalise(input));
  } catch {
    return null;
  }
}

function evalAt(fn: EvalFunction, scope: Record<string, number>): number | null {
  try {
    const v: unknown = fn.evaluate({ ...scope });
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// Fixed sample points, so a check gives the same verdict every time.
const SAMPLES = [
  [0.3, -1.2], [1.7, 0.4], [-0.8, 0.9], [2.1, -1.6], [-1.3, -0.5], [0.6, 1.9], [-2.2, 1.1], [1.05, -0.35],
] as const;

/** True when two expressions in `vars` agree at every sample point. */
export function sameExpression(a: string, b: string, vars: string[]): boolean {
  const fa = parse(a);
  const fb = parse(b);
  if (!fa || !fb) return false;
  return SAMPLES.every((p) => {
    const scope = Object.fromEntries(vars.map((v, i) => [v, p[i % p.length]!]));
    const va = evalAt(fa, scope);
    const vb = evalAt(fb, scope);
    return va !== null && vb !== null && close(va, vb, 1e-9);
  });
}

/** The value of a constant expression such as "3pi/2", or null if it isn't one. */
export function numberValue(input: string): number | null {
  const fn = parse(input);
  return fn ? evalAt(fn, {}) : null;
}

/** Decide whether the learner's input answers the step. */
export function checkAnswer(answer: Answer, input: string, state: SceneState): CheckResult {
  switch (answer.kind) {
    case "choice": {
      if (input === answer.correct) return { ok: true };
      const opt = answer.options.find((o) => o.id === input);
      return { ok: false, feedback: opt?.feedback };
    }
    case "expression": {
      if (!input.trim()) return { ok: false };
      const fn = parse(input);
      if (!fn) return { ok: false, unreadable: true, feedback: "I couldn't read that. Try something like 2x^2 + y." };
      const scope = Object.fromEntries(answer.vars.map((v) => [v, 0.7]));
      if (evalAt(fn, scope) === null) {
        return { ok: false, unreadable: true, feedback: `Write it using only ${answer.vars.join(" and ")}.` };
      }
      if (sameExpression(input, answer.target, answer.vars)) return { ok: true };
      const m = answer.misconceptions?.find((mc) => sameExpression(input, mc.expr, answer.vars));
      return { ok: false, feedback: m?.feedback };
    }
    case "number": {
      if (!input.trim()) return { ok: false };
      const v = numberValue(input);
      if (v === null) return { ok: false, unreadable: true, feedback: "I need a number here, like 2.5 or 3pi/4." };
      if (close(v, answer.target, answer.tolerance)) return { ok: true };
      const m = answer.misconceptions?.find((mc) => close(v, mc.value, answer.tolerance));
      return { ok: false, feedback: m?.feedback };
    }
    case "scene":
      return answer.check(state);
  }
}

type ChoiceAnswer = Extract<Answer, { kind: "choice" }>;

/** Lower case, letters and digits only, one spelling of centre: what's left to compare. */
const plainWords = (s: string) =>
  ` ${s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\bcenter\b/g, "centre").trim()} `;

/**
 * The option a typed message picks, like "near the edge" or "I think it's near
 * the edge", or null when it names none or several, asks a question, or says "not".
 */
export function typedChoice(answer: ChoiceAnswer, text: string): string | null {
  if (text.trim().endsWith("?")) return null;
  const said = plainWords(text);
  const named = answer.options.filter((o) => said.includes(plainWords(o.label)));
  if (named.length !== 1) return null;
  const rest = said.replace(plainWords(named[0]!.label), " ");
  if (/ (not|no|never|isnt|arent|dont|doesnt|wont|cant) /.test(rest)) return null;
  return named[0]!.id;
}

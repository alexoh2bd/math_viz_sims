import {
  absDependencies,
  acosDependencies,
  addDependencies,
  asinDependencies,
  atanDependencies,
  cbrtDependencies,
  compileDependencies,
  cosDependencies,
  cotDependencies,
  create,
  cscDependencies,
  divideDependencies,
  eDependencies,
  type EvalFunction,
  expDependencies,
  type FactoryFunctionMap,
  logDependencies,
  multiplyDependencies,
  piDependencies,
  powDependencies,
  secDependencies,
  sinDependencies,
  sqrtDependencies,
  subtractDependencies,
  tanDependencies,
  unaryMinusDependencies,
  unaryPlusDependencies,
} from "mathjs/number";

// Only what an answer can use, over plain numbers: the whole of mathjs is most of the lesson page's download.
const { compile } = create({
  absDependencies, acosDependencies, addDependencies, asinDependencies, atanDependencies, cbrtDependencies, compileDependencies,
  cosDependencies, cotDependencies, cscDependencies, divideDependencies, eDependencies, expDependencies, logDependencies,
  multiplyDependencies, piDependencies, powDependencies, secDependencies, sinDependencies, sqrtDependencies,
  subtractDependencies, tanDependencies, unaryMinusDependencies, unaryPlusDependencies,
} as FactoryFunctionMap);
import type { Answer, CheckResult } from "./lesson.ts";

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
    .replaceAll("θ", "theta")
    .replaceAll("φ", "phi")
    .replaceAll("ϕ", "phi")
    .replaceAll("ρ", "rho")
    .replace(/\bln\s*\(/g, "log(")
    .replace(/√\s*([0-9.]+|[a-zA-Z]+)/g, "sqrt($1)")
    .replaceAll("√", "sqrt")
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

/** The components of a typed vector, ⟨a, b, c⟩ or <a, b, c> or (a, b, c), or null if it isn't one. */
export function vectorParts(input: string): string[] | null {
  const m = /^\s*[⟨<(\[]\s*(.*?)\s*[⟩>)\]]\s*$/s.exec(input);
  if (!m) return null;
  // Split on commas outside brackets, so ⟨f(x, y), 0, 1⟩ has three parts.
  const parts: string[] = [];
  let depth = 0, start = 0;
  const body = m[1]!;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts.map((p) => p.trim());
}

/** True when two vectors agree component by component. */
export function sameVector(a: readonly string[], b: readonly string[], vars: string[]): boolean {
  return a.length === b.length && a.every((x, i) => sameExpression(x, b[i]!, vars));
}

const AXES = ["first", "second", "third"];

/** Decide whether the learner's input answers the step. */
export function checkAnswer(answer: Answer, input: string, state: unknown): CheckResult {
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
    case "vector": {
      if (!input.trim()) return { ok: false };
      const parts = vectorParts(input);
      if (!parts || parts.length !== 3 || parts.some((p) => !p)) {
        return { ok: false, unreadable: true, feedback: "Type a vector with three components, like <2x, 0, -1>." };
      }
      const scope = Object.fromEntries(answer.vars.map((v) => [v, 0.7]));
      const bad = parts.findIndex((p) => {
        const fn = parse(p);
        return !fn || evalAt(fn, scope) === null;
      });
      if (bad >= 0) return { ok: false, unreadable: true, feedback: `I couldn't read the ${AXES[bad]} component. Use only ${answer.vars.join(", ")}.` };
      if (sameVector(parts, answer.target, answer.vars)) return { ok: true };
      const m = answer.misconceptions?.find((mc) => sameVector(parts, mc.expr, answer.vars));
      if (m) return { ok: false, feedback: m.feedback };
      // Name the wrong components when only some are: that is where to look.
      const wrong = parts.flatMap((p, i) => (sameExpression(p, answer.target[i]!, answer.vars) ? [] : [AXES[i]!]));
      return { ok: false, feedback: wrong.length < 3 ? `The ${wrong.join(" and ")} ${wrong.length === 1 ? "component isn't" : "components aren't"} right yet.` : undefined };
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

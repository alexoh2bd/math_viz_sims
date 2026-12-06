import { type EvalFunction, FunctionNode, type MathNode, OperatorNode, ParenthesisNode, parse as mathParse, SymbolNode } from "mathjs";
import type { Answer, CheckResult, SceneState } from "./lesson.ts";
import { normaliseSymbols, toPlainMaths } from "./maths.ts";

/**
 * Reads a learner's maths, typed plain ("3x^2 + 3y^2") or as TeX from the maths
 * field ("$3x^{2}+3y^{2}$"), or null when it isn't maths at all.
 *
 * Letters written side by side multiply, as on paper: with variables x and y,
 * "2xy" is 2·x·y and "y(1 - y)" is y·(1 - y), where mathjs alone would read a
 * variable called "xy" and a function called "y". An equation answers with its
 * right-hand side, as people write what they found: "curl = 3x^2 + 3y^2".
 */
function parse(input: string, vars: string[] = []): EvalFunction | null {
  const plain = toPlainMaths(input);
  if (plain === null) return null;
  const answer = plain.split(/(?<![<>=!])=(?!=)/).at(-1)!;
  try {
    return splitLetters(mathParse(normaliseSymbols(answer)), vars).compile();
  } catch {
    return null;
  }
}

/** Splits names made only of the variables' letters into products, and calls of a variable into products. */
function splitLetters(node: MathNode, vars: string[]): MathNode {
  const times = (a: MathNode, b: MathNode) => new OperatorNode("*", "multiply", [a, b], true);
  return node.transform((n) => {
    if (n instanceof SymbolNode && n.name.length > 1 && !vars.includes(n.name) && [...n.name].every((c) => vars.includes(c))) {
      return [...n.name].map((c): MathNode => new SymbolNode(c)).reduce(times);
    }
    if (n instanceof FunctionNode && vars.includes(n.fn.name) && n.args.length === 1) {
      return times(new SymbolNode(n.fn.name), new ParenthesisNode(splitLetters(n.args[0]!, vars)));
    }
    return n;
  });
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
  const fa = parse(a, vars);
  const fb = parse(b, vars);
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
      return { ok: false, feedback: opt?.feedback, say: opt?.say };
    }
    case "expression": {
      if (!input.trim()) return { ok: false };
      const fn = parse(input, answer.vars);
      if (!fn) return { ok: false, unreadable: true, feedback: "I couldn't read that. Try something like 2x^2 + y." };
      const scope = Object.fromEntries(answer.vars.map((v) => [v, 0.7]));
      if (evalAt(fn, scope) === null) {
        return { ok: false, unreadable: true, feedback: `Write it using only ${answer.vars.join(" and ")}.` };
      }
      if (sameExpression(input, answer.target, answer.vars)) return { ok: true };
      const m = answer.misconceptions?.find((mc) => sameExpression(input, mc.expr, answer.vars));
      return { ok: false, feedback: m?.feedback, say: m?.say };
    }
    case "number": {
      if (!input.trim()) return { ok: false };
      const v = numberValue(input);
      if (v === null) return { ok: false, unreadable: true, feedback: "I need a number here, like 2.5 or 3pi/4." };
      if (close(v, answer.target, answer.tolerance)) return { ok: true };
      const m = answer.misconceptions?.find((mc) => close(v, mc.value, answer.tolerance));
      return { ok: false, feedback: m?.feedback, say: m?.say };
    }
    case "scene":
      return answer.check(state);
  }
}


/** Lower case, letters and digits only, one spelling of centre: what's left to compare. */
const plainWords = (s: string) =>
  ` ${s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\bcenter\b/g, "centre").trim()} `;

/**
 * The option a typed message picks, like "near the edge" or "I think it's near
 * the edge", or null when it names none or several, asks a question, or says "not".
 */
export function typedChoice(options: { id: string; label: string }[], text: string): string | null {
  if (text.trim().endsWith("?")) return null;
  const said = plainWords(text);
  const named = options.filter((o) => said.includes(plainWords(o.label)));
  if (named.length !== 1) return null;
  const rest = said.replace(plainWords(named[0]!.label), " ");
  if (/ (not|no|never|isnt|arent|dont|doesnt|wont|cant) /.test(rest)) return null;
  return named[0]!.id;
}

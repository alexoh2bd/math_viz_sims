// PROTOTYPE (docs/scene-agent.md): what an edit_scene call is checked against
// in a lesson: the scene's box, the names it already uses, and the step's
// answer, which the tutor must neither write nor draw while the step is open.

import { sameExpression, sameVector } from "../answer.ts";
import { cueGuide } from "../cues.ts";
import type { Lesson } from "../lesson.ts";
import { specFor } from "../scenes/index.ts";
import type { GraphContext } from "./graph.ts";
import { type Box, compileExpr, compileShape, type Fn, samplePoints, type SceneObject } from "./ops.ts";

export function contextFor(lesson: Lesson, step: number, solved: readonly string[]): GraphContext {
  const spec = specFor(lesson);
  const box = spec.box(lesson as never);
  const reserved = [
    ...spec.layers,
    ...Object.keys(spec.targets as Record<string, string>),
    ...cueGuide(lesson).map(([use]) => use.slice(2).split(/[\s\]:]/)[0]!),
  ].map((w) => w.toLowerCase());
  const s = lesson.steps[step]!;
  const open = !solved.includes(s.id);
  return { box, reserved, givesAway: open ? (o) => spoils(lesson, step, o, box) : undefined };
}

const flat = (t: string) => t.replace(/\s|\$|\\|\{|\}/g, "").toLowerCase();

/** Why drawing this object would give away the open step's answer, or null. */
export function spoils(lesson: Lesson, step: number, o: SceneObject, box?: Box): string | null {
  const a = lesson.steps[step]!.answer;
  const words = [o.label, o.kind === "label" ? o.text : undefined].filter((t): t is string => Boolean(t)).map(flat);
  const has = (t: string) => t.length > 1 && words.some((w) => w.includes(flat(t)));
  const no = "that would give away the answer to this step: point the way instead";
  const r = o as unknown as Record<string, unknown>;
  const exprs = (["vec", "F", "r", "at"] as const).flatMap((k) => (Array.isArray(r[k]) ? [r[k] as unknown[]] : []));
  switch (a.kind) {
    case "number": {
      const t = a.target;
      const forms = [t.toFixed(2), t.toFixed(3), ...(Math.abs(t - 2 * Math.PI) < 1e-6 ? ["2pi", "2π"] : []), ...(Math.abs(t - Math.PI) < 1e-6 ? ["=pi", "=π"] : [])];
      return forms.some(has) ? no : null;
    }
    case "expression": {
      if (has(a.target)) return no;
      const scalars = [...exprs.flat(), r.z].filter((e): e is string => typeof e === "string");
      if (scalars.some((e) => sameExpression(e, a.target, a.vars))) return no;
      // Drawn as a height: a curve or surface lying on z = k f(x, y), at the scene's own scale or none.
      const f = box && a.vars.every((v) => v === "x" || v === "y") ? compileExpr(a.target, a.vars) : null;
      const c = compileShape(r);
      if (!f || typeof f === "string" || typeof c === "string" || (c.kind !== "curve" && c.kind !== "surface")) return null;
      const scales = [1, ...(lesson.scene.kind === "field" ? [lesson.scene.heightScale] : [])];
      const pts = samplePoints(c, 0, box!).filter((p) => p.every(Number.isFinite));
      const fs = pts.map(([x, y]) => f({ x, y }));
      if (pts.length < 4 || Math.max(...fs) - Math.min(...fs) < 1e-6) return null;
      return scales.some((k) => pts.every((p, i) => Math.abs(p[2] - k * fs[i]!) <= 1e-3 * (1 + Math.abs(p[2])))) ? no : null;
    }
    case "vector": {
      if (has(a.target.join(","))) return no;
      const asText = (v: unknown[]) => v.map((c) => String(c));
      if (exprs.some((v) => v.length === 3 && sameVector(asText(v), a.target, a.vars))) return no;
      // A vector drawn at a point that is the answer's value there: the answer, one point at a time.
      const T = a.target.map((t) => compileExpr(t, a.vars));
      const c = compileShape(r);
      if (T.some((t) => typeof t === "string") || typeof c === "string") return null;
      const at = (p: number[]) => (T as Fn[]).map((t) => t({ x: p[0]!, y: p[1]!, z: p[2]! }));
      const same = (u: number[], w: number[]) => Math.hypot(...w) > 1e-6 && Math.hypot(...u.map((x, i) => x - w[i]!)) <= 1e-2 * Math.max(1, Math.hypot(...w));
      if (c.kind === "vector") return [0, 1, 2.5].some((s) => same(c.vec(s), at(c.from(s)))) ? no : null;
      if (c.kind === "field" && box) return samplePoints(c, 0, box).length && [[0.3, -0.2, 0.5], [-0.7, 0.4, 1.1], [1, 1, 0.2]].every((p) => same(c.F(p[0]!, p[1]!, p[2]!, 0), at(p))) ? no : null;
      return null;
    }
    case "choice": {
      const right = a.options.find((x) => x.id === a.correct);
      return right && right.label.length > 6 && has(right.label) ? no : null;
    }
    default:
      return null;
  }
}

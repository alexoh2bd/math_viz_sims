// edit_scene: how the tutor draws in a lesson's scene. A call is a list of ops
// on the tutor's own objects, each with an id. Geometry is written as maths
// expressions (text), never as code, so an op can be checked, sent over the
// wire and described back to the model.

import type { MathNode } from "mathjs";
import { parse } from "../mathjs.ts";

/** A number, or an expression as text in the object's variables (and s, the animated value). */
export type Num = number | string;
export type Vec = [Num, Num, Num];
export type Range = [number, number];

/** The tutor's pens: blue is its own ink; the axis colours mean x, y and z (or r_u, r_v, a normal). */
export const COLORS = ["pen", "coral", "x", "y", "z", "ink"] as const;
export type Color = (typeof COLORS)[number];

export const KINDS = ["point", "vector", "curve", "level", "surface", "field", "label"] as const;
export type ObjKind = (typeof KINDS)[number];

/** The geometry of each kind of object. Which variables each may use is in VARS. */
export type Shape =
  | { kind: "point"; at: Vec }
  /** An arrow from `from`, `vec` long. */
  | { kind: "vector"; from: Vec; vec: Vec }
  /** r(t) for t over `t`. */
  | { kind: "curve"; r: Vec; t: Range }
  /** The curve g(x, y) = value (a contour, a boundary), traced over the scene's floor and drawn at height z (which may use x and y). */
  | { kind: "level"; g: Num; value: number; z?: Num }
  /** A graph z = f(x, y) over x and y ranges, or a parametric r(u, v) over u and v ranges. */
  | { kind: "surface"; z: Num; x: Range; y: Range }
  | { kind: "surface"; r: Vec; u: Range; v: Range }
  /** Arrows of F(x, y, z) on a grid over the scene's box (z fixed at `at_z` for a planar field). */
  | { kind: "field"; F: Vec; at_z?: number }
  | { kind: "label"; at: Vec; text: string };

export type Style = { color?: Color; /** A short tag beside the object, TeX between $...$. */ label?: string };
export type SceneObject = Shape & Style & { id: string };

export type Op =
  | ({ op: "add" } & SceneObject)
  /** Changes some fields of an object (its kind stays). */
  | { op: "update"; id: string; [field: string]: unknown }
  /** `all` removes every object of the tutor's. */
  | { op: "remove"; id: string }
  /** Moves the camera: to look at `look_at` from the point `from` (maths coordinates); either may be left out. */
  | { op: "camera"; look_at?: [number, number, number]; from?: [number, number, number] }
  /** Sweeps s for one object from s[0] to s[1] over `seconds`, e.g. a point running along a curve. */
  | { op: "animate"; id: string; s: Range; seconds: number };

/** Variables each kind's expressions may use (s is always allowed: the animated value). */
// Models reach for t when something moves; where an object has no t of its own, t means s.
const VARS: Record<ObjKind, Record<string, string[]>> = {
  point: { at: ["t"] },
  vector: { from: ["t"], vec: ["x", "y", "z", "t"] },
  curve: { r: ["t"] },
  level: { g: ["x", "y"], z: ["x", "y"] },
  surface: { z: ["x", "y"], r: ["u", "v"] },
  field: { F: ["x", "y", "z"] },
  label: { at: ["t"] },
};

// ---------- expressions ----------

const FUNCTIONS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "exp", "log", "sqrt", "cbrt", "abs", "sec", "csc", "cot", "nthRoot", "log10"]);
const CONSTANTS = new Set(["pi", "e"]);

export type Fn = (scope: Record<string, number>) => number;

/**
 * An expression in the given variables as a function, or why it can't be one.
 * Only arithmetic, the usual functions, pi and e: no assignment, no other names.
 */
export function compileExpr(src: Num, vars: readonly string[]): Fn | string {
  if (typeof src === "number") return Number.isFinite(src) ? () => src : "must be a finite number";
  if (typeof src !== "string" || !src.trim()) return "must be a number or an expression";
  let node: MathNode;
  try {
    node = parse(src.replaceAll("π", "pi").replaceAll("θ", "t").replaceAll("**", "^"));
  } catch {
    return `"${src}" is not an expression`;
  }
  let bad: string | null = null;
  node.traverse((n, path, parent) => {
    if (bad) return;
    switch (n.type) {
      case "ConstantNode":
      case "OperatorNode":
      case "ParenthesisNode":
        return;
      case "FunctionNode": {
        const name = (n as unknown as { fn: { name: string } }).fn.name;
        if (!FUNCTIONS.has(name)) bad = `"${name}" is not a function here`;
        return;
      }
      case "SymbolNode": {
        const name = (n as unknown as { name: string }).name;
        // A function's own name is a SymbolNode under it.
        if (parent?.type === "FunctionNode" && path === "fn") return;
        if (!CONSTANTS.has(name) && name !== "s" && !vars.includes(name)) bad = `"${name}" can't be used here (allowed: ${[...vars, "s", "pi"].join(", ")})`;
        return;
      }
      default:
        bad = `"${src}" uses something other than arithmetic`;
    }
  });
  if (bad) return bad;
  const code = node.compile();
  return (scope) => {
    try {
      const v: unknown = code.evaluate({ ...scope });
      return typeof v === "number" ? v : NaN;
    } catch {
      return NaN;
    }
  };
}

export type VecFn = (scope: Record<string, number>) => [number, number, number];

function compileVec(v: unknown, vars: readonly string[], name: string): VecFn | string {
  if (!Array.isArray(v) || v.length !== 3) return `${name} must be three components [x, y, z]`;
  const fs: Fn[] = [];
  for (const [i, c] of v.entries()) {
    const f = compileExpr(c as Num, vars);
    if (typeof f === "string") return `${name}[${i}]: ${f}`;
    fs.push(f);
  }
  return (scope) => [fs[0]!(scope), fs[1]!(scope), fs[2]!(scope)];
}

const isRange = (r: unknown): r is Range => Array.isArray(r) && r.length === 2 && r.every((x) => typeof x === "number" && Number.isFinite(x)) && r[0] < r[1];

// ---------- the compiled object: what the description and the renderer use ----------

/** An object with its expressions turned into functions of s (and its own variables). */
export type Compiled =
  | { kind: "point"; at: (s: number) => [number, number, number] }
  | { kind: "vector"; from: (s: number) => [number, number, number]; vec: (s: number) => [number, number, number] }
  | { kind: "curve"; r: (t: number, s: number) => [number, number, number]; t: Range }
  | { kind: "level"; g: (x: number, y: number, s: number) => number; value: number; z: (x: number, y: number, s: number) => number }
  | { kind: "surface"; r: (u: number, v: number, s: number) => [number, number, number]; u: Range; v: Range }
  | { kind: "field"; F: (x: number, y: number, z: number, s: number) => [number, number, number]; at_z?: number }
  | { kind: "label"; at: (s: number) => [number, number, number]; text: string };

/** Compiles an object's shape, or says what is wrong with it. */
export function compileShape(o: Record<string, unknown>): Compiled | string {
  const kind = o.kind as ObjKind;
  if (!KINDS.includes(kind)) return `kind must be one of ${KINDS.join(", ")}`;
  const vec = (name: string) => compileVec(o[name], VARS[kind][name] ?? [], name);
  switch (kind) {
    case "point":
    case "label": {
      const at = vec("at");
      if (typeof at === "string") return at;
      if (kind === "label") {
        if (typeof o.text !== "string" || !o.text.trim()) return "a label needs text";
        return { kind, at: (s) => at({ s, t: s }), text: o.text.trim() };
      }
      return { kind, at: (s) => at({ s, t: s }) };
    }
    case "vector": {
      const from = vec("from");
      if (typeof from === "string") return from;
      const v = vec("vec");
      if (typeof v === "string") return v;
      // vec may use x, y and z: the point the arrow starts from (so "the field at its base" is easy to write).
      return {
        kind,
        from: (s) => from({ s, t: s }),
        vec: (s) => {
          const [x, y, z] = from({ s, t: s });
          return v({ x, y, z, s, t: s });
        },
      };
    }
    case "curve": {
      if (!isRange(o.t)) return "a curve needs t: [start, end]";
      const r = vec("r");
      if (typeof r === "string") return r;
      return { kind, r: (t, s) => r({ t, s }), t: o.t };
    }
    case "level": {
      const g = compileExpr(o.g as Num, ["x", "y"]);
      if (typeof g === "string") return `g: ${g}`;
      if (typeof o.value !== "number" || !Number.isFinite(o.value)) return "a level curve needs value: the number g(x, y) equals on it";
      const z = compileExpr((o.z ?? 0) as Num, ["x", "y"]);
      if (typeof z === "string") return `z: ${z}`;
      return { kind, g: (x, y, s) => g({ x, y, s }), value: o.value, z: (x, y, s) => z({ x, y, s }) };
    }
    case "surface": {
      if (o.z !== undefined) {
        if (!isRange(o.x) || !isRange(o.y)) return "a graph z = f(x, y) needs x: [min, max] and y: [min, max]";
        const z = compileExpr(o.z as Num, ["x", "y"]);
        if (typeof z === "string") return `z: ${z}`;
        return { kind, r: (u, v, s) => [u, v, z({ x: u, y: v, s })], u: o.x, v: o.y };
      }
      if (!isRange(o.u) || !isRange(o.v)) return "a surface needs z (with x and y ranges), or r with u: [min, max] and v: [min, max]";
      const r = vec("r");
      if (typeof r === "string") return r;
      return { kind, r: (u, v, s) => r({ u, v, s }), u: o.u, v: o.v };
    }
    case "field": {
      const F = vec("F");
      if (typeof F === "string") return F;
      if (o.at_z !== undefined && typeof o.at_z !== "number") return "at_z must be a number";
      return { kind, F: (x, y, z, s) => F({ x, y, z, s }), at_z: o.at_z as number | undefined };
    }
  }
}

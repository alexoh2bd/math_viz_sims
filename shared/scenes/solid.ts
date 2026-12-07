// A solid region E for a triple integral, described the way it is integrated:
// three variables from outer to inner, each between bounds that may depend on
// the ones outside it. The scene draws the solid, a skewer along the innermost
// variable (where it enters and leaves gives the inner bounds), a sweep that
// builds the solid slice by slice (the outer bounds), and the small box dV of
// the coordinate system (why cylindrical has r and spherical ρ² sin φ).

import type { LessonOfKind, SceneChange } from "../lesson.ts";
import { fixed } from "../numbers.ts";
import { type Args, bounded, isNum, type KindSpec, type SceneTask, type ToolDef } from "./spec.ts";

export type Coords = "rect" | "cyl" | "sph";
export type SolidVar = "x" | "y" | "z" | "r" | "theta" | "rho" | "phi";
export type Vars = Partial<Record<SolidVar, number>>;

/** One variable between two bounds; the bounds may use the variables outside it and the lesson's parameter p. */
export type Bound = {
  v: SolidVar;
  lo: (at: Vars, p: number) => number;
  hi: (at: Vars, p: number) => number;
  /** TeX for each bound, e.g. "r^2". */
  loTex: string;
  hiTex: string;
  /** What each bound is in the scene, e.g. "the bowl", "the water's surface". */
  loName?: string;
  hiName?: string;
};

/** Something drawn for context that isn't part of the solid: the bowl that holds the water. */
export type Prop = {
  /** A point on the prop for (a, b) in [0, 1]². */
  at: (a: number, b: number) => [number, number, number];
  color: number;
  opacity: number;
};

export type SolidScene = {
  kind: "solid";
  coords: Coords;
  /** Outer to inner. */
  order: [Bound, Bound, Bound];
  /** One quantity the learner can change, such as the water level. */
  param?: { name: string; tex: string; value: number; range: [number, number]; angle?: boolean };
  /** How far each variable's slider goes, so the skewer can also miss the solid. */
  ranges: Partial<Record<SolidVar, [number, number]>>;
  /** Where the skewer starts. */
  skewer: Vars;
  /** Colours: where the skewer enters, where it leaves, the sides, and the cut face. */
  palette: { enter: number; exit: number; side: number; cut: number };
  props?: Prop[];
  /** Half-width of the drawn floor. */
  extent: number;
};

export const SOLID_LAYERS = ["solid", "shadow", "skewer", "sheet", "element", "props"] as const;
export type SolidLayer = (typeof SOLID_LAYERS)[number];
export type SolidTool = "skewer" | "sweep" | "param";
export const SOLID_TARGETS = ["solid", "enter", "exit", "side", "skewer", "sheet", "element", "shadow"] as const;
export type SolidTarget = (typeof SOLID_TARGETS)[number];
export const SOLID_READOUTS = ["volume", "skewer", "swept", "element", "param"] as const;
export type SolidReadout = (typeof SOLID_READOUTS)[number];

export type SolidState = {
  /** Where the skewer is: the outer and middle variables. */
  u: number;
  v: number;
  /** How much of the outer variable's range is built, 0 to 1. */
  built: number;
  p: number;
  /** Where the skewer enters and leaves along the inner variable, or null when it misses the solid. */
  hit: { lo: number; hi: number } | null;
};

export type SolidChange =
  | { kind: "skewer"; u: number; v: number; hit: { lo: number; hi: number } | null }
  | { kind: "sweep"; built: number; u: number }
  | { kind: "param"; value: number; volume: number };

export type SolidAction =
  | { type: "setSkewer"; u?: number; v?: number }
  | { type: "setSweep"; value: number }
  | { type: "setParam"; value: number };

export type SolidKind = {
  layer: SolidLayer;
  tool: SolidTool;
  target: SolidTarget;
  labelled: never;
  readout: SolidReadout;
  action: SolidAction;
  state: SolidState;
  change: SolidChange;
  scene: SolidScene;
};

// ---------- the maths ----------

export const VAR_TEX: Record<SolidVar, string> = { x: "x", y: "y", z: "z", r: "r", theta: "\\theta", rho: "\\rho", phi: "\\phi" };
export const VAR_TEXT: Record<SolidVar, string> = { x: "x", y: "y", z: "z", r: "r", theta: "θ", rho: "ρ", phi: "φ" };
/** Angles are shown in degrees on sliders and readouts. */
export const isAngle = (v: SolidVar) => v === "theta" || v === "phi";

/** The point (x, y, z) for values of the coordinate system's variables. */
export function toXYZ(coords: Coords, at: Vars): [number, number, number] {
  switch (coords) {
    case "rect":
      return [at.x ?? 0, at.y ?? 0, at.z ?? 0];
    case "cyl": {
      const r = at.r ?? 0, t = at.theta ?? 0;
      return [r * Math.cos(t), r * Math.sin(t), at.z ?? 0];
    }
    case "sph": {
      const rho = at.rho ?? 0, p = at.phi ?? 0, t = at.theta ?? 0;
      return [rho * Math.sin(p) * Math.cos(t), rho * Math.sin(p) * Math.sin(t), rho * Math.cos(p)];
    }
  }
}

/** The volume factor of the coordinate system: dV = J du dv dw. */
export function jacobian(coords: Coords, at: Vars): number {
  switch (coords) {
    case "rect":
      return 1;
    case "cyl":
      return Math.abs(at.r ?? 0);
    case "sph":
      return (at.rho ?? 0) ** 2 * Math.abs(Math.sin(at.phi ?? 0));
  }
}

/** TeX for the edges of the small box dV, in the order of the variables. */
export function edgeTex(coords: Coords, v: SolidVar): string {
  if (coords === "cyl" && v === "theta") return "r\\,d\\theta";
  if (coords === "sph" && v === "phi") return "\\rho\\,d\\phi";
  if (coords === "sph" && v === "theta") return "\\rho\\sin\\phi\\,d\\theta";
  return `d${VAR_TEX[v]}`;
}

export const JACOBIAN_TEX: Record<Coords, string> = { rect: "dx\\,dy\\,dz", cyl: "r\\,dz\\,dr\\,d\\theta", sph: "\\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta" };

/** The inner variable's bounds at (u, v), or null where (u, v) is outside the solid. */
export function skewerHit(s: SolidScene, u: number, v: number, p: number): { lo: number; hi: number } | null {
  const [U, V, W] = s.order;
  if (u < U.lo({}, p) - 1e-9 || u > U.hi({}, p) + 1e-9) return null;
  const at: Vars = { [U.v]: u };
  if (v < V.lo(at, p) - 1e-9 || v > V.hi(at, p) + 1e-9) return null;
  at[V.v] = v;
  const lo = W.lo(at, p), hi = W.hi(at, p);
  return hi >= lo ? { lo, hi } : null;
}

/** ∭ dV over the solid, for u up to `upTo` of its range, by the midpoint rule in the solid's own coordinates. */
export function solidVolume(s: SolidScene, p: number, upTo = 1, n = 48): number {
  const [U, V, W] = s.order;
  const u0 = U.lo({}, p), u1 = u0 + (U.hi({}, p) - u0) * upTo;
  const du = (u1 - u0) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const at: Vars = { [U.v]: u0 + (i + 0.5) * du };
    const v0 = V.lo(at, p), v1 = V.hi(at, p), dv = (v1 - v0) / n;
    for (let j = 0; j < n; j++) {
      at[V.v] = v0 + (j + 0.5) * dv;
      const w0 = W.lo(at, p), w1 = W.hi(at, p), dw = (w1 - w0) / n;
      if (dw <= 0) continue;
      for (let k = 0; k < n; k++) {
        at[W.v] = w0 + (k + 0.5) * dw;
        sum += jacobian(s.coords, at) * du * dv * dw;
      }
    }
  }
  return sum;
}

/** A variable's slider range: the lesson's, or its bounds where they don't depend on anything. */
export function varRange(s: SolidScene, v: SolidVar, p: number): [number, number] {
  const given = s.ranges[v];
  if (given) return given;
  const b = s.order.find((o) => o.v === v)!;
  return [b.lo({}, p), b.hi({}, p)];
}

/** A value of a variable as shown: angles in degrees. */
export const show = (v: SolidVar, value: number) => (isAngle(v) ? `${((value * 180) / Math.PI).toFixed(0)}°` : value.toFixed(2));

// ---------- the spec ----------

type SolidLesson = LessonOfKind<"solid">;

export const SOLID_TASKS = ["skewer", "sweep", "param"] as const;
const TASK_TOOL = { skewer: "skewer", sweep: "sweep", param: "param" } as const;
const TASK_LAYERS: Record<string, SolidLayer[]> = { skewer: ["skewer"], sweep: ["solid", "sheet"], param: ["solid"] };

export function checkSolidTask(task: SceneTask, change: SceneChange): string | null {
  const c = change as SolidChange;
  const within = (v: number) => v >= task.min - 1e-9 && v <= task.max + 1e-9;
  switch (task.kind) {
    case "skewer":
      return c.kind === "skewer" && within(c.v)
        ? c.hit ? `Moved the skewer; it enters at ${c.hit.lo.toFixed(2)} and leaves at ${c.hit.hi.toFixed(2)}` : "Moved the skewer outside the solid; it misses"
        : null;
    case "sweep":
      return c.kind === "sweep" && within(c.built) ? `Swept ${(c.built * 100).toFixed(0)}% of the way round` : null;
    case "param":
      return c.kind === "param" && within(c.value) ? `Set it to ${c.value.toFixed(2)}; the volume is ${c.volume.toFixed(3)}` : null;
    default:
      return null;
  }
}

export const solidSpec: KindSpec<"solid"> = {
  layers: SOLID_LAYERS,
  targets: {
    solid: "the whole solid",
    enter: "the surface where the skewer enters (the inner variable's lower bound)",
    exit: "the surface where the skewer leaves (the inner variable's upper bound)",
    side: "the side surfaces (the middle variable's bounds)",
    skewer: "the skewer",
    sheet: "the slice swept out by the skewer",
    element: "the small box dV",
    shadow: "the solid's shadow on the xy-plane",
  },
  readouts: SOLID_READOUTS,
  context(l) {
    const s = l.scene;
    const [U, V, W] = s.order;
    const names = { rect: "rectangular", cyl: "cylindrical", sph: "spherical" }[s.coords];
    const b = (o: Bound) => `$${o.loTex} \\le ${VAR_TEX[o.v]} \\le ${o.hiTex}$${o.loName || o.hiName ? ` (from ${o.loName ?? "the lower bound"} to ${o.hiName ?? "the upper bound"})` : ""}`;
    return (
      `The solid E is drawn in ${names} coordinates, integrated in the order d${VAR_TEXT[W.v]} d${VAR_TEXT[V.v]} d${VAR_TEXT[U.v]}: ${b(U)}, ${b(V)}, ${b(W)}.\n` +
      `The skewer runs along ${VAR_TEXT[W.v]} at the learner's ${VAR_TEXT[U.v]} and ${VAR_TEXT[V.v]}; where it enters and leaves gives the inner bounds. ` +
      `The sweep builds the solid as ${VAR_TEXT[U.v]} grows. The small box has volume $${JACOBIAN_TEX[s.coords]}$.` +
      (s.param ? `\nThe learner can change $${s.param.tex}$, ${s.param.name}, from ${s.param.range.join(" to ")}.` : "") +
      "\nThe tutor tools take angles in radians; the learner sees degrees."
    );
  },
  box: (l) => ({ x: [-l.scene.extent, l.scene.extent], y: [-l.scene.extent, l.scene.extent], z: [-1, 2 * l.scene.extent] }),
  tools(l) {
    const [U, V] = l.scene.order;
    const tools: ToolDef[] = [
      { name: "set_skewer", description: `Move the skewer to ${VAR_TEXT[U.v]} = u, ${VAR_TEXT[V.v]} = v (angles in radians). Either may be left out.`, properties: { u: { type: "number" }, v: { type: "number" } }, required: [] },
      { name: "set_sweep", description: `Build the solid up to a fraction (0 to 1) of ${VAR_TEXT[U.v]}'s range, showing the slice at the edge.`, properties: { value: { type: "number" } } },
    ];
    if (l.scene.param) tools.push({ name: "set_param", description: `Set ${l.scene.param.name}.`, properties: { value: { type: "number" } } });
    return tools;
  },
  toAction(l, name, a) {
    const s = l.scene;
    if (name === "set_skewer") {
      if (a.u === undefined && a.v === undefined) return "give u, v or both";
      if ((a.u !== undefined && !isNum(a.u)) || (a.v !== undefined && !isNum(a.v))) return "u and v must be numbers";
      return { type: "setSkewer", u: a.u as number | undefined, v: a.v as number | undefined };
    }
    if (name === "set_sweep") return isNum(a.value) && a.value >= 0 && a.value <= 1 ? { type: "setSweep", value: a.value } : "value must be between 0 and 1";
    if (name === "set_param") {
      if (!s.param) return "this lesson has nothing to set";
      const [lo, hi] = s.param.range;
      return isNum(a.value) && a.value >= lo && a.value <= hi ? { type: "setParam", value: a.value } : `value must be between ${lo} and ${hi}`;
    }
    return undefined;
  },
  tasks: {
    kinds: SOLID_TASKS,
    describe: (l) =>
      `skewer: move the skewer so ${VAR_TEXT[l.scene.order[1].v]} is between min and max (radians for an angle). ` +
      "sweep: build the solid to between min and max of the way (0 to 1). " +
      (l.scene.param ? `param: set ${l.scene.param.name} to between min and max.` : ""),
    parse(l, kind, prompt, a: Args): SceneTask | string {
      const s = l.scene;
      if (kind === "skewer") return bounded(prompt, kind, a, varRange(s, s.order[1].v, s.param?.value ?? 0));
      if (kind === "sweep") return bounded(prompt, kind, a, [0, 1]);
      if (!s.param) return "this lesson has nothing to set";
      return bounded(prompt, kind, a, s.param.range);
    },
    check: checkSolidTask,
    tool: (kind) => TASK_TOOL[kind as keyof typeof TASK_TOOL],
    layers: (kind) => TASK_LAYERS[kind] ?? [],
  },
  hands: (l) => `slide the skewer${l.scene.order[2].v === "z" ? " (or click the floor to place it)" : ""}, sweep the solid out, ${l.scene.param ? `change ${l.scene.param.name}` : "turn the view"} (the scene below says what they can do now)`,
  pointing: (l) => `Coordinates are x, y on the floor and z up, each within ±${l.scene.extent} (z up to ${2 * l.scene.extent}). The tools' angles are radians.`,
  examples: [
    ["Follow this one [[highlight skewer]].", "The skewer goes in through one surface and out through another. Which surface does it leave through?"],
    ["Watch it build [[set_sweep 0.5]].", "Half the solid so far. What does each slice look like as it grows?"],
  ],
  describeChange(change) {
    const c = change as SolidChange;
    switch (c.kind) {
      case "skewer":
        return `Moved the skewer to (${fixed(c.u, 2)}, ${fixed(c.v, 2)}); ${c.hit ? `it enters at ${fixed(c.hit.lo, 2)} and leaves at ${fixed(c.hit.hi, 2)}` : "it misses the solid"}`;
      case "sweep":
        return `Swept the solid out to ${Math.round(c.built * 100)}% of the way`;
      case "param":
        return `Set the parameter to ${fixed(c.value, 3)}; the volume is ${fixed(c.volume, 3)}`;
    }
  },
  settles: (c) => c.kind === "skewer" || c.kind === "sweep" || c.kind === "param",
};

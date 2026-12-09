// A vector field in space, F(x, y, z), with what chapter 16 puts in it:
// parametric surfaces with their normals (flux, area), a closed curve
// (circulation), a probe with a paddle wheel (curl) and a puff of air carried
// along by the flow (divergence). Everything the scene shows is computed here,
// so the lesson's answers can be tested against it.

import type { LessonOfKind, SceneChange } from "../lesson.ts";
import { fixed } from "../numbers.ts";
import { type Args, bounded, isNum, type KindSpec, type SceneTask, type ToolDef } from "./spec.ts";

export type Vec3 = [number, number, number];

/** A piece of surface r(u, v) over a rectangle of parameters. `p` is the lesson's parameter, if it has one. */
export type Patch = {
  name: string;
  r: (u: number, v: number, p: number) => Vec3;
  u: [number, number];
  v: [number, number];
  /** TeX names of the parameters, e.g. "r" and "\\theta". */
  uTex: string;
  vTex: string;
  /** +1 when the surface starts oriented along r_u × r_v, −1 for the opposite. */
  orient: 1 | -1;
  color: number;
};

export type FlowScene = {
  kind: "flow";
  /** The field, and how it is written. A lesson about surfaces alone may leave it out. */
  F?: (x: number, y: number, z: number) => Vec3;
  Ftex?: string;
  /** Which field the flux readout adds up through the surface: F itself, or curl F (Stokes' theorem). */
  fluxOf: "F" | "curl";
  patches: Patch[];
  /** A closed curve c(t), t from 0 to 2π, and its name. */
  curve?: { c: (t: number, p: number) => Vec3; name: string };
  param?: { name: string; tex: string; value: number; range: [number, number] };
  probe: Vec3;
  /** Where the probe and the field's arrows can go: a box of half-width extent, z from zRange. */
  extent: number;
  zRange: [number, number];
  /** How the field's arrows are scaled. */
  arrowScale: number;
  /**
   * The real place behind the maths, for the World ↔ Math dial: wind through a
   * meadow, the curve as a wire hoop with a bead on it, the surface as a soap
   * film, the paddle wheel as a pinwheel. `tags` names things in both worlds,
   * the place's words first, the maths (TeX) second.
   */
  world?: { start?: number; place: string; pole?: boolean; tags?: Partial<Record<FlowLayer, [string, string]>> };
};

export const FLOW_LAYERS = ["field", "surface", "grid", "normals", "curve", "bead", "probe", "wheel", "puff", "element"] as const;
export type FlowLayer = (typeof FLOW_LAYERS)[number];
export type FlowTool = "probe" | "axis" | "puff" | "flip" | "point" | "param" | "bead";
export const FLOW_TARGETS = ["field", "surface", "grid", "normals", "curve", "bead", "probe", "wheel", "puff", "element"] as const;
export type FlowTarget = (typeof FLOW_TARGETS)[number];
export const FLOW_READOUTS = ["F", "div", "curl", "spin", "puff", "flux", "circulation", "lap", "area", "point", "partials", "cross", "param"] as const;
export type FlowReadout = (typeof FLOW_READOUTS)[number];

export type FlowState = {
  probe: Vec3;
  /** The paddle wheel's axis, a unit vector. */
  axis: Vec3;
  /** The surface's orientation is the opposite of the one it started with. */
  flipped: boolean;
  p: number;
  /** Where the surface point is, in the first patch's parameters. */
  u: number;
  v: number;
  /** How much the last puff of air grew: its volume now over its volume at the start. */
  puff: number;
  /** Where the bead is on the curve, as the curve's parameter t (0 to 2π). */
  bead?: number;
};

export type FlowChange =
  | { kind: "probe"; x: number; y: number; z: number; div: number }
  | { kind: "axis"; spin: number; degreesFromCurl: number }
  | { kind: "puff"; ratio: number }
  | { kind: "flip"; flipped: boolean; flux: number }
  | { kind: "point"; u: number; v: number }
  | { kind: "param"; value: number; flux: number; circulation: number }
  /** The learner slid the bead to t; push is F · T there, the wind's push along the curve. */
  | { kind: "bead"; t: number; push: number }
  /** The bead went once round; circulation is what the wind's push added up to. */
  | { kind: "lap"; circulation: number };

export type FlowAction =
  | { type: "setProbe"; x?: number; y?: number; z?: number }
  | { type: "setAxis"; az: number; tilt: number }
  | { type: "setFlip"; flipped: boolean }
  | { type: "setSurfacePoint"; u?: number; v?: number }
  | { type: "setParam"; value: number }
  | { type: "releasePuff" }
  | { type: "lap" };

export type FlowKind = {
  layer: FlowLayer;
  tool: FlowTool;
  target: FlowTarget;
  labelled: never;
  readout: FlowReadout;
  action: FlowAction;
  state: FlowState;
  change: FlowChange;
  scene: FlowScene;
};

// ---------- vectors ----------

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => {
  const n = norm(a);
  return n > 1e-12 ? scale(a, 1 / n) : [0, 0, 1];
};

/** The axis for an azimuth (from the x-axis, in the xy-plane) and a tilt (from the z-axis), in radians. */
export const axisFrom = (az: number, tilt: number): Vec3 => [Math.sin(tilt) * Math.cos(az), Math.sin(tilt) * Math.sin(az), Math.cos(tilt)];
export const angleBetween = (a: Vec3, b: Vec3) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;

// ---------- the calculus ----------

const H = 1e-4;
const ZERO: Vec3 = [0, 0, 0];

export const field = (s: FlowScene, at: Vec3): Vec3 => (s.F ? s.F(...at) : ZERO);

/** div F = ∂P/∂x + ∂Q/∂y + ∂R/∂z, by central differences. */
export function divergence(s: FlowScene, [x, y, z]: Vec3): number {
  if (!s.F) return 0;
  const F = s.F;
  return (F(x + H, y, z)[0] - F(x - H, y, z)[0] + F(x, y + H, z)[1] - F(x, y - H, z)[1] + F(x, y, z + H)[2] - F(x, y, z - H)[2]) / (2 * H);
}

/** curl F = ⟨R_y − Q_z, P_z − R_x, Q_x − P_y⟩, by central differences. */
export function curl(s: FlowScene, [x, y, z]: Vec3): Vec3 {
  if (!s.F) return ZERO;
  const F = s.F;
  const dx = sub(F(x + H, y, z), F(x - H, y, z)), dy = sub(F(x, y + H, z), F(x, y - H, z)), dz = sub(F(x, y, z + H), F(x, y, z - H));
  return scale([dy[2] - dz[1], dz[0] - dx[2], dx[1] - dy[0]], 1 / (2 * H));
}

/** How fast a small paddle wheel with this axis spins, in radians per second: half of curl F along the axis. */
export const spin = (s: FlowScene, at: Vec3, axis: Vec3) => dot(curl(s, at), unit(axis)) / 2;

/** The partial derivatives r_u and r_v at (u, v). */
export function partials(P: Patch, u: number, v: number, p: number): [Vec3, Vec3] {
  return [scale(sub(P.r(u + H, v, p), P.r(u - H, v, p)), 1 / (2 * H)), scale(sub(P.r(u, v + H, p), P.r(u, v - H, p)), 1 / (2 * H))];
}

/** The surface's normal r_u × r_v at (u, v), turned the way the surface is oriented. */
export function normal(P: Patch, u: number, v: number, p: number, flipped: boolean): Vec3 {
  const [ru, rv] = partials(P, u, v, p);
  return scale(cross(ru, rv), P.orient * (flipped ? -1 : 1));
}

/** ∬ G · dS over the patches (G being F or curl F), by the midpoint rule. */
export function flux(s: FlowScene, p: number, flipped: boolean, n = 64): number {
  const G = s.fluxOf === "curl" ? (at: Vec3) => curl(s, at) : (at: Vec3) => field(s, at);
  let sum = 0;
  for (const P of s.patches) {
    const du = (P.u[1] - P.u[0]) / n, dv = (P.v[1] - P.v[0]) / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const u = P.u[0] + (i + 0.5) * du, v = P.v[0] + (j + 0.5) * dv;
      sum += dot(G(P.r(u, v, p)), normal(P, u, v, p, flipped)) * du * dv;
    }
  }
  return sum;
}

/** The patches' total area, ∬ |r_u × r_v| du dv. */
export function area(s: FlowScene, p: number, n = 64): number {
  let sum = 0;
  for (const P of s.patches) {
    const du = (P.u[1] - P.u[0]) / n, dv = (P.v[1] - P.v[0]) / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const [ru, rv] = partials(P, P.u[0] + (i + 0.5) * du, P.v[0] + (j + 0.5) * dv, p);
      sum += norm(cross(ru, rv)) * du * dv;
    }
  }
  return sum;
}

/** ∮ F · dr round the curve, in the direction t increases. */
export function circulation(s: FlowScene, p: number, n = 1000): number {
  if (!s.curve) return 0;
  const c = s.curve.c;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t0 = (2 * Math.PI * i) / n, t1 = (2 * Math.PI * (i + 1)) / n;
    const a = c(t0, p), b = c(t1, p);
    sum += dot(field(s, c((t0 + t1) / 2, p)), sub(b, a));
  }
  return sum;
}

/** The field's push along the curve at t: F · T, with T the unit tangent in the direction the curve goes. */
export function pushAlong(s: FlowScene, t: number, p: number): number {
  if (!s.curve) return 0;
  const a = s.curve.c(t - 1e-4, p), b = s.curve.c(t + 1e-4, p);
  return dot(field(s, s.curve.c(t, p)), unit(sub(b, a)));
}

/** Where a bit of air at `at` is after `t` seconds of the flow (Runge-Kutta, fixed steps). */
export function carry(s: FlowScene, at: Vec3, t: number, steps = 24): Vec3 {
  let x = at;
  const h = t / steps;
  for (let i = 0; i < steps; i++) {
    const k1 = field(s, x), k2 = field(s, add(x, scale(k1, h / 2))), k3 = field(s, add(x, scale(k2, h / 2))), k4 = field(s, add(x, scale(k3, h)));
    x = add(x, scale(add(add(k1, scale(k2, 2)), add(scale(k3, 2), k4)), h / 6));
  }
  return x;
}

/** The volume inside a closed triangle mesh (its triangles facing out), by the divergence theorem. */
export function meshVolume(points: Vec3[], triangles: [number, number, number][]): number {
  let v = 0;
  for (const [a, b, c] of triangles) v += dot(points[a]!, cross(points[b]!, points[c]!)) / 6;
  return v;
}

/** A small sphere of air, as points and outward-facing triangles. */
export function puffMesh(center: Vec3, radius: number, nLat = 10, nLon = 16): { points: Vec3[]; triangles: [number, number, number][] } {
  const points: Vec3[] = [];
  for (let i = 0; i <= nLat; i++) {
    const phi = (Math.PI * i) / nLat;
    for (let j = 0; j < nLon; j++) {
      const th = (2 * Math.PI * j) / nLon;
      points.push(add(center, scale([Math.sin(phi) * Math.cos(th), Math.sin(phi) * Math.sin(th), Math.cos(phi)], radius)));
    }
  }
  const triangles: [number, number, number][] = [];
  const at = (i: number, j: number) => i * nLon + (j % nLon);
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) {
    // Going down in φ and round in θ, (a, c, b) faces outward.
    const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j), d = at(i + 1, j + 1);
    triangles.push([a, c, b], [b, c, d]);
  }
  return { points, triangles };
}

/** How the volume of a small puff of air at `at` changes after `t` seconds: about e^(t div F). */
export function puffRatio(s: FlowScene, at: Vec3, t: number, radius = 0.25): number {
  const m = puffMesh(at, radius);
  const v0 = meshVolume(m.points, m.triangles);
  return meshVolume(m.points.map((q) => carry(s, q, t)), m.triangles) / v0;
}

export const fmtVec = (a: Vec3, d = 2) => `⟨${a.map((x) => (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d)).join(", ")}⟩`;

// ---------- the spec ----------

type FlowLesson = LessonOfKind<"flow">;

export const FLOW_TASKS = ["spin", "point", "param", "probe"] as const;
const TASK_TOOL = { spin: "axis", point: "point", param: "param", probe: "probe" } as const;
const TASK_LAYERS: Record<string, FlowLayer[]> = { spin: ["probe", "wheel"], point: ["surface", "element"], param: ["surface"], probe: ["probe"] };

export function checkFlowTask(task: SceneTask, change: SceneChange): string | null {
  const c = change as FlowChange;
  const within = (v: number) => v >= task.min - 1e-9 && v <= task.max + 1e-9;
  switch (task.kind) {
    case "spin":
      return c.kind === "axis" && within(c.spin) ? `Turned the wheel; it spins at ${c.spin.toFixed(2)} rad/s, ${c.degreesFromCurl.toFixed(0)}° from curl F` : null;
    case "point":
      return c.kind === "point" && within(c.u) ? `Moved the point to (${c.u.toFixed(2)}, ${c.v.toFixed(2)})` : null;
    case "param":
      return c.kind === "param" && within(c.value) ? `Set it to ${c.value.toFixed(2)}; the flux is ${c.flux.toFixed(3)}` : null;
    case "probe":
      return c.kind === "probe" && within(c.z) ? `Moved the probe to (${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}), where div F is ${c.div.toFixed(2)}` : null;
    default:
      return null;
  }
}

export const flowSpec: KindSpec<"flow"> = {
  layers: FLOW_LAYERS,
  targets: {
    field: "the arrows of the vector field F",
    surface: "the surface",
    grid: "the surface's parameter grid lines",
    normals: "the surface's normal vectors (its orientation)",
    curve: "the closed curve and its direction",
    bead: "the bead on the curve, pushed along it by the field",
    probe: "the probe point",
    wheel: "the paddle wheel at the probe",
    puff: "the puff of air carried by the flow",
    element: "the small patch of surface at the point, with r_u, r_v and their cross product",
  },
  readouts: FLOW_READOUTS,
  context(l) {
    const s = l.scene;
    const lines = [
      s.F && s.Ftex ? `The vector field is $\\mathbf F = ${s.Ftex}$, drawn as arrows in the box |x|, |y| ≤ ${s.extent}, ${s.zRange.join(" ≤ z ≤ ")}.` : "There is no vector field in this scene.",
      ...s.patches.map((P) => `Surface "${P.name}": parameters $${P.uTex}$ from ${P.u.map((x) => x.toFixed(3)).join(" to ")}, $${P.vTex}$ from ${P.v.map((x) => x.toFixed(3)).join(" to ")}.`),
      s.patches.length ? `The flux readout adds up ${s.fluxOf === "curl" ? "curl F" : "F"} · dS through the surface, the way its normals point; the learner can flip them.` : "",
      s.curve ? `The closed curve is ${s.curve.name}, traversed as drawn by the arrows on it.` : "",
      "The probe is a point the learner moves; at it the paddle wheel spins at (curl F · axis)/2, and a puff of air released there is carried by the flow, its volume growing like e^(t div F).",
      s.param ? `The learner can change $${s.param.tex}$, ${s.param.name}, from ${s.param.range.join(" to ")}.` : "",
    ];
    return lines.filter(Boolean).join("\n");
  },
  box: (l) => ({ x: [-l.scene.extent, l.scene.extent], y: [-l.scene.extent, l.scene.extent], z: l.scene.zRange }),
  tools(l) {
    const s = l.scene;
    const tools: ToolDef[] = [
      { name: "set_probe", description: "Move the probe point (and its paddle wheel) to (x, y, z). Any coordinate may be left out.", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } }, required: [] },
      { name: "set_axis", description: "Turn the paddle wheel's axis: az is the angle from the x-axis in the xy-plane, tilt the angle from the z-axis, both in radians.", properties: { az: { type: "number" }, tilt: { type: "number" } } },
      { name: "release_puff", description: "Release a puff of air at the probe and let the flow carry it.", properties: {}, required: [] },
    ];
    if (s.patches.length) {
      const P = s.patches[0]!;
      tools.push(
        { name: "flip_normals", description: "Orient the surface: flipped true turns every normal the other way from how it started.", properties: { flipped: { type: "boolean" } } },
        { name: "set_point", description: `Move the point on the surface "${P.name}" to parameters u (${P.uTex}) and v (${P.vTex}).`, properties: { u: { type: "number" }, v: { type: "number" } }, required: [] },
      );
    }
    if (s.param) tools.push({ name: "set_param", description: `Set ${s.param.name}.`, properties: { value: { type: "number" } } });
    if (s.curve) tools.push({ name: "run_bead", description: "Send the bead once round the curve, the field pushing it, with the push added up as it goes: the circulation.", properties: {}, required: [] });
    return tools;
  },
  toAction(l, name, a) {
    const s = l.scene;
    if (name === "set_probe") {
      if (a.x === undefined && a.y === undefined && a.z === undefined) return "give x, y or z";
      for (const k of ["x", "y", "z"] as const) if (a[k] !== undefined && !isNum(a[k])) return `${k} must be a number`;
      return { type: "setProbe", x: a.x as number | undefined, y: a.y as number | undefined, z: a.z as number | undefined };
    }
    if (name === "set_axis") return isNum(a.az) && isNum(a.tilt) ? { type: "setAxis", az: a.az, tilt: a.tilt } : "az and tilt must be numbers";
    if (name === "release_puff") return s.F ? { type: "releasePuff" } : "there is no flow to carry it";
    if (name === "flip_normals") return typeof a.flipped === "boolean" ? { type: "setFlip", flipped: a.flipped } : "flipped must be true or false";
    if (name === "set_point") {
      if (!s.patches.length) return "there is no surface";
      if ((a.u !== undefined && !isNum(a.u)) || (a.v !== undefined && !isNum(a.v))) return "u and v must be numbers";
      return { type: "setSurfacePoint", u: a.u as number | undefined, v: a.v as number | undefined };
    }
    if (name === "run_bead") return s.curve ? { type: "lap" } : "there is no curve";
    if (name === "set_param") {
      if (!s.param) return "this lesson has nothing to set";
      const [lo, hi] = s.param.range;
      return isNum(a.value) && a.value >= lo && a.value <= hi ? { type: "setParam", value: a.value } : `value must be between ${lo} and ${hi}`;
    }
    return undefined;
  },
  tasks: {
    kinds: FLOW_TASKS,
    describe: (l) =>
      "spin: turn the paddle wheel so it spins between min and max (radians per second). " +
      "probe: move the probe so its z is between min and max. " +
      (l.scene.patches.length ? `point: move the surface point so ${l.scene.patches[0]!.uTex} is between min and max. ` : "") +
      (l.scene.param ? `param: set ${l.scene.param.name} to between min and max.` : ""),
    parse(l, kind, prompt, a: Args): SceneTask | string {
      const s = l.scene;
      if (kind === "spin") {
        const m = norm(curl(s, s.probe)) / 2 + 2;
        return bounded(prompt, kind, a, [-m, m]);
      }
      if (kind === "probe") return bounded(prompt, kind, a, s.zRange);
      if (kind === "point") return s.patches.length ? bounded(prompt, kind, a, s.patches[0]!.u) : "there is no surface";
      if (!s.param) return "this lesson has nothing to set";
      return bounded(prompt, kind, a, s.param.range);
    },
    check: checkFlowTask,
    tool: (kind) => TASK_TOOL[kind as keyof typeof TASK_TOOL],
    layers: (kind) => TASK_LAYERS[kind] ?? [],
  },
  hands: () => "move the probe with its sliders, turn the paddle wheel's axis, release a puff of air, flip the normals, move the point on the surface, drag the parameter (the scene below says what they can do now)",
  pointing: (l) => `Coordinates are x, y across and z up: |x|, |y| ≤ ${l.scene.extent}, ${l.scene.zRange.join(" ≤ z ≤ ")}. Angles for the wheel's axis are radians.`,
  examples: [
    ["Watch the wheel here [[set_probe 0.5 0 1]].", "The wheel turns where you put it. Which way does it spin, and what does that say about the curl?"],
    ["Look at these [[highlight normals]].", "Coral normals have the flow going through the way they point. Which way do most of them point?"],
  ],
  describeChange(change) {
    const c = change as FlowChange;
    switch (c.kind) {
      case "probe":
        return `Moved the probe to (${fixed(c.x, 2)}, ${fixed(c.y, 2)}, ${fixed(c.z, 2)}); the divergence there is ${fixed(c.div, 2)}`;
      case "axis":
        return `Turned the wheel's axis ${Math.round(c.degreesFromCurl)}° from the curl; it spins at ${fixed(c.spin, 2)}`;
      case "puff":
        return `Released a puff; its volume changed by a factor of ${fixed(c.ratio, 2)}`;
      case "flip":
        return `Flipped the normals; the flux is now ${fixed(c.flux, 3)}`;
      case "point":
        return `Moved the point on the surface to (${fixed(c.u, 2)}, ${fixed(c.v, 2)})`;
      case "param":
        return `Set the parameter to ${fixed(c.value, 2)}; flux ${fixed(c.flux, 3)}, circulation ${fixed(c.circulation, 3)}`;
      case "bead":
        return `Slid the bead to t = ${fixed(c.t, 2)}, where the push along the curve, F · T, is ${fixed(c.push, 2)}`;
      case "lap":
        return `The bead went once round; the push added up to ${fixed(c.circulation, 3)}`;
    }
  },
  settles: (c) => c.kind === "probe" || c.kind === "axis" || c.kind === "point" || c.kind === "param" || c.kind === "bead",
  world: (l) => l.scene.world?.place,
};

/** For lessons: the flow's state a scene check sees, with the field's derived numbers. */
export const flowNumbers = (s: FlowScene, st: FlowState) => ({
  flux: flux(s, st.p, st.flipped, 48),
  spin: spin(s, st.probe, st.axis),
  curl: curl(s, st.probe),
});

// A planar vector field over a disk, for circulation and Green's theorem:
// arrows, paddle wheels that spin with the curl, the curl drawn as a solid
// over the disk, rings that slice it, and a walker that adds up F · dr round C.

import type { CheckResult, LessonOfKind, SceneChange } from "../lesson.ts";
import { type Args, bounded, isNum, type KindSpec, type SceneTask } from "./spec.ts";

export type Field = {
  P: (x: number, y: number) => number;
  Q: (x: number, y: number) => number;
  /** TeX for the field, e.g. "(-y^3,\\ x^3)". */
  tex: string;
};

export type FieldScene = {
  kind: "field";
  field: Field;
  region: { radius: number; radiusRange: [number, number] };
  /** Curl is drawn as height × this. */
  heightScale: number;
  /** Half-width of the drawn plane. */
  extent: number;
};

export const FIELD_LAYERS = ["arrows", "region", "boundary", "wheels", "solid", "rings", "walker"] as const;
export type FieldLayer = (typeof FIELD_LAYERS)[number];
export type FieldTool = "probe" | "radius" | "rings" | "walk";
export const FIELD_TARGETS = ["region", "boundary", "solid", "rim"] as const;
export type FieldTarget = (typeof FIELD_TARGETS)[number];
export const FIELD_READOUTS = ["circulation", "volume"] as const;
export type FieldReadout = (typeof FIELD_READOUTS)[number];

export type FieldState = {
  radius: number;
  probes: { x: number; y: number; curl: number }[];
  rings: number;
  walk: { progress: number; laps: number };
};

export type FieldChange =
  | { kind: "probe"; x: number; y: number; curl: number }
  | { kind: "radius"; value: number }
  | { kind: "rings"; value: number }
  | { kind: "walk_start" }
  | { kind: "walk_done"; circulation: number };

export type FieldKind = {
  layer: FieldLayer;
  tool: FieldTool;
  target: FieldTarget;
  readout: FieldReadout;
  action: { type: "setRadius"; value: number };
  state: FieldState;
  change: FieldChange;
  scene: FieldScene;
};

type FieldLesson = LessonOfKind<"field">;

export const FIELD_TASKS = ["wheel", "radius", "rings", "walk"] as const;

/** How far each kind of task's bound can range in a lesson. */
export function fieldTaskRange(lesson: FieldLesson, kind: string): [number, number] {
  switch (kind) {
    case "wheel":
      return [0, lesson.scene.extent * Math.SQRT2];
    case "radius":
      return lesson.scene.region.radiusRange;
    case "rings":
      return [2, 24];
    default:
      return [0, 0];
  }
}

const TASK_TOOL = { wheel: "probe", radius: "radius", rings: "rings", walk: "walk" } as const;
const TASK_LAYERS: Record<string, FieldLayer[]> = { wheel: ["wheels"], radius: [], rings: ["solid", "rings"], walk: ["walker"] };

export function checkFieldTask(task: SceneTask, change: SceneChange): string | null {
  const c = change as FieldChange;
  const within = (v: number) => v >= task.min - 1e-9 && v <= task.max + 1e-9;
  switch (task.kind) {
    case "wheel": {
      if (c.kind !== "probe") return null;
      const r = Math.hypot(c.x, c.y);
      return within(r) ? `Dropped a wheel ${r.toFixed(2)} from the centre; it spins at ${c.curl.toFixed(2)}` : null;
    }
    case "radius":
      return c.kind === "radius" && within(c.value) ? `Set the radius to ${c.value.toFixed(2)}` : null;
    case "rings":
      return c.kind === "rings" && within(c.value) ? `Sliced the solid into ${c.value} rings` : null;
    case "walk":
      return c.kind === "walk_done" ? "Walked once round C" : null;
    default:
      return null;
  }
}

export const fieldSpec: KindSpec<"field"> = {
  layers: FIELD_LAYERS,
  targets: { region: "the disk D", boundary: "the circle C", rim: "the circle C", solid: "the curl solid over D" },
  readouts: FIELD_READOUTS,
  context: (l) =>
    `The field is $\\mathbf F = ${l.scene.field.tex}$, with curl $\\partial Q/\\partial x - \\partial P/\\partial y$.\n` +
    `In the scene x and y lie on the plane and z is height; the curl solid's height is curl × ${l.scene.heightScale}.`,
  box: (l) => ({ x: [-l.scene.extent, l.scene.extent], y: [-l.scene.extent, l.scene.extent], z: [0, 10] }),
  tools: () => [{ name: "set_radius", description: "Change the radius of the circle C.", properties: { value: { type: "number" } } }],
  toAction(l, name, a: Args) {
    if (name !== "set_radius") return undefined;
    const [lo, hi] = l.scene.region.radiusRange;
    return isNum(a.value) && a.value >= lo && a.value <= hi ? { type: "setRadius", value: a.value } : `value must be between ${lo} and ${hi}`;
  },
  tasks: {
    kinds: FIELD_TASKS,
    describe: () =>
      "wheel: drop a paddle wheel whose distance from the centre is between min and max. " +
      "radius: drag the radius of C to between min and max. rings: set the number of rings to between min and max. " +
      "walk: walk once round C (no bounds). Leave out a bound to leave that side open. " +
      "A task is one action, done the first time it happens, so use the bounds to say where (a wheel at the centre: max 0.15; near the rim of the unit circle: min 0.85, max 1).",
    parse: (l, kind, prompt, a) => (kind === "walk" ? { prompt, kind, min: 0, max: 0 } : bounded(prompt, kind, a, fieldTaskRange(l, kind))),
    check: checkFieldTask,
    tool: (kind) => TASK_TOOL[kind as keyof typeof TASK_TOOL],
    layers: (kind) => TASK_LAYERS[kind] ?? [],
  },
  settles: (c) => c.kind === "radius" || c.kind === "rings",
};

/** A scene check: done once the walker has been all the way round. */
export const walkedOnce = (s: FieldState): CheckResult => ({ ok: s.walk.laps >= 1 });

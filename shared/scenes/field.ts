// A planar vector field over a disk, for circulation and Green's theorem:
// arrows, paddle wheels that spin with the curl, the curl drawn as a solid
// over the disk, rings that slice it, and a walker that adds up F · dr round C.

import type { CheckResult, LessonOfKind, SceneAction, SceneChange } from "../lesson.ts";
import { fixed } from "../numbers.ts";
import { bounded, type KindSpec, type SceneTask } from "./spec.ts";

export type Field = {
  P: (x: number, y: number) => number;
  Q: (x: number, y: number) => number;
  /** TeX for the field, e.g. "(-y^3,\\ x^3)". */
  tex: string;
};

export type FieldScene = {
  kind: "field";
  field: Field;
  /** What the curl surface looks like, as the readouts name it: "the bowl", "the dome". */
  surface: string;
  region: { radius: number; radiusRange: [number, number] };
  /** Curl is drawn as height × this. */
  heightScale: number;
  /** Half-width of the drawn plane. */
  extent: number;
  /**
   * The real place the field is, at the World end of the dial: water, with the
   * field its current. `words` names each labelled thing as it is there ("the
   * buoy rope" for C), shown with its maths name; `start` is where the dial
   * starts (0 if left out).
   */
  world?: { start?: number; words?: Partial<Record<Labelled, string>> };
};

/** Things that can be drawn in the scene and switched on or off. */
export const FIELD_LAYERS = ["arrows", "flow", "region", "boundary", "wheels", "solid", "rings", "walker", "pin", "sketch", "can"] as const;
export type FieldLayer = (typeof FIELD_LAYERS)[number];

/**
 * Things the learner can do to the scene in a step. Each one is a handle in the
 * scene itself, plus a control under it for the keyboard:
 * - probe: click the plane to drop a paddle wheel, drag a wheel to move it;
 * - radius: drag the knob on C to resize it (and the Radius slider);
 * - rings: the Rings slider;
 * - walk: drag the walker along C, or press Walk round C. Dragging it all the way round is a lap too.
 * For guesses made in the scene:
 * - pin: click the plane to put a pin there ("here");
 * - sketch: drag three handles up and down to sketch a height over the disk, at the centre, halfway out and at C;
 * - can: drag the water level in a can standing on the disk.
 */
export type FieldTool = "probe" | "radius" | "rings" | "walk" | "pin" | "sketch" | "can";

/** What a highlight makes pulse. */
export const FIELD_TARGETS = ["region", "boundary", "solid", "rim", "arrows"] as const;
export type FieldTarget = (typeof FIELD_TARGETS)[number];

/** Things in the scene that can carry a name tag. */
export const LABELLED = ["boundary", "region", "arrows", "solid"] as const;
export type Labelled = (typeof LABELLED)[number];

/**
 * Name tags for a step: what each labelled thing is called while the step is
 * on, like `{ boundary: "$C$", solid: "$z = 3r^2$" }`. Inline TeX between $...$.
 * The scene places each tag by its thing and fades it in and out with the step.
 */
export type Labels = Partial<Record<Labelled, string>>;

export const FIELD_READOUTS = ["circulation", "volume"] as const;
export type FieldReadout = (typeof FIELD_READOUTS)[number];

/**
 * The tutor's ink: marks drawn over the scene as it talks, the way a teacher
 * sketches on the board. Points are (x, y) on the plane; angles are degrees
 * counterclockwise from the positive x-axis. Ink fades once the learner acts.
 */
export type Mark =
  /** A ring on the plane: "here". */
  | { kind: "point"; at: [number, number] }
  /** The field's own arrow at a point, drawn bold from its base. */
  | { kind: "vector"; at: [number, number] }
  /** An arrow sketched on the plane from one point to another. */
  | { kind: "arrow"; from: [number, number]; to: [number, number] }
  /** A stroke along C from one angle to another, in the direction of travel. */
  | { kind: "trace"; from: number; to: number }
  /** A short label; height z defaults to the surface under it. */
  | { kind: "label"; at: [number, number, number?]; text: string }
  /** A demonstration paddle wheel that spins with the curl but isn't the learner's. */
  | { kind: "wheel"; at: [number, number] };

export type FieldAction =
  /** Puts a name tag on a thing in the scene, or changes what it says, for the rest of the step. */
  | { type: "label"; on: Labelled; text: string }
  /** Glides the radius of C to a value. */
  | { type: "setRadius"; value: number }
  | { type: "mark"; mark: Mark }
  /** Pours the volume under the curl surface into the can: its level glides to the height that holds the same volume. */
  | { type: "pour" };

export type FieldState = {
  radius: number;
  probes: { x: number; y: number; curl: number }[];
  rings: number;
  walk: { progress: number; laps: number };
  /** Where the learner's pin is, once they have put one. */
  pin?: { x: number; y: number };
  /** The learner's sketch of a height over the disk, in curl units: at the centre, halfway out, and at C. */
  sketch?: [number, number, number];
  /** The water level in the can, in curl units, and the volume it holds. */
  can?: { level: number; volume: number };
};

export type FieldChange =
  /** A wheel now at (x, y): dropped there, or dragged there `from` another spot. */
  | { kind: "probe"; x: number; y: number; curl: number; from?: [number, number] }
  | { kind: "radius"; value: number }
  | { kind: "rings"; value: number }
  | { kind: "walk_start" }
  /** The walker dragged along C: `progress` of a lap from the start, having collected `total`. */
  | { kind: "walk_to"; progress: number; total: number }
  | { kind: "walk_done"; circulation: number }
  | { kind: "pin"; x: number; y: number }
  | { kind: "sketch"; heights: [number, number, number] }
  | { kind: "can"; level: number; volume: number };

export type FieldKind = {
  layer: FieldLayer;
  tool: FieldTool;
  target: FieldTarget;
  labelled: Labelled;
  readout: FieldReadout;
  action: FieldAction;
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

/**
 * Whether a change to the scene completes the task. Returns what the learner
 * did, in words for the chat and the tutor, or null if it doesn't count.
 */
export function checkFieldTask(task: SceneTask, change: SceneChange): string | null {
  const c = change as FieldChange;
  const within = (v: number) => v >= task.min - 1e-9 && v <= task.max + 1e-9;
  switch (task.kind) {
    case "wheel": {
      if (c.kind !== "probe") return null;
      const r = Math.hypot(c.x, c.y);
      return within(r) ? `${c.from ? "Dragged a wheel" : "Dropped a wheel"} ${r.toFixed(2)} from the centre; it spins at ${fixed(c.curl, 2)}` : null;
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

/**
 * What the learner did to the scene, in words for the tutor (it reads them in
 * a line starting "(In the scene)"), or null for a change with nothing to tell.
 */
export function describeFieldChange(change: SceneChange): string | null {
  const c = change as FieldChange;
  const at = (x: number, y: number) => `(${fixed(x, 2)}, ${fixed(y, 2)})`;
  switch (c.kind) {
    case "probe":
      return `${c.from ? `Dragged a wheel from ${at(...c.from)} to` : "Dropped a wheel at"} ${at(c.x, c.y)}; it spins at ${fixed(c.curl, 2)}`;
    case "radius":
      return `Set the radius of C to ${fixed(c.value, 2)}`;
    case "rings":
      return `Sliced the solid into ${c.value} rings`;
    case "walk_to":
      return `Dragged the walker ${Math.round(c.progress * 360)}° round C from the start; running total ${fixed(c.total, 3)}`;
    case "walk_done":
      return `Walked once round C; the total is ${fixed(c.circulation, 3)}`;
    case "pin":
      return `Put a pin at ${at(c.x, c.y)}, ${fixed(Math.hypot(c.x, c.y), 2)} from the centre`;
    case "sketch":
      return `Sketched the height as ${c.heights.map((h) => fixed(h, 2)).join(", ")} at the centre, halfway out and at C`;
    case "can":
      return `Filled the can to height ${fixed(c.level, 2)}, a volume of ${fixed(c.volume, 2)}`;
    default:
      return null;
  }
}

/**
 * The shape a sketch makes, from its heights at the centre, halfway out and at the rim:
 * flat, a bowl (curving up), a cone (straight up), or a dome (highest in the middle).
 */
export function sketchShape([a, b, c]: [number, number, number], scale: number): "flat" | "bowl" | "cone" | "dome" {
  const tol = 0.08 * scale;
  if (Math.max(a, b, c) - Math.min(a, b, c) < tol) return "flat";
  if (a > c + tol || (b > a + tol && b > c + tol)) return "dome";
  return b < (a + c) / 2 - tol / 2 ? "bowl" : "cone";
}

const MAX_LABEL = 40;

/** The field's own cues: the tutor's ink on the plane, and gliding the radius. */
const FIELD_CUES: [string, string][] = [
  ["[[point x y]]", "a ring on the plane at (x, y): \"here\""],
  ["[[vector x y]]", "draws the field's arrow at (x, y) bold, from its base"],
  ["[[arrow x1 y1 x2 y2]]", "sketches an arrow on the plane from one point to another"],
  ["[[trace a b]]", "traces C from angle a to angle b in degrees (counterclockwise from the +x axis; b < a goes clockwise)"],
  ["[[label x y: text]]", "a short label (at most 40 characters) at (x, y); add a height to lift it: [[label x y z: text]]"],
  ["[[wheel x y]]", "drops a demonstration paddle wheel at (x, y); it spins with the curl there"],
  ["[[radius r]]", "glides the radius of C to r"],
];

function parseFieldCue(l: FieldLesson, name: string, args: string[], text: string): SceneAction<"field"> | string | undefined {
  const nums = args.map(Number);
  const E = l.scene.extent;
  const numbers = (n: number) => (args.length === n && nums.every(Number.isFinite) ? nums : null);
  const onPlane = (x: number, y: number) => Math.abs(x) <= E && Math.abs(y) <= E;
  const planeError = `x and y must be within ±${E}`;
  const mark = (m: Mark): SceneAction<"field"> => ({ type: "mark", mark: m });
  switch (name) {
    case "point":
    case "vector":
    case "wheel": {
      const p = numbers(2);
      if (!p) return `${name} needs x and y`;
      if (!onPlane(p[0]!, p[1]!)) return planeError;
      return mark({ kind: name, at: [p[0]!, p[1]!] });
    }
    case "arrow": {
      const p = numbers(4);
      if (!p) return "arrow needs x1 y1 x2 y2";
      if (!onPlane(p[0]!, p[1]!) || !onPlane(p[2]!, p[3]!)) return planeError;
      if (Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!) < 0.05) return "arrow is too short to see";
      return mark({ kind: "arrow", from: [p[0]!, p[1]!], to: [p[2]!, p[3]!] });
    }
    case "trace": {
      const p = numbers(2);
      if (!p) return "trace needs two angles in degrees";
      const sweep = Math.abs(p[1]! - p[0]!);
      if (sweep < 5 || sweep > 720) return "trace must sweep between 5 and 720 degrees";
      return mark({ kind: "trace", from: p[0]!, to: p[1]! });
    }
    case "label": {
      if (!text) return "label needs a text after a colon";
      if (text.length > MAX_LABEL + 20) return `label text must be at most ${MAX_LABEL} characters`;
      const p = args.length === 3 ? numbers(3) : numbers(2);
      if (!p) return "label needs x y (and an optional height) before the colon";
      if (!onPlane(p[0]!, p[1]!)) return planeError;
      if (p.length === 3 && (p[2]! < 0 || p[2]! > 10)) return "height must be between 0 and 10";
      const at: [number, number, number?] = p.length === 3 ? [p[0]!, p[1]!, p[2]!] : [p[0]!, p[1]!];
      return mark({ kind: "label", at, text: text.slice(0, MAX_LABEL) });
    }
    case "radius": {
      const p = numbers(1);
      const [lo, hi] = l.scene.region.radiusRange;
      return p && p[0]! >= lo && p[0]! <= hi ? { type: "setRadius", value: p[0]! } : `radius must be between ${lo} and ${hi}`;
    }
    default:
      return undefined;
  }
}

export const fieldSpec: KindSpec<"field"> = {
  world: (l) => `water whose current is the field, leaves and foam riding it, wooden paddle wheels, a rubber duck as the walker${l.scene.world?.words?.boundary ? `, C as ${l.scene.world.words.boundary}` : ""}`,
  layers: FIELD_LAYERS,
  targets: { region: "the disk D", boundary: "the circle C", rim: "the circle C", solid: "the curl solid over D", arrows: "the field's arrows" },
  readouts: FIELD_READOUTS,
  context: (l) =>
    `The field is $\\mathbf F = ${l.scene.field.tex}$, with curl $\\partial Q/\\partial x - \\partial P/\\partial y$.\n` +
    `In the scene x and y lie on the plane and z is height. The curl solid stands at height z = curl (the picture squashes all heights the same way to fit, which you never need to allow for: write heights as they are in the maths, so a surface z = curl sits exactly on the solid).`,
  box: (l) => ({ x: [-l.scene.extent, l.scene.extent], y: [-l.scene.extent, l.scene.extent], z: [0, 10] }),
  tools: () => [],
  toAction: () => undefined,
  cues: { guide: () => FIELD_CUES, parse: parseFieldCue },
  hands: () =>
    "drag paddle wheels, drag the knob on C to change the radius, drag the walker along C (the scene below says what they can drag now)",
  pointing: (l) =>
    `Coordinates are the maths ones: x and y on the plane, each within ±${l.scene.extent}. C is the circle centred at the origin with the radius shown below, travelled counterclockwise; angle 0 is the +x axis, 90 the +y axis.`,
  examples: [
    ["Look at this one [[vector 0.8 0]].", "That's the field at the point marked. Which way would it push you if you stood there?"],
    ["Walk with me from here [[trace 0 90]].", "Follow $C$ counterclockwise from the $x$-axis. Is the field helping you along, or fighting you?"],
  ],
  describeChange: describeFieldChange,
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
  settles: (c) => c.kind === "radius" || c.kind === "rings" || c.kind === "sketch" || c.kind === "can",
};

/** A scene check: done once the walker has been all the way round. */
export const walkedOnce = (s: FieldState): CheckResult => ({ ok: s.walk.laps >= 1 });

// A surface z = f(x, y) read as terrain: an island whose height above the sea
// is f. A hiker stands on it; walking east (x) or north (y) gives the partial
// derivatives as slopes; a heading gives the directional derivative; the
// gradient points the steepest way up; rain runs the steepest way down.

import type { LessonOfKind, SceneChange } from "../lesson.ts";
import { fixed } from "../numbers.ts";
import { type Args, isNum, type KindSpec, type SceneTask, type ToolDef } from "./spec.ts";

export type SurfaceScene = {
  kind: "surface";
  f: (x: number, y: number) => number;
  /** TeX for f(x, y), e.g. "4 - \\tfrac{x^2}{2} - y^2". */
  tex: string;
  domain: { x: [number, number]; y: [number, number] };
  /** Where the hiker starts, and the heading θ in degrees, counter-clockwise from east. */
  start: { x: number; y: number; heading: number };
  /** Draw the sea at z = 0: land below it is underwater, and rain stops at the shore. */
  sea: boolean;
  /** Heights of the contour lines. */
  contours: number[];
  /** What the units are, for the tutor, e.g. "hundreds of metres". */
  units?: string;
  /** Where the World ↔ Math dial starts: 1 the real island, 0 the bare surface (0 if left out). */
  world?: { start?: number };
};

export const SURFACE_LAYERS = ["terrain", "contours", "sea", "hiker", "east", "north", "heading", "gradient", "plane", "rain", "streams", "route"] as const;
export type SurfaceLayer = (typeof SURFACE_LAYERS)[number];
/**
 * hiker: click the map to move the hiker; heading: turn the hiker (drag its arrow, or the slider);
 * rain: click to drop rain; route: click the map to draw a straight walk from the summit down to the sea that way.
 */
export type SurfaceTool = "hiker" | "heading" | "rain" | "route";
export const SURFACE_TARGETS = ["terrain", "contours", "hiker", "east", "north", "heading", "gradient", "plane"] as const;
export type SurfaceTarget = (typeof SURFACE_TARGETS)[number];
export const SURFACE_READOUTS = ["elevation", "east", "north", "heading", "gradient"] as const;
export type SurfaceReadout = (typeof SURFACE_READOUTS)[number];

export type SurfaceState = {
  x: number;
  y: number;
  /** θ in degrees, 0 ≤ θ < 360, counter-clockwise from east. */
  heading: number;
  /** Raindrops released so far. */
  drops: number;
  /** The last walk drawn from the summit: its heading in degrees and how far it goes before it reaches the sea. */
  route?: { degrees: number; length: number };
};

export type SurfaceChange =
  | { kind: "move"; x: number; y: number; z: number }
  | { kind: "heading"; degrees: number; slope: number }
  | { kind: "rain"; x: number; y: number; toX: number; toY: number; crossings: number }
  | { kind: "route"; degrees: number; length: number; drop: number };

export type SurfaceAction =
  | { type: "setPoint"; x: number; y: number }
  | { type: "setHeading"; degrees: number }
  | { type: "rain"; x: number; y: number };

export type SurfaceKind = {
  layer: SurfaceLayer;
  tool: SurfaceTool;
  target: SurfaceTarget;
  labelled: never;
  readout: SurfaceReadout;
  action: SurfaceAction;
  state: SurfaceState;
  change: SurfaceChange;
  scene: SurfaceScene;
};

// ---------- the maths ----------

const H = 1e-4;

/** ∇f = (f_x, f_y), by central differences. */
export function gradient(s: SurfaceScene, x: number, y: number): [number, number] {
  return [(s.f(x + H, y) - s.f(x - H, y)) / (2 * H), (s.f(x, y + H) - s.f(x, y - H)) / (2 * H)];
}

/** The slope walking at heading θ (degrees): D_u f with u = (cos θ, sin θ). */
export function slopeAt(s: SurfaceScene, x: number, y: number, degrees: number): number {
  const [fx, fy] = gradient(s, x, y);
  const t = (degrees * Math.PI) / 180;
  return fx * Math.cos(t) + fy * Math.sin(t);
}

/** The heading of ∇f in degrees, in [0, 360). */
export function gradientHeading(s: SurfaceScene, x: number, y: number): number {
  const [fx, fy] = gradient(s, x, y);
  return norm360((Math.atan2(fy, fx) * 180) / Math.PI);
}

export const norm360 = (d: number) => ((d % 360) + 360) % 360;

/** The smaller angle between two headings, in degrees. */
export const angleBetween = (a: number, b: number) => {
  const d = Math.abs(norm360(a) - norm360(b));
  return Math.min(d, 360 - d);
};

export const inDomain = (s: SurfaceScene, x: number, y: number) =>
  x >= s.domain.x[0] && x <= s.domain.x[1] && y >= s.domain.y[0] && y <= s.domain.y[1];

/**
 * The path a raindrop takes from (x, y): always the steepest way down, along
 * −∇f, until the ground is flat, it reaches the sea, or it leaves the map.
 */
export function rainPath(s: SurfaceScene, x: number, y: number, step = 0.015, maxSteps = 3000): [number, number][] {
  const path: [number, number][] = [[x, y]];
  for (let i = 0; i < maxSteps; i++) {
    const [fx, fy] = gradient(s, x, y);
    const m = Math.hypot(fx, fy);
    if (m < 1e-3) break;
    // Midpoint step, so the path follows curving slopes faithfully.
    const [gx, gy] = gradient(s, x - (fx / m) * step * 0.5, y - (fy / m) * step * 0.5);
    const g = Math.hypot(gx, gy) || 1;
    x -= (gx / g) * step;
    y -= (gy / g) * step;
    if (!inDomain(s, x, y)) break;
    path.push([x, y]);
    if (s.sea && s.f(x, y) <= 0) break;
  }
  return path;
}

/** How many contour lines a path crosses. */
export function contourCrossings(s: SurfaceScene, path: [number, number][]): number {
  let n = 0;
  for (let i = 1; i < path.length; i++) {
    const a = s.f(...path[i - 1]!), b = s.f(...path[i]!);
    for (const c of s.contours) if ((a - c) * (b - c) < 0) n++;
  }
  return n;
}

// ---------- the spec ----------

type SurfaceLesson = LessonOfKind<"surface">;

export const SURFACE_TASKS = ["move", "heading", "rain"] as const;

const TASK_TOOL = { move: "hiker", heading: "heading", rain: "rain" } as const;
const TASK_LAYERS: Record<string, SurfaceLayer[]> = { move: ["hiker"], heading: ["hiker", "heading"], rain: ["rain"] };

export function checkSurfaceTask(task: SceneTask, change: SceneChange): string | null {
  const c = change as SurfaceChange;
  const near = (x: number, y: number) => task.x === undefined || task.y === undefined || Math.hypot(x - task.x, y - task.y) <= task.max + 1e-9;
  switch (task.kind) {
    case "move":
      return c.kind === "move" && near(c.x, c.y) ? `Moved the hiker to (${c.x.toFixed(2)}, ${c.y.toFixed(2)}), height ${c.z.toFixed(2)}` : null;
    case "heading": {
      if (c.kind !== "heading") return null;
      const d = norm360(c.degrees);
      const inside = task.min <= task.max ? d >= task.min - 1e-9 && d <= task.max + 1e-9 : d >= task.min || d <= task.max;
      return inside ? `Turned to θ = ${d.toFixed(0)}°; the slope ahead is ${c.slope.toFixed(2)}` : null;
    }
    case "rain":
      return c.kind === "rain" && near(c.x, c.y)
        ? `Dropped rain at (${c.x.toFixed(2)}, ${c.y.toFixed(2)}); it ran to (${c.toX.toFixed(2)}, ${c.toY.toFixed(2)}), crossing ${c.crossings} contour lines`
        : null;
    default:
      return null;
  }
}

function place(l: SurfaceLesson, a: Args): { x: number; y: number } | string | null {
  if (a.x === undefined && a.y === undefined) return null;
  if (!isNum(a.x) || !isNum(a.y)) return "x and y must both be numbers";
  if (!inDomain(l.scene, a.x, a.y)) return `x must be within ${l.scene.domain.x.join(" to ")} and y within ${l.scene.domain.y.join(" to ")}`;
  return { x: a.x, y: a.y };
}

export const surfaceSpec: KindSpec<"surface"> = {
  world: () => "a real island: grass, forest, rock, surf, a hiker figure, clouds and rain",
  layers: SURFACE_LAYERS,
  targets: {
    terrain: "the surface z = f(x, y)",
    contours: "the contour lines (the map)",
    hiker: "the hiker at (x, y, f(x, y))",
    east: "the slice walking east (y fixed) and its slope line, f_x",
    north: "the slice walking north (x fixed) and its slope line, f_y",
    heading: "the hiker's heading arrow and its slope line, the directional derivative",
    gradient: "the gradient arrow at the hiker",
    plane: "the tangent plane at the hiker",
  },
  readouts: SURFACE_READOUTS,
  context: (l) =>
    `The surface is $z = f(x, y) = ${l.scene.tex}$${l.scene.sea ? ", drawn as an island: z is height above the sea at z = 0" : ""}${l.scene.units ? `, in ${l.scene.units}` : ""}.\n` +
    `x points east and y points north. Headings θ are in degrees counter-clockwise from east, so the direction is u = (cos θ, sin θ).\n` +
    `The map covers x from ${l.scene.domain.x.join(" to ")} and y from ${l.scene.domain.y.join(" to ")}; contour lines are at heights ${l.scene.contours.join(", ")}.`,
  box: (l) => ({ x: l.scene.domain.x, y: l.scene.domain.y, z: [-1, 12] }),
  tools: (): ToolDef[] => [
    { name: "move_hiker", description: "Move the hiker to (x, y) on the map.", properties: { x: { type: "number" }, y: { type: "number" } } },
    { name: "set_heading", description: "Turn the hiker to heading θ, in degrees counter-clockwise from east.", properties: { degrees: { type: "number" } } },
    { name: "drop_rain", description: "Drop a raindrop at (x, y) and let it run downhill.", properties: { x: { type: "number" }, y: { type: "number" } } },
  ],
  toAction(l, name, a) {
    if (name === "set_heading") return isNum(a.degrees) ? { type: "setHeading", degrees: norm360(a.degrees) } : "degrees must be a number";
    if (name !== "move_hiker" && name !== "drop_rain") return undefined;
    const p = place(l, a);
    if (p === null) return "needs x and y";
    if (typeof p === "string") return p;
    return name === "move_hiker" ? { type: "setPoint", ...p } : { type: "rain", ...p };
  },
  tasks: {
    kinds: SURFACE_TASKS,
    describe: () =>
      "move: move the hiker to within max of the point (x, y). " +
      "heading: turn the hiker to a heading between min and max degrees (counter-clockwise from east; min > max wraps through 0). " +
      "rain: drop a raindrop, anywhere, or within max of (x, y) if you give them.",
    parse(l, kind, prompt, a) {
      if (kind === "heading") {
        if (!isNum(a.min) || !isNum(a.max)) return "a heading task needs min and max in degrees";
        return { prompt, kind, min: norm360(a.min), max: norm360(a.max) };
      }
      const p = place(l, a);
      if (typeof p === "string") return p;
      if (kind === "move" && !p) return "a move task needs x and y";
      const max = a.max ?? 0.3;
      if (!isNum(max) || max <= 0 || max > 3) return "max is how close, between 0 and 3";
      return p ? { prompt, kind, min: 0, max, x: p.x, y: p.y } : { prompt, kind, min: 0, max: 0 };
    },
    check: checkSurfaceTask,
    tool: (kind) => TASK_TOOL[kind as keyof typeof TASK_TOOL],
    layers: (kind) => TASK_LAYERS[kind] ?? [],
  },
  hands: () => "click the map to move the hiker, turn the heading slider, drop rain where they click (the scene below says what they can do now)",
  pointing: (l) =>
    `Coordinates are the map's: x east from ${l.scene.domain.x.join(" to ")}, y north from ${l.scene.domain.y.join(" to ")}, z height. Headings are degrees counter-clockwise from east.`,
  examples: [
    ["Look where you're standing [[highlight hiker]].", "From here, which way does the ground rise fastest?"],
    ["Watch where it runs [[drop_rain 1 -1]].", "The drop runs downhill from where you stand. Does it cross the contours at an angle, or straight across?"],
  ],
  describeChange(change) {
    const c = change as SurfaceChange;
    switch (c.kind) {
      case "move":
        return `Moved the hiker to (${fixed(c.x, 2)}, ${fixed(c.y, 2)}), height ${fixed(c.z, 2)}`;
      case "heading":
        return `Turned the heading to ${Math.round(c.degrees)}°; the slope ahead is ${fixed(c.slope, 2)}`;
      case "rain":
        return `Dropped rain at (${fixed(c.x, 2)}, ${fixed(c.y, 2)}); it ran to (${fixed(c.toX, 2)}, ${fixed(c.toY, 2)}), crossing ${c.crossings} contour${c.crossings === 1 ? "" : "s"}`;
      case "route":
        return `Drew a straight walk from the summit at heading ${Math.round(c.degrees)}°: it drops ${fixed(c.drop, 2)} over ${fixed(c.length, 2)} to the sea`;
    }
  },
  settles: (c) => c.kind === "heading",
};

/** The highest point on the map, by a coarse search then a finer one around it. */
export function summit(s: SurfaceScene): { x: number; y: number; z: number } {
  let best = { x: 0, y: 0, z: -Infinity };
  const [x0, x1] = s.domain.x, [y0, y1] = s.domain.y;
  for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) {
    const x = x0 + ((x1 - x0) * i) / 60, y = y0 + ((y1 - y0) * j) / 60, z = s.f(x, y);
    if (z > best.z) best = { x, y, z };
  }
  return best;
}

/** A straight walk from (x, y) at a heading until the ground meets the sea (or the map ends): its points, length and drop. */
export function straightWalk(s: SurfaceScene, x: number, y: number, degrees: number, step = 0.01): { path: [number, number][]; length: number; drop: number } {
  const t = (degrees * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t);
  const path: [number, number][] = [[x, y]];
  let d = 0;
  while (d < 20) {
    d += step;
    const px = x + ux * d, py = y + uy * d;
    if (!inDomain(s, px, py)) break;
    path.push([px, py]);
    if (s.sea && s.f(px, py) <= 0) break;
  }
  const [ex, ey] = path.at(-1)!;
  return { path, length: Math.hypot(ex - x, ey - y), drop: s.f(x, y) - s.f(ex, ey) };
}

/** For a lesson's scene check: the heading is within `tol` degrees of `target`. */
export const headingNear = (s: SurfaceState, target: number, tol: number) => angleBetween(s.heading, target) <= tol;


import type { Lesson, SceneChange } from "./lesson.ts";
import { fixed } from "./numbers.ts";

/** What the tutor can ask the learner to do with their own hands in the scene. */
export const TASK_KINDS = ["wheel", "radius", "rings", "walk"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/**
 * A small hands-on task the tutor sets. The lesson, not the tutor, decides
 * when it is done. Bounds: for a wheel, its distance from the centre; for
 * radius and rings, the value to land on. A walk is done after one full lap.
 */
export type SceneTask = { prompt: string; kind: TaskKind; min: number; max: number };

/** How far each kind's bound can range in a lesson. */
export function taskRange(lesson: Lesson, kind: TaskKind): [number, number] {
  switch (kind) {
    case "wheel":
      return [0, lesson.extent * Math.SQRT2];
    case "radius":
      return lesson.region.radiusRange;
    case "rings":
      return [2, 24];
    case "walk":
      return [0, 0];
  }
}

/** The tool the learner needs for a task. */
export const TASK_TOOL = { wheel: "probe", radius: "radius", rings: "rings", walk: "walk" } as const;

/**
 * Whether a change to the scene completes the task. Returns what the learner
 * did, in words for the chat and the tutor, or null if it doesn't count.
 */
export function checkTask(task: SceneTask, change: SceneChange): string | null {
  const within = (v: number) => v >= task.min - 1e-9 && v <= task.max + 1e-9;
  switch (task.kind) {
    case "wheel": {
      if (change.kind !== "probe") return null;
      const r = Math.hypot(change.x, change.y);
      return within(r) ? `${change.from ? "Dragged a wheel" : "Dropped a wheel"} ${r.toFixed(2)} from the centre; it spins at ${fixed(change.curl, 2)}` : null;
    }
    case "radius":
      return change.kind === "radius" && within(change.value) ? `Set the radius to ${change.value.toFixed(2)}` : null;
    case "rings":
      return change.kind === "rings" && within(change.value) ? `Sliced the solid into ${change.value} rings` : null;
    case "walk":
      return change.kind === "walk_done" ? "Walked once round C" : null;
  }
}

/**
 * What the learner did to the scene, in words for the tutor (it reads them in
 * a line starting "(In the scene)"), or null for a change with nothing to tell.
 */
export function describeChange(change: SceneChange): string | null {
  const at = (x: number, y: number) => `(${fixed(x, 2)}, ${fixed(y, 2)})`;
  switch (change.kind) {
    case "probe":
      return `${change.from ? `Dragged a wheel from ${at(...change.from)} to` : "Dropped a wheel at"} ${at(change.x, change.y)}; it spins at ${fixed(change.curl, 2)}`;
    case "radius":
      return `Set the radius of C to ${fixed(change.value, 2)}`;
    case "rings":
      return `Sliced the solid into ${change.value} rings`;
    case "walk_to":
      return `Dragged the walker ${Math.round(change.progress * 360)}° round C from the start; running total ${fixed(change.total, 3)}`;
    case "walk_done":
      return `Walked once round C; the total is ${fixed(change.circulation, 3)}`;
    case "walk_start":
      return null;
  }
}

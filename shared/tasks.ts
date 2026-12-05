import type { Lesson, SceneChange } from "./lesson.ts";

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
      return within(r) ? `Dropped a wheel ${r.toFixed(2)} from the centre; it spins at ${change.curl.toFixed(2)}` : null;
    }
    case "radius":
      return change.kind === "radius" && within(change.value) ? `Set the radius to ${change.value.toFixed(2)}` : null;
    case "rings":
      return change.kind === "rings" && within(change.value) ? `Sliced the solid into ${change.value} rings` : null;
    case "walk":
      return change.kind === "walk_done" ? "Walked once round C" : null;
  }
}

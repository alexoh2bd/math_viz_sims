// What each scene kind tells the rest of the app about itself: how the tutor
// points at it and moves it (scene cues), what the learner did in it, in words,
// and the hands-on tasks the tutor can set.

import type { LessonOfKind, SceneAction, SceneChange, SceneKind, SceneKinds } from "../lesson.ts";

/**
 * One of the kind's own moves of the scene, as the tutor writes it in a cue:
 * [[name a b]] gives the properties in the order listed (booleans as true or false).
 */
export type ToolDef = { name: string; description: string; properties: Record<string, object>; required?: string[] };

/**
 * A small hands-on task the tutor sets. The lesson, not the tutor, decides
 * when it is done. What min and max bound depends on the kind of task; x and
 * y, where a task uses them, are a place in the scene.
 */
export type SceneTask = { prompt: string; kind: string; min: number; max: number; x?: number; y?: number };

export type Args = Record<string, unknown>;

export type KindSpec<K extends SceneKind> = {
  /** What the World end of the World ↔ Math dial shows, for the tutor; a kind without a dial leaves it out. */
  /** The real place the World ↔ Math dial shows, in a few words; undefined for a lesson with no dial. */
  world?(lesson: LessonOfKind<K>): string | undefined;
  layers: readonly SceneKinds[K]["layer"][];
  /** Each target, described for the tutor. */
  targets: Record<SceneKinds[K]["target"], string>;
  readouts: readonly SceneKinds[K]["readout"][];
  /** For the tutor's instructions: what the scene draws and how its coordinates work. */
  context(lesson: LessonOfKind<K>): string;
  /** Where the tutor may pin an annotation. */
  box(lesson: LessonOfKind<K>): { x: [number, number]; y: [number, number]; z: [number, number] };
  /** The kind's own moves of the scene, written as cues; the common cues (highlight, view, show, hide, label) come on top. */
  tools(lesson: LessonOfKind<K>): ToolDef[];
  /** One of the kind's own moves as an action, why it was refused, or undefined if it isn't one of them. */
  toAction(lesson: LessonOfKind<K>, name: string, a: Args): SceneAction<K> | string | undefined;
  /** Cues of the kind's own that don't fit the tools' shape (ink on a plane, say): read before the common ones. */
  cues?: {
    guide(lesson: LessonOfKind<K>): [string, string][];
    /** The cue as an action, why it was refused, or undefined if it isn't one of these. */
    parse(lesson: LessonOfKind<K>, name: string, args: string[], text: string): SceneAction<K> | string | undefined;
  };
  /** What the learner can move with their own hands, for the tutor: "drag the hiker, turn the heading". */
  hands(lesson: LessonOfKind<K>): string;
  /** How coordinates in cues work in this scene, for the tutor. */
  pointing(lesson: LessonOfKind<K>): string;
  /** A reply or two that point at the scene well: what is said, then what is written. */
  examples: [string, string][];
  /** What the learner did to the scene, in words for the tutor, or null for a change with nothing to tell. */
  describeChange(change: SceneChange): string | null;
  tasks: {
    kinds: readonly string[];
    /** How to use ask_in_scene in this kind of scene. */
    describe(lesson: LessonOfKind<K>): string;
    /** The task from the tutor's arguments, or why it was refused. */
    parse(lesson: LessonOfKind<K>, kind: string, prompt: string, a: Args): SceneTask | string;
    /** What the learner did, in words, if this change completes the task; otherwise null. */
    check(task: SceneTask, change: SceneChange): string | null;
    /** The tool a task needs, and the layers it needs drawn. */
    tool(kind: string): SceneKinds[K]["tool"];
    layers(kind: string): SceneKinds[K]["layer"][];
  };
  /** A change made by dragging a slider: a task counts where the learner lets it rest, not every value on the way. */
  settles(change: SceneChange): boolean;
};

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Bounds for a task from the tutor's min and max, filled in from the allowed range and checked against it. */
export function bounded(prompt: string, kind: string, a: Args, [lo, hi]: [number, number]): SceneTask | string {
  const min = a.min ?? lo, max = a.max ?? hi;
  if (!isNum(min) || !isNum(max)) return "min and max must be numbers";
  if (min < lo || max > hi || min > max) return `bounds must satisfy ${Number(lo.toFixed(2))} <= min <= max <= ${Number(hi.toFixed(2))}`;
  return { prompt, kind, min, max };
}

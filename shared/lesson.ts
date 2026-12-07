// The lesson format. A lesson is one problem broken into steps, played in one
// kind of 3D scene. Everything the learner sees and every check that decides
// "correct" lives here, so the tutor only teaches: it never decides what is right.
//
// Each scene kind (shared/scenes/) says what can be drawn (layers), what the
// learner can do (tools), what can be pointed at (targets), the numbers it can
// show (readouts), and its own state, actions and changes.

import type { FieldKind } from "./scenes/field.ts";
import type { FlowKind } from "./scenes/flow.ts";
import type { SolidKind } from "./scenes/solid.ts";
import type { SurfaceKind } from "./scenes/surface.ts";

export type CheckResult = {
  ok: boolean;
  feedback?: string;
  /** The input isn't an answer of the right kind (a question, words, other variables): worth a conversation, not a mark. */
  unreadable?: boolean;
};

export type Answer<S = unknown> =
  | {
      kind: "choice";
      options: { id: string; label: string; feedback?: string }[];
      correct: string;
    }
  | {
      kind: "expression";
      /** Variables the learner may use, e.g. ["x", "y"] or ["r", "theta"]. */
      vars: string[];
      target: string;
      misconceptions?: { expr: string; feedback: string }[];
    }
  | {
      /** A vector typed as ⟨a, b, c⟩ (or with < > or ( )), each component an expression in `vars`. */
      kind: "vector";
      vars: string[];
      target: [string, string, string];
      misconceptions?: { expr: [string, string, string]; feedback: string }[];
    }
  | {
      kind: "number";
      target: number;
      tolerance: number;
      misconceptions?: { value: number; feedback: string }[];
    }
  | {
      kind: "scene";
      /** Runs whenever the scene changes; the step is solved when it returns ok. */
      check(s: S): CheckResult;
    };

export const VIEWS = ["default", "top", "side"] as const;
export type View = (typeof VIEWS)[number];

/** What every scene kind declares about itself. */
export type KindShape = {
  layer: string;
  tool: string;
  target: string;
  readout: string;
  /** Actions particular to the kind, on top of the common ones. */
  action: { type: string };
  /** What a scene check sees: plain data, no three.js. */
  state: unknown;
  /** Something the learner (or the lesson) just did to the scene. */
  change: { kind: string };
  /** The lesson's description of the scene: the maths it draws. */
  scene: { kind: string };
};

export interface SceneKinds {
  field: FieldKind;
  surface: SurfaceKind;
  solid: SolidKind;
  flow: FlowKind;
}
export type SceneKind = keyof SceneKinds;

/** Changes to the scene a step or the tutor can make. */
export type SceneAction<K extends SceneKind = SceneKind> =
  | { type: "showLayer"; layer: SceneKinds[K]["layer"]; on: boolean }
  | { type: "highlight"; target: SceneKinds[K]["target"] }
  | { type: "annotate"; at: [number, number, number]; text: string }
  | { type: "camera"; view: View }
  | { type: "readout"; name: SceneKinds[K]["readout"]; on: boolean }
  | SceneKinds[K]["action"];

export type SceneChange = SceneKinds[SceneKind]["change"];

export type Step<K extends SceneKind = SceneKind> = {
  id: string;
  title: string;
  /** Shown to the learner. Inline TeX between $...$. */
  prompt: string;
  /** What the tutor says aloud on entering the step: one short line; the prompt is there to read. */
  intro: string;
  /** What the learner should understand after this step (for the tutor). */
  goal: string;
  /** Ordered from gentle to strong. Never contains the answer outright. */
  hints: string[];
  /** Said once the step is solved. */
  insight: string;
  /**
   * The textbook's explanation of the idea behind the step, for a learner who
   * wants it: the definition or theorem and why it holds. Shown on request,
   * so it must not give away the step's answer. Inline TeX between $...$;
   * blank lines separate paragraphs.
   */
  explain?: string;
  layers: SceneKinds[K]["layer"][];
  tools: SceneKinds[K]["tool"][];
  answer: Answer<SceneKinds[K]["state"]>;
  onEnter?: SceneAction<K>[];
  onSolved?: SceneAction<K>[];
};

type LessonOf<K extends SceneKind> = {
  id: string;
  title: string;
  /** The subject, shown above the title. */
  topic: string;
  /** Where this sits in a standard calculus course, as a section number such as "14.6". */
  section: string;
  /** The real situation the maths describes, in one line, for the lesson list. */
  hook: string;
  /** The problem statement. Inline TeX between $...$. */
  problem: string;
  /** What the tutor says aloud before the problem: one short line. */
  intro: string;
  /** Said after the last step: the whole problem, answered. Inline TeX between $...$. */
  outro: string;
  /** What to know going in: a short recap, offered before the first step. Inline TeX; blank lines separate paragraphs. */
  background?: string;
  scene: SceneKinds[K]["scene"];
  steps: Step<K>[];
};

export type Lesson = { [K in SceneKind]: LessonOf<K> }[SceneKind];
export type LessonOfKind<K extends SceneKind> = LessonOf<K>;

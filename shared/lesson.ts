// The lesson format. A lesson is one problem broken into steps, played in one
// kind of 3D scene. Everything the learner sees and every check that decides
// "correct" lives here, so the tutor only teaches: it never decides what is right.
//
// Each scene kind (shared/scenes/) says what can be drawn (layers), what the
// learner can do (tools), what can be pointed at (targets), what can carry a
// name tag (labelled), the numbers it can show (readouts), and its own state,
// actions and changes.

import type { FieldKind } from "./scenes/field.ts";
import type { FlowKind } from "./scenes/flow.ts";
import type { SolidKind } from "./scenes/solid.ts";
import type { SurfaceKind } from "./scenes/surface.ts";

/**
 * What the lesson made of a learner's message that reads as maths but isn't the
 * step's answer. `counted`: it replied to the lesson's own question (the step's
 * prompt, its feedback or a hint), so it was marked wrong; otherwise it came
 * after the tutor's last words, and most likely answers the tutor's own question.
 * `note`: the lesson's feedback for it, when it is a known mistake.
 */
export type NotTheAnswer = { counted: boolean; note?: string };

export type CheckResult = {
  ok: boolean;
  feedback?: string;
  /** What the voice says with the feedback: a few words. Without it the voice stays quiet. */
  say?: string;
  /** The input isn't an answer of the right kind (a question, words, other variables): worth a conversation, not a mark. */
  unreadable?: boolean;
};

/** A known wrong answer. */
export type Misconception = {
  /** Said to the learner. Inline TeX between $...$. */
  feedback: string;
  /** The mistake in a teacher's words, for the dashboard: "Leaves out the $r$ in $dA$". Inline TeX between $...$. */
  mistake: string;
  /** What the voice says with the feedback: a few words. Without it the voice stays quiet. */
  say?: string;
};

export type Answer<S = unknown> =
  | {
      kind: "choice";
      /** `mistake`: what picking a wrong option says about the learner, in a teacher's words (see Misconception). */
      options: { id: string; label: string; feedback?: string; mistake?: string; say?: string }[];
      correct: string;
    }
  | {
      kind: "expression";
      /** Variables the learner may use, e.g. ["x", "y"] or ["r", "theta"]. */
      vars: string[];
      target: string;
      misconceptions?: (Misconception & { expr: string })[];
    }
  | {
      /** A vector typed as ⟨a, b, c⟩ (or with < > or ( )), each component an expression in `vars`. */
      kind: "vector";
      vars: string[];
      target: [string, string, string];
      misconceptions?: (Misconception & { expr: [string, string, string] })[];
    }
  | {
      kind: "number";
      target: number;
      tolerance: number;
      misconceptions?: (Misconception & { value: number })[];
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
  /** Things that can carry a name tag (never, for a kind without tags). */
  labelled: string;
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
  /** Pins a short note at a point (maths coordinates). */
  | { type: "annotate"; at: [number, number, number]; text: string }
  | { type: "camera"; view: View }
  | { type: "readout"; name: SceneKinds[K]["readout"]; on: boolean }
  /**
   * Turns the World ↔ Math dial, for a kind that has one: 1 is the real place
   * (water, an island, a hiker), 0 the bare maths (arrows, contours, a point),
   * and in between the one turning into the other.
   */
  | { type: "world"; value: number }
  | SceneKinds[K]["action"];

export type SceneChange = SceneKinds[SceneKind]["change"];

/**
 * A guess asked before a step starts, so that what the step shows answers it.
 * A guess is never marked right or wrong; once the step is solved, the reveal
 * for the guess made sits beside the insight.
 */
export type Prediction<K extends SceneKind = SceneKind> = {
  /** Shown to the learner. Inline TeX between $...$. */
  prompt: string;
  /** What the voice says over it: a few words. */
  say: string;
  options: { id: string; label: string; reveal: string }[];
  /** The guess made with the learner's hands in the scene; the chips stay for a guess the scene can't show. */
  scene?: ScenePick<K>;
};

/**
 * Answering a question by doing something in the scene instead of picking a
 * chip: putting a pin where, sketching a shape, filling a can. The option the
 * learner's action picks counts as if they had picked its chip.
 */
export type ScenePick<K extends SceneKind = SceneKind> = {
  /** The tools that answer it, live while the question is open. */
  tools: SceneKinds[K]["tool"][];
  /** Layers to draw while the question is open; they stay once it is answered. */
  layers?: SceneKinds[K]["layer"][];
  /** The step's layers that would get in the way while the question is open; they come back once it is answered. */
  hide?: SceneKinds[K]["layer"][];
  /** In the input, while the question is open: how to answer in the scene, in a few words. */
  how: string;
  /** The learner tries things before settling: what they do lights up a chip to lock in, instead of answering at once. */
  lockIn?: boolean;
  /** The option the learner's change picks, or null if it picks none. */
  read(s: SceneKinds[K]["state"], c: SceneKinds[K]["change"]): string | null;
};

// What the voice says is never what the chat shows: the chat explains, the
// voice reacts and steers in a few words, like a teacher talking at the board.

export type Step<K extends SceneKind = SceneKind> = {
  id: string;
  title: string;
  /** Shown to the learner. Inline TeX between $...$. */
  prompt: string;
  /** What the voice says over the prompt: a few words. */
  intro: string;
  predict?: Prediction<K>;
  /** For a choice: the option picked by what the learner does in the scene, with the step's tools. The chips stay too. */
  pick?: Omit<ScenePick<K>, "tools">;
  /** What the learner should understand after this step (for the tutor). */
  goal: string;
  /**
   * Questions a learner might ask here, in their own voice: shown as "You could
   * ask" suggestions when the question model is slow or unavailable, and as
   * examples of the register it should write in.
   */
  asks?: string[];
  /** Ordered from gentle to strong. Never contains the answer outright. */
  hints: string[];
  /** Shown once the step is solved. */
  insight: string;
  /** What the voice says as the step is solved and the scene shows why: a few words. */
  say: string;
  /**
   * What the step established, in one line that reads on its own: "The curl is $3r^2$".
   * It goes onto the board's "What we know" once the step is solved. Inline TeX between $...$.
   */
  result: string;
  /**
   * The textbook's explanation of the idea behind the step, for a learner who
   * wants it: the definition or theorem and why it holds. Shown on request,
   * so it must not give away the step's answer. Inline TeX between $...$;
   * blank lines separate paragraphs.
   */
  explain?: string;
  layers: SceneKinds[K]["layer"][];
  tools: SceneKinds[K]["tool"][];
  /** Name tags in the scene while this step is on: on what it is about, not on everything. */
  labels?: Partial<Record<SceneKinds[K]["labelled"], string>>;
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
  /** Who the lesson is for, as the tutor should picture them. */
  audience: string;
  /** What the voice says before the problem: one short line. */
  intro: string;
  /** Asked once the last step is solved: the learner explains the big idea in their own words. */
  reflect: { prompt: string; say: string };
  /** Shown at the very end: the whole problem, answered. Inline TeX between $...$. */
  outro: string;
  /** Shown with the outro: what the learner can now do, one line each. */
  recap: string[];
  /** What to know going in: a short recap, offered before the first step. Inline TeX; blank lines separate paragraphs. */
  background?: string;
  scene: SceneKinds[K]["scene"];
  steps: Step<K>[];
};

export type Lesson = { [K in SceneKind]: LessonOf<K> }[SceneKind];
export type LessonOfKind<K extends SceneKind> = LessonOf<K>;

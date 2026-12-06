// The lesson format. A lesson is one problem broken into steps. Everything the
// learner sees and every check that decides "correct" lives here, so the tutor
// only teaches: it never decides what is right.

export type Field = {
  P: (x: number, y: number) => number;
  Q: (x: number, y: number) => number;
  /** TeX for the field, e.g. "(-y^3,\\ x^3)". */
  tex: string;
};

/** Things that can be drawn in the scene and switched on or off. */
export const LAYERS = ["arrows", "region", "boundary", "wheels", "solid", "rings", "walker"] as const;
export type Layer = (typeof LAYERS)[number];

/**
 * Things the learner can do to the scene in a step. Each one is a handle in the
 * scene itself, plus a control under it for the keyboard:
 * - probe: click the plane to drop a paddle wheel, drag a wheel to move it;
 * - radius: drag the knob on C to resize it (and the Radius slider);
 * - rings: the Rings slider;
 * - walk: drag the walker along C, or press Walk round C. Dragging it all the way round is a lap too.
 */
export type Tool = "probe" | "radius" | "rings" | "walk";

/** Things in the scene that can carry a name tag. */
export const LABELLED = ["boundary", "region", "arrows", "solid"] as const;
export type Labelled = (typeof LABELLED)[number];

/**
 * Name tags for a step: what each labelled thing is called while the step is
 * on, like `{ boundary: "$C$", solid: "$z = 3r^2$" }`. Inline TeX between $...$.
 * The scene places each tag by its thing and fades it in and out with the step.
 */
export type Labels = Partial<Record<Labelled, string>>;

export type Readout = "circulation" | "volume";

export const VIEWS = ["default", "top", "side"] as const;
export type View = (typeof VIEWS)[number];

/** What a highlight makes pulse. */
export const TARGETS = ["region", "boundary", "solid", "rim", "arrows"] as const;
export type Target = (typeof TARGETS)[number];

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

/** Changes to the scene a step or the tutor can make. */
export type SceneAction =
  | { type: "showLayer"; layer: Layer; on: boolean }
  | { type: "highlight"; target: Target }
  /** Puts a name tag on a thing in the scene, or changes what it says, for the rest of the step. */
  | { type: "label"; on: Labelled; text: string }
  /** Glides the radius of C to a value. */
  | { type: "setRadius"; value: number }
  | { type: "camera"; view: View }
  | { type: "mark"; mark: Mark }
  | { type: "readout"; name: Readout; on: boolean };

/** What the scene looks like to a check: plain data, no three.js. */
export type SceneState = {
  radius: number;
  probes: { x: number; y: number; curl: number }[];
  rings: number;
  walk: { progress: number; laps: number };
};

/** Something the learner (or the lesson) just did to the scene. */
export type SceneChange =
  /** A wheel now at (x, y): dropped there, or dragged there `from` another spot. */
  | { kind: "probe"; x: number; y: number; curl: number; from?: [number, number] }
  | { kind: "radius"; value: number }
  | { kind: "rings"; value: number }
  | { kind: "walk_start" }
  /** The walker dragged along C: `progress` of a lap from the start, having collected `total`. */
  | { kind: "walk_to"; progress: number; total: number }
  | { kind: "walk_done"; circulation: number };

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

export type Answer =
  | {
      kind: "choice";
      /** `mistake`: what picking a wrong option says about the learner, in a teacher's words (see Misconception). */
      options: { id: string; label: string; feedback?: string; mistake?: string; say?: string }[];
      correct: string;
    }
  | {
      kind: "expression";
      /** Variables the learner may use. */
      vars: string[];
      target: string;
      misconceptions?: (Misconception & { expr: string })[];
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
      check: (s: SceneState) => CheckResult;
    };

/**
 * A guess asked before a step starts, so that what the step shows answers it.
 * A guess is never marked right or wrong; once the step is solved, the reveal
 * for the guess made sits beside the insight.
 */
export type Prediction = {
  /** Shown to the learner. Inline TeX between $...$. */
  prompt: string;
  /** What the voice says over it: a few words. */
  say: string;
  options: { id: string; label: string; reveal: string }[];
};

// What the voice says is never what the chat shows: the chat explains, the
// voice reacts and steers in a few words, like a teacher talking at the board.

export type Step = {
  id: string;
  title: string;
  /** Shown to the learner. Inline TeX between $...$. */
  prompt: string;
  /** What the voice says over the prompt: a few words. */
  intro: string;
  predict?: Prediction;
  /** What the learner should understand after this step (for the tutor). */
  goal: string;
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
  layers: Layer[];
  tools: Tool[];
  /** Name tags in the scene while this step is on: on what it is about, not on everything. */
  labels?: Labels;
  answer: Answer;
  onEnter?: SceneAction[];
  onSolved?: SceneAction[];
};

export type Lesson = {
  id: string;
  title: string;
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
  /** The subject, shown above the title. */
  topic: string;
  field: Field;
  /** What the curl surface looks like, as the readouts name it: "the bowl", "the dome". */
  surface: string;
  region: { radius: number; radiusRange: [number, number] };
  /** Curl is drawn as height × this. */
  heightScale: number;
  /** Half-width of the drawn plane. */
  extent: number;
  steps: Step[];
};

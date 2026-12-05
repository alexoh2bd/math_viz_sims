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

/** Things the learner can do to the scene in a step. */
export type Tool = "probe" | "radius" | "rings" | "walk";

export type Readout = "circulation" | "volume";

export const VIEWS = ["default", "top", "side"] as const;
export type View = (typeof VIEWS)[number];

/** Where a highlight or annotation points. */
export const TARGETS = ["region", "boundary", "solid", "rim"] as const;
export type Target = (typeof TARGETS)[number];

/** Changes to the scene a step (and later the tutor) can make. */
export type SceneAction =
  | { type: "showLayer"; layer: Layer; on: boolean }
  | { type: "highlight"; target: Target }
  | { type: "annotate"; at: [number, number, number]; text: string }
  | { type: "setRadius"; value: number }
  | { type: "camera"; view: View }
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
  | { kind: "probe"; x: number; y: number; curl: number }
  | { kind: "radius"; value: number }
  | { kind: "rings"; value: number }
  | { kind: "walk_start" }
  | { kind: "walk_done"; circulation: number };

export type CheckResult = {
  ok: boolean;
  feedback?: string;
  /** The input isn't an answer of the right kind (a question, words, other variables): worth a conversation, not a mark. */
  unreadable?: boolean;
};

export type Answer =
  | {
      kind: "choice";
      options: { id: string; label: string; feedback?: string }[];
      correct: string;
    }
  | {
      kind: "expression";
      /** Variables the learner may use. */
      vars: string[];
      target: string;
      misconceptions?: { expr: string; feedback: string }[];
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
      check: (s: SceneState) => CheckResult;
    };

export type Step = {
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
  layers: Layer[];
  tools: Tool[];
  answer: Answer;
  onEnter?: SceneAction[];
  onSolved?: SceneAction[];
};

export type Lesson = {
  id: string;
  title: string;
  /** The problem statement. Inline TeX between $...$. */
  problem: string;
  /** What the tutor says aloud before the problem: one short line. */
  intro: string;
  /** Said after the last step: the whole problem, answered. Inline TeX between $...$. */
  outro: string;
  /** The subject, shown above the title. */
  topic: string;
  field: Field;
  region: { radius: number; radiusRange: [number, number] };
  /** Curl is drawn as height × this. */
  heightScale: number;
  /** Half-width of the drawn plane. */
  extent: number;
  steps: Step[];
};

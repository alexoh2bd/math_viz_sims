import { LAYERS, type Layer, type Lesson, type Mark, type SceneAction, TARGETS, type Target, VIEWS, type View } from "./lesson.ts";

/**
 * Scene cues: the tutor writes [[point 0.8 0]] in the middle of a sentence, right
 * after the words it illustrates. The cue is taken out of the text, and the
 * scene acts on it as the voice reaches that spot, so pointing lands on "this".
 */

/** Every cue, as the tutor is taught it: a usage line and what it does. */
export const CUE_GUIDE: [string, string][] = [
  ["[[point x y]]", "a ring on the plane at (x, y): \"here\""],
  ["[[vector x y]]", "draws the field's arrow at (x, y) bold, from its base"],
  ["[[arrow x1 y1 x2 y2]]", "sketches an arrow on the plane from one point to another"],
  ["[[trace a b]]", "traces C from angle a to angle b in degrees (counterclockwise from the +x axis; b < a goes clockwise)"],
  ["[[label x y: text]]", "a short label (at most 40 characters) at (x, y); add a height to lift it: [[label x y z: text]]"],
  ["[[wheel x y]]", "drops a demonstration paddle wheel at (x, y); it spins with the curl there"],
  ["[[highlight what]]", `makes something pulse; what is one of ${TARGETS.join(", ")}`],
  ["[[view v]]", `turns the camera: ${VIEWS.join(", ")}`],
  ["[[show layer]] / [[hide layer]]", `layers: ${LAYERS.join(", ")}`],
  ["[[radius r]]", "glides the radius of C to r"],
];

const MAX_LABEL = 40;
/** An opening [[ with no ]] this soon after is ordinary text. */
const MAX_CUE = 120;

/** Reads one cue (the text between [[ and ]]) against the lesson. Returns the scene action, or why it was refused. */
export function parseCue(lesson: Lesson, body: string): SceneAction | string {
  const colon = body.indexOf(":");
  const head = colon >= 0 ? body.slice(0, colon) : body;
  const text = colon >= 0 ? body.slice(colon + 1).trim() : "";
  // Lenient about how numbers are written: "point (0.8, 0)" reads like "point 0.8 0".
  const [rawName = "", ...args] = head.replace(/[(),]/g, " ").trim().split(/\s+/);
  const name = rawName.toLowerCase();
  const nums = args.map(Number);
  const E = lesson.extent;

  const numbers = (n: number) => (args.length === n && nums.every(Number.isFinite) ? nums : null);
  const onPlane = (x: number, y: number) => Math.abs(x) <= E && Math.abs(y) <= E;
  const planeError = `x and y must be within ±${E}`;
  const mark = (m: Mark): SceneAction => ({ type: "mark", mark: m });
  // "show solid", or as models also write it, "show layer solid" or "view the top".
  const word = <T extends string>(list: readonly T[]) => {
    const named = args.map((x) => x.toLowerCase()).filter((x) => (list as readonly string[]).includes(x));
    return named.length === 1 && args.length <= 3 ? (named[0] as T) : null;
  };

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
    case "highlight": {
      const target = word<Target>(TARGETS);
      return target ? { type: "highlight", target } : `highlight one of ${TARGETS.join(", ")}`;
    }
    case "view": {
      const view = word<View>(VIEWS);
      return view ? { type: "camera", view } : `view must be one of ${VIEWS.join(", ")}`;
    }
    case "show":
    case "hide": {
      const layer = word<Layer>(LAYERS);
      return layer ? { type: "showLayer", layer, on: name === "show" } : `layer must be one of ${LAYERS.join(", ")}`;
    }
    case "radius": {
      const p = numbers(1);
      const [lo, hi] = lesson.region.radiusRange;
      return p && p[0]! >= lo && p[0]! <= hi ? { type: "setRadius", value: p[0]! } : `radius must be between ${lo} and ${hi}`;
    }
    default:
      return `there is no cue called "${rawName}"`;
  }
}

export type CuePiece = { text: string } | { cue: string };

/**
 * Takes cues out of streamed text. Push each piece as it arrives; it hands
 * back the text to show and the cues in between, in order. A cue split across
 * pieces is held until it closes. Taking a cue out leaves no double space.
 */
export class CueStream {
  private pending = "";
  /** Spaces at the end of the text so far, held until we know whether a cue removal makes them double up. */
  private held = "";
  private afterCue = false;
  private started = false;

  push(chunk: string): CuePiece[] {
    this.pending += chunk;
    const out: CuePiece[] = [];
    for (;;) {
      const open = this.pending.indexOf("[[");
      if (open < 0) {
        // A lone "[" at the very end may be the start of a cue.
        const keep = this.pending.endsWith("[") ? 1 : 0;
        this.text(out, this.pending.slice(0, this.pending.length - keep));
        this.pending = this.pending.slice(this.pending.length - keep);
        return out;
      }
      const close = this.pending.indexOf("]]", open + 2);
      if (close < 0) {
        this.text(out, this.pending.slice(0, open));
        this.pending = this.pending.slice(open);
        if (this.pending.length <= MAX_CUE) return out;
        // Too long to be a cue: it was just brackets.
        this.text(out, this.pending.slice(0, 2));
        this.pending = this.pending.slice(2);
        continue;
      }
      this.text(out, this.pending.slice(0, open));
      out.push({ cue: this.pending.slice(open + 2, close).trim() });
      this.afterCue = true;
      this.pending = this.pending.slice(close + 2);
    }
  }

  /** Whatever is still held back, as text. */
  flush(): CuePiece[] {
    const out: CuePiece[] = [];
    this.text(out, this.pending);
    this.pending = "";
    this.held = ""; // spaces at the very end mean nothing
    return out;
  }

  private text(out: CuePiece[], t: string) {
    if (!t) return;
    if (this.afterCue) {
      this.afterCue = false;
      // Across a removed cue: one space is enough, and none before punctuation.
      if (/^\s/.test(t) && (this.held || !this.started)) t = t.replace(/^\s+/, "");
      else if (/^[.,;:!?]/.test(t)) this.held = "";
    }
    t = this.held + t;
    this.held = "";
    const tail = /[ \t]+$/.exec(t);
    if (tail) {
      this.held = tail[0];
      t = t.slice(0, -tail[0].length);
    }
    if (!t) return;
    out.push({ text: t });
    this.started = true;
  }
}

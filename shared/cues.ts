import { type Lesson, type SceneAction, VIEWS, type View } from "./lesson.ts";
import { specFor } from "./scenes/index.ts";
import { type Args, isNum } from "./scenes/spec.ts";

/**
 * Scene cues: the tutor writes [[point 0.8 0]] in the middle of a sentence, right
 * after the words it illustrates. The cue is taken out of the text, and the
 * scene acts on it as the voice reaches that spot, so pointing lands on "this".
 *
 * Every scene has highlight, view, show, hide and label; each kind adds its own
 * (shared/scenes/): its moves of the scene, and for some, ink of its own.
 */

const MAX_LABEL = 40;
/** An opening [[ with no ]] this soon after is ordinary text. */
const MAX_CUE = 120;

/** Every cue for a lesson's scene, as the tutor is taught it: a usage line and what it does. */
export function cueGuide(lesson: Lesson): [string, string][] {
  const spec = specFor(lesson);
  const own: [string, string][] = spec.cues?.guide(lesson) ?? [];
  const ownNames = new Set(own.map(([use]) => cueName(use)));
  const box = spec.box(lesson);
  const place = spec.world?.(lesson);
  const common: [string, string][] = [
    ["[[label x y z: text]]", `pins a short label (at most ${MAX_LABEL} characters) at the point (x, y, z); x from ${box.x.join(" to ")}, y from ${box.y.join(" to ")}, z from ${box.z.join(" to ")}`],
    ["[[highlight what]]", `makes something pulse; what is one of: ${Object.entries(spec.targets as Record<string, string>).map(([t, d]) => `${t} (${d})`).join(", ")}`],
    ["[[view v]]", `turns the camera: ${VIEWS.join(", ")}`],
    ["[[show layer]] / [[hide layer]]", `layers: ${spec.layers.join(", ")}`],
    ...(place
      ? ([["[[world w]]", `turns the World ↔ Math dial: 1 shows the real place (${place}), 0 the bare maths, 0.5 both at once`]] as [string, string][])
      : []),
  ];
  const moves: [string, string][] = spec.tools(lesson).map((t) => [`[[${t.name}${Object.keys(t.properties).map((k) => ` ${k}`).join("")}]]`, t.description]);
  return [...own, ...common.filter(([use]) => !ownNames.has(cueName(use))), ...moves];
}

const cueName = (use: string) => use.slice(2).split(/[\s\]]/)[0]!;

/** Reads one cue (the text between [[ and ]]) against the lesson. Returns the scene action, or why it was refused. */
export function parseCue(lesson: Lesson, body: string): SceneAction | string {
  const spec = specFor(lesson);
  const colon = body.indexOf(":");
  const head = colon >= 0 ? body.slice(0, colon) : body;
  const text = colon >= 0 ? body.slice(colon + 1).trim() : "";
  // Lenient about how numbers are written: "point (0.8, 0)" reads like "point 0.8 0".
  const [rawName = "", ...args] = head.replace(/[(),]/g, " ").trim().split(/\s+/);
  const name = rawName.toLowerCase();

  const own = spec.cues?.parse(lesson, name, args, text) as SceneAction | string | undefined;
  if (own !== undefined) return own;

  // "show solid", or as models also write it, "show layer solid" or "view the top".
  const word = <T extends string>(list: readonly T[]) => {
    const named = args.map((x) => x.toLowerCase()).filter((x) => (list as readonly string[]).includes(x));
    return named.length === 1 && args.length <= 3 ? (named[0] as T) : null;
  };
  const targets = Object.keys(spec.targets as Record<string, string>);
  switch (name) {
    case "highlight": {
      const target = word(targets);
      return target ? ({ type: "highlight", target } as SceneAction) : `highlight one of ${targets.join(", ")}`;
    }
    case "world": {
      if (!spec.world?.(lesson)) return "this scene has no World ↔ Math dial";
      const w = Number(args[0]);
      return args.length === 1 && Number.isFinite(w) && w >= 0 && w <= 1 ? { type: "world", value: w } : "world needs one number from 0 (maths) to 1 (the real place)";
    }
    case "view": {
      const view = word<View>(VIEWS);
      return view ? { type: "camera", view } : `view must be one of ${VIEWS.join(", ")}`;
    }
    case "show":
    case "hide": {
      const layer = word(spec.layers as readonly string[]);
      return layer ? ({ type: "showLayer", layer, on: name === "show" } as SceneAction) : `layer must be one of ${spec.layers.join(", ")}`;
    }
    case "label": {
      if (!text) return "label needs a text after a colon";
      if (text.length > MAX_LABEL + 20) return `label text must be at most ${MAX_LABEL} characters`;
      const p = args.map(Number);
      if (p.length !== 3 || !p.every(Number.isFinite)) return "label needs x y z before the colon";
      const box = spec.box(lesson);
      const inside = (v: number, [lo, hi]: [number, number]) => v >= lo && v <= hi;
      if (!inside(p[0]!, box.x) || !inside(p[1]!, box.y) || !inside(p[2]!, box.z)) return `x must be within ${box.x.join(" to ")}, y within ${box.y.join(" to ")}, z within ${box.z.join(" to ")}`;
      return { type: "annotate", at: [p[0]!, p[1]!, p[2]!], text: text.slice(0, MAX_LABEL) };
    }
  }
  // One of the kind's own moves: [[move_hiker 1 -1]] gives its properties in order.
  const t = spec.tools(lesson).find((d) => d.name === name);
  if (!t) return `there is no cue called "${rawName}"`;
  const keys = Object.keys(t.properties);
  if (args.length > keys.length) return `${t.name} takes ${keys.join(", ") || "nothing"}`;
  const a: Args = {};
  for (const [i, raw] of args.entries()) {
    const kind = (t.properties[keys[i]!] as { type?: string }).type;
    const v = kind === "boolean" ? (/^(true|yes|on)$/i.test(raw) ? true : /^(false|no|off)$/i.test(raw) ? false : NaN) : Number(raw);
    if (typeof v === "number" && !isNum(v)) return `${keys[i]} must be ${kind === "boolean" ? "true or false" : "a number"}`;
    a[keys[i]!] = v;
  }
  const required = t.required ?? keys;
  const missing = required.filter((k) => a[k] === undefined);
  if (missing.length) return `${t.name} needs ${missing.join(", ")}`;
  return (spec.toAction(lesson, name, a) as SceneAction | string | undefined) ?? `there is no cue called "${rawName}"`;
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

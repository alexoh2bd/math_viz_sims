import { describe, expect, test } from "vitest";
import { CueStream, parseCue } from "./cues.ts";
import { cubicSwirl } from "./lessons/cubic-swirl.ts";

const cue = (body: string) => parseCue(cubicSwirl, body);

describe("reading a cue", () => {
  test("world turns the World ↔ Math dial, from 0 to 1", () => {
    expect(cue("world 0.5")).toEqual({ type: "world", value: 0.5 });
    expect(cue("world 1")).toEqual({ type: "world", value: 1 });
    expect(typeof cue("world 2")).toBe("string");
    expect(typeof cue("world")).toBe("string");
  });
  test("ink: points, vectors, arrows, traces, labels and demonstration wheels", () => {
    expect(cue("point 0.8 0")).toEqual({ type: "mark", mark: { kind: "point", at: [0.8, 0] } });
    expect(cue("vector -0.5 0.5")).toEqual({ type: "mark", mark: { kind: "vector", at: [-0.5, 0.5] } });
    expect(cue("arrow 0 0 1 1")).toEqual({ type: "mark", mark: { kind: "arrow", from: [0, 0], to: [1, 1] } });
    expect(cue("trace 0 90")).toEqual({ type: "mark", mark: { kind: "trace", from: 0, to: 90 } });
    expect(cue("trace 90 -30")).toEqual({ type: "mark", mark: { kind: "trace", from: 90, to: -30 } });
    expect(cue("wheel 0.2 0")).toEqual({ type: "mark", mark: { kind: "wheel", at: [0.2, 0] } });
    expect(cue("label 0.9 0: spins fastest here")).toEqual({ type: "mark", mark: { kind: "label", at: [0.9, 0], text: "spins fastest here" } });
    expect(cue("label 1 0 2.5: top of the bowl")).toEqual({ type: "mark", mark: { kind: "label", at: [1, 0, 2.5], text: "top of the bowl" } });
  });

  test("scene changes: highlight, view, layers and radius", () => {
    expect(cue("highlight arrows")).toEqual({ type: "highlight", target: "arrows" });
    expect(cue("view top")).toEqual({ type: "camera", view: "top" });
    expect(cue("show solid")).toEqual({ type: "showLayer", layer: "solid", on: true });
    expect(cue("hide arrows")).toEqual({ type: "showLayer", layer: "arrows", on: false });
    expect(cue("radius 1.5")).toEqual({ type: "setRadius", value: 1.5 });
  });

  test("forgiving about how numbers and names are written", () => {
    expect(cue("point (0.8, 0)")).toEqual(cue("point 0.8 0"));
    expect(cue("Highlight Rim")).toEqual({ type: "highlight", target: "rim" });
    expect(cue("show layer solid")).toEqual(cue("show solid"));
    expect(cue("view the top")).toEqual(cue("view top"));
  });

  test("refuses what the scene can't show, saying why", () => {
    expect(cue("point 99 0")).toMatch(/within ±/);
    expect(cue("point 1")).toMatch(/needs x and y/);
    expect(cue("arrow 0 0 0 0")).toMatch(/too short/);
    expect(cue("trace 0 1")).toMatch(/between 5 and 720/);
    expect(cue("label 0 0")).toMatch(/text after a colon/);
    expect(cue("label 0 0 99: sky")).toMatch(/height/);
    expect(cue("highlight sky")).toMatch(/one of/);
    expect(cue("radius 9")).toMatch(/between 0.4 and 2/);
    expect(cue("teleport 1 2")).toMatch(/no cue called/);
  });

  test("a long label is cut to fit", () => {
    const r = cue(`label 0 0: ${"x".repeat(50)}`);
    expect(r).toMatchObject({ mark: { text: "x".repeat(40) } });
  });
});

describe("taking cues out of streamed text", () => {
  /** Streams the pieces through and writes the result back as text, cues in <angle brackets>. */
  const stream = (...pieces: string[]) => {
    const s = new CueStream();
    const out = [...pieces.flatMap((p) => s.push(p)), ...s.flush()];
    return out.map((p) => ("text" in p ? p.text : `<${p.cue}>`)).join("");
  };

  test("a cue between words leaves a single space", () => {
    expect(stream("Look at this [[point 1 0]] arrow.")).toBe("Look at this<point 1 0> arrow.");
  });

  test("a cue before punctuation leaves no space before it", () => {
    expect(stream("Look here [[point 1 0]]. Now there [[point 0 1]]?")).toBe("Look here<point 1 0>. Now there<point 0 1>?");
  });

  test("a cue split across pieces is held until it closes", () => {
    expect(stream("Look [", "[poi", "nt 1 0", "]", "] here.")).toBe("Look<point 1 0> here.");
  });

  test("a cue at the start or the end leaves the words untouched", () => {
    expect(stream("[[view top]] From above, ", "what do you see?")).toBe("<view top>From above, what do you see?");
    expect(stream("Watch this. [[radius 2]]")).toBe("Watch this.<radius 2>");
  });

  test("brackets that never close are just text", () => {
    expect(stream("An interval [[a, b", ` and ${"so on ".repeat(30)}`)).toMatch(/^An interval \[\[a, b and so on/);
    expect(stream("The set [1, 2] stays.")).toBe("The set [1, 2] stays.");
  });

  test("text without cues comes through as written", () => {
    expect(stream("Is it $x^3$", " or $y^3$? ", "Look again.")).toBe("Is it $x^3$ or $y^3$? Look again.");
  });
});

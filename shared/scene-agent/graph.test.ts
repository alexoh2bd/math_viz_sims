import { describe, expect, test } from "vitest";
import { stokesHoop } from "../lessons/stokes-hoop.ts";
import { cubicSwirl } from "../lessons/cubic-swirl.ts";
import { contextFor } from "./context.ts";
import { SceneGraph } from "./graph.ts";
import { compileExpr, LIMITS } from "./ops.ts";
import { hoopOps } from "./presets.ts";

const hoop = (step = 0, solved: string[] = []) => new SceneGraph(contextFor(stokesHoop, step, solved));

describe("expressions", () => {
  test("arithmetic and the usual functions, in the allowed variables", () => {
    const f = compileExpr("x*z - sin(pi/2) + 2^3", ["x", "y", "z"]);
    expect(typeof f).toBe("function");
    expect((f as (s: Record<string, number>) => number)({ x: 2, z: 3 })).toBe(13);
  });
  test("refuses other names, assignment and code", () => {
    expect(compileExpr("q + 1", ["x"])).toMatch(/"q" can't be used/);
    expect(compileExpr("x = 3", ["x"])).toMatch(/other than arithmetic/);
    expect(compileExpr("import('fs')", ["x"])).toMatch(/not a function|not an expression|other than/);
    expect(compileExpr("x".repeat(LIMITS.exprLength + 1), ["x"])).toMatch(/longer/);
  });
});

describe("edit_scene ops", () => {
  test("adds a vector whose components use the point it starts from", () => {
    const g = hoop();
    const r = g.apply([{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: ["-y", "x", "x*z"], label: "$\\mathbf F$" }]);
    expect(r.errors).toEqual([]);
    expect(g.describe()).toBe('T1: vector ⟨0, 1, 0⟩ from (1, 0, 0) tagged "$\\mathbf F$"');
  });

  test("keeps the good ops and explains each bad one", () => {
    const g = hoop();
    const r = g.apply([
      { op: "add", id: "P1", kind: "point", at: [0.5, 0.5, 0] },
      { op: "add", id: "P2", kind: "point", at: [9, 0, 0] },
      { op: "add", id: "curve", kind: "point", at: [0, 0, 0] },
      { op: "add", id: "K", kind: "curve", r: ["cos(t)", "sin(t)", "w"], t: [0, 6.28] },
      { op: "update", id: "P1", at: [0, 0, 1] },
      { op: "remove", id: "nope" },
    ]);
    expect(r.applied.map((o) => o.op)).toEqual(["add", "update"]);
    expect(r.errors).toEqual([
      "op 2 (add P2): it leaves the scene: x must stay within -1.5 to 1.5",
      "op 3 (add curve): curve is a name the scene already uses; pick another id",
      'op 4 (add K): r[2]: "w" can\'t be used here (allowed: t, s, pi)',
      "op 6 (remove nope): there is no object nope",
    ]);
    expect(g.describe()).toBe("P1: point at (0, 0, 1)");
  });

  test("never draws or labels the open step's answer, but may once it is solved", () => {
    // Step 2 of the hoop asks for curl F = ⟨0, -z, 2⟩.
    const open = hoop(1, ["circulation"]);
    const r = open.apply([
      { op: "add", id: "K1", kind: "vector", from: [0, 0, 0.5], vec: ["0", "-z", "2"] },
      { op: "add", id: "K2", kind: "label", at: [0, 0, 1], text: "curl = <0, -z, 2>" },
      { op: "add", id: "K3", kind: "field", F: [0, "-z", 2] },
    ]);
    expect(r.applied).toEqual([]);
    expect(r.errors.every((e) => e.includes("give away the answer"))).toBe(true);
    const done = hoop(1, ["circulation", "curl"]);
    expect(done.apply([{ op: "add", id: "K1", kind: "vector", from: [0, 0, 0.5], vec: ["0", "-z", "2"] }]).errors).toEqual([]);
    // Step 1's answer is 2π.
    expect(hoop(0).apply([{ op: "add", id: "L", kind: "label", at: [0, 0, 1], text: "total = 2π" }]).errors[0]).toMatch(/give away/);
  });

  test("the tutor can't touch the lesson's objects", () => {
    const g = hoop();
    expect(g.apply(hoopOps, "lesson").errors).toEqual([]);
    const r = g.apply([{ op: "update", id: "S", r: [0, 0, 0] }, { op: "remove", id: "C" }, { op: "remove", id: "all" }]);
    expect(r.errors).toEqual(["op 1 (update S): S belongs to the lesson; you can't change it", "op 2 (remove C): C belongs to the lesson; you can't remove it"]);
    expect(g.count("lesson")).toBe(3);
  });

  test("limits how much the tutor can draw", () => {
    const g = hoop();
    const many = Array.from({ length: LIMITS.objects + 2 }, (_, i) => ({ op: "add", id: `P${i}`, kind: "point", at: [0, 0, 0] }));
    for (let i = 0; i < many.length; i += LIMITS.opsPerCall) g.apply(many.slice(i, i + LIMITS.opsPerCall));
    expect(g.count("tutor")).toBe(LIMITS.objects);
    expect(g.apply(many).errors[0]).toBe(`only the first ${LIMITS.opsPerCall} ops were used`);
  });

  test("camera and animate are checked against the scene", () => {
    const g = hoop();
    g.apply([{ op: "add", id: "B", kind: "point", at: ["cos(s)", "sin(s)", 0] }]);
    expect(g.apply([{ op: "animate", id: "B", s: [0, 2 * Math.PI], seconds: 3 }]).errors).toEqual([]);
    expect(g.apply([{ op: "animate", id: "B", s: [0, 1], seconds: 60 }]).errors[0]).toMatch(/seconds/);
    expect(g.apply([{ op: "camera", look_at: [0, 0, 0], from: [0, -4, 2] }]).errors).toEqual([]);
    expect(g.apply([{ op: "camera", from: [0, 0, 0.01], look_at: [0, 0, 0] }]).errors[0]).toMatch(/away from what it looks at/);
    // A point that leaves the scene part way through its sweep is refused.
    g.apply([{ op: "add", id: "Q", kind: "point", at: ["s", 0, 0] }]);
    expect(g.apply([{ op: "animate", id: "Q", s: [0, 5] }]).errors[0]).toMatch(/leaves the scene/);
  });

  test("a snapshot from the client restores the tutor's objects", () => {
    const g = hoop();
    g.apply([{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: [0, 1, 0] }]);
    const h = hoop();
    h.restore(JSON.parse(JSON.stringify(g.snapshot())));
    expect(h.describe()).toBe(g.describe());
  });
});

describe("lessons as ops (one general scene)", () => {
  test("the hoop lesson's field, hoop and net, written as ops, match its scene's own maths", () => {
    const g = hoop();
    expect(g.apply(hoopOps, "lesson").errors).toEqual([]);
    const s = stokesHoop.scene;
    const C = g.objects.get("C")!.compiled, S = g.objects.get("S")!.compiled, F = g.objects.get("F")!.compiled;
    if (C.kind !== "curve" || S.kind !== "surface" || F.kind !== "field") throw new Error("kinds");
    for (const t of [0, 0.7, 2.5, 4]) expect(C.r(t, 0)).toEqual(s.curve!.c(t, 0).map((x) => expect.closeTo(x, 12)));
    for (const [u, v, h] of [[0.3, 1, 0], [0.8, 4, 1.5]] as const) expect(S.r(u, v, h)).toEqual(s.patches[0]!.r(u, v, h).map((x) => expect.closeTo(x, 12)));
    for (const [x, y, z] of [[0.2, -0.4, 1.1], [1, 1, 2]] as const) expect(F.F(x, y, z, 0)).toEqual(s.F!(x, y, z).map((x) => expect.closeTo(x, 12)));
  });

  test("a field lesson's scene takes a primitive its kind never had: a surface from a formula", () => {
    // The cubic swirl's curl surface z = 3r², scaled as the scene draws it, as a tutor's object.
    const g = new SceneGraph(contextFor(cubicSwirl, 3, ["spin", "curl", "volume"]));
    const r = g.apply([{ op: "add", id: "B", kind: "surface", z: "0.35*3*(x^2+y^2)", x: [-1, 1], y: [-1, 1], color: "pen" }]);
    expect(r.errors).toEqual([]);
  });
});

describe("spoilers drawn, not written", () => {
  test("the curl vector drawn with numbers at the probe is the answer at that point", () => {
    // Seen live: the model drew ⟨0, -0.6, 2⟩ at (0.4, 0.2, 0.6) while the step asked for curl F = ⟨0, -z, 2⟩.
    const r = hoop(1, ["circulation"]).apply([{ op: "add", id: "T1", kind: "vector", from: ["0.4", "0.2", "0.6"], vec: ["0", "-0.6", "2"] }]);
    expect(r.errors[0]).toMatch(/give away/);
    // F itself at the same point is fine: it isn't the answer.
    expect(hoop(1, ["circulation"]).apply([{ op: "add", id: "T1", kind: "vector", from: [0.4, 0.2, 0.6], vec: ["-y", "x", "x*z"] }]).errors).toEqual([]);
  });

  test("the curl drawn as a height along the x-axis gives away 3x² + 3y²", () => {
    // Seen live: a curve ⟨t, 0, 3t²⟩ while the step asked for the curl.
    const g = () => new SceneGraph(contextFor(cubicSwirl, 1, ["spin"]));
    expect(g().apply([{ op: "add", id: "T1", kind: "curve", r: ["t", "0", "3*t*t"], t: [-1.2, 1.2] }]).errors[0]).toMatch(/give away/);
    expect(g().apply([{ op: "add", id: "T1", kind: "surface", z: "0.35*(3x^2+3y^2)", x: [-1, 1], y: [-1, 1] }]).errors[0]).toMatch(/give away/);
    expect(g().apply([{ op: "add", id: "T1", kind: "curve", r: ["t", "0", "t"], t: [0, 1] }]).errors).toEqual([]);
  });

  test("t means s on things without a t of their own", () => {
    const g = hoop();
    expect(g.apply([{ op: "add", id: "B", kind: "vector", from: ["cos(t)", "sin(t)", 0], vec: ["-sin(t)", "cos(t)", 0] }]).errors).toEqual([]);
  });
});

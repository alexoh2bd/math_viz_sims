import { describe, expect, test } from "vitest";
import { SceneGraph } from "./graph.ts";
import { levelLines } from "./level.ts";
import { compileExpr } from "./ops.ts";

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
  });
});

describe("edit_scene ops", () => {
  test("adds a vector whose components use the point it starts from", () => {
    const g = new SceneGraph();
    const r = g.apply([{ op: "add", id: "T1", kind: "vector", from: [1, 0, 0], vec: ["-y", "x", "x*z"], label: "$\\mathbf F$" }]);
    expect(r.errors).toEqual([]);
    expect(g.describe()).toBe('T1: vector ⟨0, 1, 0⟩ from (1, 0, 0) tagged "$\\mathbf F$"');
  });

  test("anything that can be drawn is drawn, wherever it is; each bad op is explained and the rest still happen", () => {
    const g = new SceneGraph();
    const r = g.apply([
      { op: "add", id: "P1", kind: "point", at: [0.5, 0.5, 0] },
      { op: "add", id: "Far", kind: "point", at: [90, 0, 0] },
      { op: "add", id: "K", kind: "curve", r: ["cos(t)", "sin(t)", "w"], t: [0, 6.28] },
      { op: "update", id: "P1", at: [0, 0, 1], color: "neon" },
      { op: "remove", id: "nope" },
    ]);
    expect(r.applied.map((o) => o.op)).toEqual(["add", "add", "update"]);
    expect(r.errors).toEqual(['op 3 (add K): r[2]: "w" can\'t be used here (allowed: t, s, pi)', "op 5 (remove nope): there is no object nope"]);
    expect(g.describe()).toBe("P1: point at (0, 0, 1)\nFar: point at (90, 0, 0)");
  });

  test("camera, animate and removing everything", () => {
    const g = new SceneGraph();
    g.apply([{ op: "add", id: "B", kind: "point", at: ["cos(s)", "sin(s)", 0] }]);
    expect(g.apply([{ op: "animate", id: "B", s: [0, 2 * Math.PI], seconds: 3 }, { op: "camera", look_at: [0, 0, 0], from: [0, -4, 2] }]).errors).toEqual([]);
    expect(g.apply([{ op: "camera" }]).errors[0]).toMatch(/needs look_at/);
    g.apply([{ op: "remove", id: "all" }]);
    expect(g.describe()).toBe("none");
  });

  test("a snapshot from the page restores the objects", () => {
    const g = new SceneGraph();
    g.apply([{ op: "add", id: "S", kind: "surface", z: "x^2 - y^2", x: [-1, 1], y: [-1, 1] }]);
    const h = new SceneGraph();
    h.restore(JSON.parse(JSON.stringify(g.snapshot())));
    expect(h.describe()).toBe(g.describe());
  });
});

describe("level curves", () => {
  test("a circle is one closed line on it", () => {
    const lines = levelLines((x, y) => x * x + y * y - 1, [-2, 2], [-2, 2]);
    expect(lines).toHaveLength(1);
    const l = lines[0]!;
    expect(l[0]).toEqual(l.at(-1));
    for (const [x, y] of l) expect(Math.abs(Math.hypot(x, y) - 1)).toBeLessThan(0.01);
  });

  test("the island's contour through the hiker is the ellipse round the origin, not round the hiker", () => {
    const g = new SceneGraph();
    expect(g.apply([{ op: "add", id: "C", kind: "level", g: "4 - x^2/2 - y^2", value: 2.5, z: 2.5 }]).errors).toEqual([]);
    expect(g.describe()).toBe("C: level curve 4 - x^2/2 - y^2 = 2.5, drawn at z = 2.5");
    const [line] = levelLines((x, y) => 4 - (x * x) / 2 - y * y - 2.5, [-3, 3], [-3, 3]);
    const xs = line!.map((p) => p[0]), ys = line!.map((p) => p[1]);
    expect(Math.max(...xs)).toBeCloseTo(Math.sqrt(3), 1);
    expect(Math.min(...ys)).toBeCloseTo(-Math.sqrt(1.5), 1);
  });

  test("an open line stays open", () => {
    const lines = levelLines((x, y) => y - x, [-1, 1], [-1, 1]);
    expect(lines).toHaveLength(1);
    expect(lines[0]![0]).not.toEqual(lines[0]!.at(-1));
  });
});

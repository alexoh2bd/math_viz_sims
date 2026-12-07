// Every lesson's answer key, checked against the scene's own maths: what the
// learner is told is right must be what the 3D scene shows.

import { describe, expect, it } from "vitest";
import { checkAnswer, numberValue, sameExpression } from "../answer.ts";
import { specFor } from "../scenes/index.ts";
import { skewerHit, solidVolume } from "../scenes/solid.ts";
import { gradient, gradientHeading, rainPath, slopeAt } from "../scenes/surface.ts";
import { waterBowl } from "./bowl.ts";
import { iceCream } from "./ice-cream.ts";
import { lessons } from "./index.ts";
import { islandHike } from "./island-hike.ts";

const step = <L extends { steps: { id: string }[] }>(l: L, id: string) => l.steps.find((s) => s.id === id) as L["steps"][number];
const target = (l: { steps: { id: string; answer: unknown }[] }, id: string) => {
  const a = step(l, id).answer as { kind: string; target: unknown };
  return a.target;
};

describe("every lesson", () => {
  for (const lesson of Object.values(lessons)) {
    describe(lesson.id, () => {
      const spec = specFor(lesson);

      it("has unique step ids and a section", () => {
        expect(new Set(lesson.steps.map((s) => s.id)).size).toBe(lesson.steps.length);
        expect(lesson.section).toMatch(/^\d+\.\d+$/);
      });

      it("only uses layers, targets and readouts its scene has", () => {
        for (const s of lesson.steps) {
          for (const l of s.layers) expect(spec.layers).toContain(l);
          for (const a of [...(s.onEnter ?? []), ...(s.onSolved ?? [])]) {
            if (a.type === "showLayer") expect(spec.layers).toContain(a.layer);
            if (a.type === "highlight") expect(Object.keys(spec.targets)).toContain(a.target);
            if (a.type === "readout") expect(spec.readouts).toContain(a.name);
          }
        }
      });

      it("accepts its own answers and never a misconception as right", () => {
        for (const s of lesson.steps) {
          const a = s.answer;
          if (a.kind === "expression") {
            expect(checkAnswer(a, a.target, null).ok).toBe(true);
            for (const m of a.misconceptions ?? []) expect(sameExpression(m.expr, a.target, a.vars), `${s.id}: ${m.expr}`).toBe(false);
          }
          if (a.kind === "number") {
            for (const m of a.misconceptions ?? []) expect(checkAnswer(a, String(m.value), null).ok, `${s.id}: ${m.value}`).toBe(false);
          }
          if (a.kind === "choice") expect(a.options.map((o) => o.id)).toContain(a.correct);
        }
      });
    });
  }
});

describe("the island", () => {
  const s = islandHike.scene;

  it("slopes east and north match the answers", () => {
    const [fx, fy] = gradient(s, 1, -1);
    expect(fx).toBeCloseTo(-1, 6);
    expect(fy).toBeCloseTo(target(islandHike, "north") as number, 6);
    // ∂f/∂x = −x everywhere, not just at (1, −1).
    for (const [x, y] of [[0.3, -1.2], [-2, 0.5], [1.7, 2]] as const) expect(gradient(s, x, y)[0]).toBeCloseTo(-x, 5);
  });

  it("the steepest climb is along the gradient, at slope |∇f|", () => {
    const up = gradientHeading(s, 1, -1);
    expect(up).toBeCloseTo((Math.atan2(2, -1) * 180) / Math.PI, 4);
    const best = Math.max(...Array.from({ length: 360 }, (_, d) => slopeAt(s, 1, -1, d)));
    expect(best).toBeCloseTo(target(islandHike, "how-steep") as number, 3);
    // The summit is at 135°, not where the gradient points.
    expect(Math.abs(up - 135)).toBeGreaterThan(15);
  });

  it("the steepest-climb check passes near the gradient's heading and not far from it", () => {
    const a = step(islandHike, "steepest").answer;
    if (a.kind !== "scene") throw new Error("expected a scene check");
    expect(a.check({ x: 1, y: -1, heading: 120, drops: 0 }).ok).toBe(true);
    expect(a.check({ x: 1, y: -1, heading: 135, drops: 0 }).ok).toBe(false);
    expect(a.check({ x: 0, y: -1, heading: 120, drops: 0 }).ok).toBe(false);
  });

  it("rain runs downhill to the sea, crossing contours at right angles", () => {
    const path = rainPath(s, 1, -1);
    const end = path.at(-1)!;
    expect(s.f(...end)).toBeLessThanOrEqual(0.01);
    for (let i = 10; i < path.length - 1; i += 25) {
      const [px, py] = path[i]!, [qx, qy] = path[i + 1]!;
      const [fx, fy] = gradient(s, px, py);
      // The step is parallel to −∇f: perpendicular to the contour through the point.
      const cos = (-(qx - px) * fx - (qy - py) * fy) / (Math.hypot(qx - px, qy - py) * Math.hypot(fx, fy));
      expect(cos).toBeGreaterThan(0.999);
    }
  });
});

describe("the bowl of water", () => {
  const s = waterBowl.scene;

  it("a straw enters at the bowl, z = r², and the water reaches r = 2", () => {
    for (const r of [0.3, 1, 1.7]) {
      const hit = skewerHit(s, 0.5, r, 4)!;
      expect(sameExpression(target(waterBowl, "straw") as string, String(hit.lo), ["r"]) || Math.abs(hit.lo - r * r) < 1e-12).toBe(true);
      expect(hit.hi).toBe(4);
    }
    expect(skewerHit(s, 0.5, target(waterBowl, "edge") as number, 4)).not.toBeNull();
    expect(skewerHit(s, 0.5, 2.05, 4)).toBeNull();
  });

  it("holds 8π, and a quarter of that at half the depth", () => {
    const full = solidVolume(s, 4, 1, 80);
    expect(full).toBeCloseTo(target(waterBowl, "volume") as number, 1);
    expect(solidVolume(s, 2, 1, 80) / full).toBeCloseTo(target(waterBowl, "half") as number, 3);
  });
});

describe("the ice cream cone", () => {
  const s = iceCream.scene;

  it("rays hit the ice cream up to φ = π/4 and run from ρ = 0 to 2", () => {
    const tilt = target(iceCream, "tilt") as number;
    expect(skewerHit(s, 1, tilt - 0.01, Math.PI / 4)).toEqual({ lo: 0, hi: 2 });
    expect(skewerHit(s, 1, tilt + 0.01, Math.PI / 4)).toBeNull();
  });

  it("holds (16π/3)(1 − √2/2), and a hemisphere when the cone is flat", () => {
    expect(solidVolume(s, Math.PI / 4, 1, 80)).toBeCloseTo(target(iceCream, "volume") as number, 2);
    expect(solidVolume(s, Math.PI / 2, 1, 80)).toBeCloseTo(target(iceCream, "flat") as number, 2);
    expect(target(iceCream, "flat")).toBeCloseTo(0.5 * (4 / 3) * Math.PI * 8, 9);
  });
});

describe("reading answers", () => {
  it("accepts Greek letters and roots as typed", () => {
    expect(sameExpression("ρ² sin(φ)", "rho^2*sin(phi)", ["rho", "phi"])).toBe(true);
    expect(numberValue("√5")).toBeCloseTo(Math.sqrt(5), 12);
    expect(numberValue("π/4")).toBeCloseTo(Math.PI / 4, 12);
  });
});

import { describe, expect, it } from "vitest";
import { checkAnswer, sameExpression } from "../answer.ts";
import { circulationAlongCircle, curl, curlVolumeOverDisk } from "../fieldmath.ts";
import type { Answer, LessonOfKind } from "../lesson.ts";
import type { FieldState as SceneState } from "../scenes/field.ts";
import { lessons } from "./index.ts";

const empty: SceneState = { radius: 1, probes: [], rings: 6, walk: { progress: 0, laps: 0 } };
const lesson = (id: string) => lessons[id] as LessonOfKind<"field">;
const fieldLessons = Object.values(lessons).filter((l): l is LessonOfKind<"field"> => l.scene.kind === "field");
const answer = (l: LessonOfKind<"field">, step: string): Answer => l.steps.find((s) => s.id === step)!.answer;
const target = (l: LessonOfKind<"field">, step: string) => {
  const a = answer(l, step);
  if (a.kind !== "number") throw new Error(`${step} is not a number step`);
  return a.target;
};
const solves = (l: LessonOfKind<"field">, step: string, input: string, state = empty) => checkAnswer(answer(l, step), input, state).ok;
const circulation = (l: LessonOfKind<"field">, R: number) => circulationAlongCircle(l.scene.field, R).at(-1)!;
const probe = (l: LessonOfKind<"field">, x: number, y: number) => ({ x, y, curl: curl(l.scene.field, x, y) });
/** Points away from the origin, where every field here is smooth. */
const POINTS = [[0.3, -1.2], [1.7, 0.4], [-0.8, 0.9], [1.05, -0.35], [-1.3, -0.5]] as const;

describe.each(Object.values(lessons))("$id", (l) => {
  it("has unique step ids and option ids", () => {
    const ids = l.steps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of l.steps) {
      const opts = [...(s.predict?.options ?? []), ...(s.answer.kind === "choice" ? s.answer.options : [])];
      if (s.predict) expect(new Set(s.predict.options.map((o) => o.id)).size).toBe(s.predict.options.length);
      for (const o of opts) expect(o.label.trim()).not.toBe("");
    }
  });

  it("names every known mistake for the dashboard and gives the voice something to say", () => {
    for (const s of l.steps) {
      const a = s.answer;
      if (a.kind === "choice") {
        expect(a.options.some((o) => o.id === a.correct)).toBe(true);
        for (const o of a.options.filter((o) => o.id !== a.correct)) {
          expect(o.feedback, `${s.id}/${o.id}`).toBeTruthy();
          expect(o.mistake, `${s.id}/${o.id}`).toBeTruthy();
          expect(o.say, `${s.id}/${o.id}`).toBeTruthy();
        }
      }
      if (a.kind === "number" || a.kind === "expression" || a.kind === "vector") {
        for (const m of a.misconceptions ?? []) {
          expect(m.mistake, s.id).toBeTruthy();
          expect(m.say, s.id).toBeTruthy();
        }
      }
    }
  });

  it("accepts its own answers, and rejects each known mistake with its feedback", () => {
    for (const s of l.steps) {
      const a = s.answer;
      if (a.kind === "number") {
        expect(checkAnswer(a, String(a.target), empty).ok, s.id).toBe(true);
        for (const m of a.misconceptions ?? []) {
          expect(checkAnswer(a, String(m.value), empty), `${s.id}: ${m.value}`).toEqual({ ok: false, feedback: m.feedback, say: m.say });
        }
      }
      if (a.kind === "expression") {
        expect(checkAnswer(a, a.target, empty).ok, s.id).toBe(true);
        for (const m of a.misconceptions ?? []) {
          expect(checkAnswer(a, m.expr, empty), `${s.id}: ${m.expr}`).toEqual({ ok: false, feedback: m.feedback, say: m.say });
        }
      }
      if (a.kind === "vector") {
        expect(checkAnswer(a, `<${a.target.join(", ")}>`, empty).ok, s.id).toBe(true);
        for (const m of a.misconceptions ?? []) {
          expect(checkAnswer(a, `<${m.expr.join(", ")}>`, empty), `${s.id}: ${m.expr.join(", ")}`).toEqual({ ok: false, feedback: m.feedback, say: m.say });
        }
      }
      if (a.kind === "choice") expect(checkAnswer(a, a.correct, empty).ok, s.id).toBe(true);
    }
  });
});

describe.each(fieldLessons)("$id", (l) => {
  it("needs something done in the scene before a scene step is solved", () => {
    for (const s of l.steps) if (s.answer.kind === "scene") expect(s.answer.check(empty).ok, s.id).toBe(false);
  });

  it("agrees with itself: circulation round C equals the curl volume inside it", () => {
    for (const R of [l.scene.region.radiusRange[0], l.scene.region.radius, l.scene.region.radiusRange[1]]) {
      // Within 0.1% (or 0.001 where both are near zero): the whirlpool's thin core is hard on the volume's grid.
      expect(Math.abs(circulation(l, R) - curlVolumeOverDisk(l.scene.field, R))).toBeLessThan(Math.max(1e-3, 1e-3 * Math.abs(circulation(l, R))));
    }
  });
});

describe("area walk", () => {
  const l = lesson("area-walk");

  it("has curl 2 everywhere, and the step says so", () => {
    for (const [x, y] of POINTS) expect(curl(l.scene.field, x, y)).toBeCloseTo(target(l, "curl"), 6);
  });

  it("gives circulation 2πR², twice the area", () => {
    expect(target(l, "volume")).toBeCloseTo(curlVolumeOverDisk(l.scene.field, 1), 4);
    expect(target(l, "double")).toBeCloseTo(circulation(l, 2), 4);
    for (const R of [0.5, 1, 2]) expect(circulation(l, R)).toBeCloseTo(2 * Math.PI * R ** 2, 4);
  });

  it("picks the field with curl 1 as the one that measures area", () => {
    expect(solves(l, "survey", "half")).toBe(true);
    const half = { P: (_x: number, y: number) => -y / 2, Q: (x: number) => x / 2, tex: "" };
    expect(curl(half, 0.4, -0.7)).toBeCloseTo(1, 6);
  });

  it("solves the wheel step with a wheel near the centre and one near the edge", () => {
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0.1, 0)] })).toBe(false);
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0.1, 0), probe(l, 0, 0.85)] })).toBe(true);
  });
});

describe("river", () => {
  const l = lesson("river-shear");
  const a = answer(l, "curl");

  it("has the curl the step asks for", () => {
    if (a.kind !== "expression") throw new Error("expected an expression");
    for (const [x, y] of POINTS) expect(curl(l.scene.field, x, y)).toBeCloseTo((y - 1) / 2, 6);
    expect(sameExpression(a.target, "y/2 - 1/2", ["x", "y"])).toBe(true);
  });

  it("has circulation −πR²/2: the plane's height at the centre times the area", () => {
    expect(target(l, "volume")).toBeCloseTo(circulation(l, 1), 4);
    expect(target(l, "double")).toBeCloseTo(circulation(l, 2), 4);
  });

  it("solves the wheel step with one wheel on the fastest line and one below the x-axis", () => {
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0, 1)] })).toBe(false);
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0, 1), probe(l, 0.2, -0.5)] })).toBe(true);
    expect(probe(l, 0, 1).curl).toBeCloseTo(0, 6);
    expect(probe(l, 0.2, -0.5).curl).toBeLessThan(0);
  });
});

describe("saddle hill", () => {
  const l = lesson("saddle-hill");
  const walk = (R: number) => circulationAlongCircle(l.scene.field, R);

  it("has no curl and no circulation", () => {
    for (const [x, y] of POINTS) expect(curl(l.scene.field, x, y)).toBeCloseTo(target(l, "curl"), 6);
    for (const R of [0.5, 1, 2]) expect(circulation(l, R)).toBeCloseTo(0, 6);
  });

  it("reads the running total as the height xy climbed", () => {
    const w = walk(1);
    // An eighth of the way round is (1/√2, 1/√2).
    expect(w[(w.length - 1) / 8]!).toBeCloseTo(target(l, "height"), 5);
  });

  it("peaks at R²/2 on the circle of radius 2", () => {
    expect(Math.max(...walk(2))).toBeCloseTo(target(l, "bigger"), 4);
  });
});

describe("best circle", () => {
  const l = lesson("best-circle");
  const a = answer(l, "curl");

  it("has curl 4 − 4r²", () => {
    if (a.kind !== "expression") throw new Error("expected an expression");
    for (const [x, y] of POINTS) expect(curl(l.scene.field, x, y)).toBeCloseTo(4 - 4 * (x * x + y * y), 5);
  });

  it("has its largest circulation at R = 1, and it is 2π", () => {
    const [lo, hi] = l.scene.region.radiusRange;
    let best = lo;
    for (let R = lo; R <= hi; R += 0.005) if (circulation(l, R) > circulation(l, best)) best = R;
    expect(best).toBeCloseTo(target(l, "grow"), 2);
    expect(circulation(l, 1)).toBeCloseTo(target(l, "max"), 4);
    // Not where the water is fastest.
    expect(Math.abs(Math.sqrt(2 / 3) - target(l, "grow"))).toBeGreaterThan(0.1);
  });

  it("falls back to zero at R = √2, inside the radius range", () => {
    expect(circulation(l, target(l, "zero"))).toBeCloseTo(0, 4);
    expect(target(l, "zero")).toBeLessThan(l.scene.region.radiusRange[1]);
    for (const R of [0.5, 1, 1.3, 1.6]) expect(circulation(l, R)).toBeCloseTo(2 * Math.PI * R ** 2 * (2 - R ** 2), 4);
  });

  it("solves the wheel step with a wheel near the centre and one turning against the flow", () => {
    const outer = probe(l, 1.2, 0);
    expect(outer.curl).toBeLessThan(0);
    expect(l.scene.field.Q(1.2, 0)).toBeGreaterThan(0); // the water there still goes counter-clockwise
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0.1, 0.1), outer] })).toBe(true);
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0.1, 0.1), probe(l, 0.8, 0)] })).toBe(false);
  });
});

describe("whirlpool core", () => {
  const l = lesson("whirlpool-core");
  const a = answer(l, "curl");

  it("asks for ∂Q/∂x of the coreless whirlpool, which matches ∂P/∂y", () => {
    if (a.kind !== "expression") throw new Error("expected an expression");
    const ideal = { P: (x: number, y: number) => -y / (x * x + y * y), Q: (x: number, y: number) => x / (x * x + y * y), tex: "" };
    const dQdx = (x: number, y: number) => (ideal.Q(x + 1e-5, y) - ideal.Q(x - 1e-5, y)) / 2e-5;
    expect(sameExpression(a.target, "(y^2 - x^2)/(x^2 + y^2)^2", ["x", "y"])).toBe(true);
    for (const [x, y] of POINTS) {
      expect(dQdx(x, y)).toBeCloseTo((y * y - x * x) / (x * x + y * y) ** 2, 5);
      expect(curl(ideal, x, y)).toBeCloseTo(0, 5);
    }
  });

  it("keeps nearly all its twist in the core", () => {
    // Wheels away from the centre barely turn; one at the centre whirls.
    expect(Math.abs(probe(l, 0.5, 0).curl)).toBeLessThan(0.1);
    expect(probe(l, 0.02, 0.02).curl).toBeGreaterThan(100);
    expect(solves(l, "spin", "", { ...empty, probes: [probe(l, 0.5, 0), probe(l, 0, 1.5)] })).toBe(true);
    expect(solves(l, "core", "", { ...empty, probes: [probe(l, 0.5, 0)] })).toBe(false);
    expect(solves(l, "core", "", { ...empty, probes: [probe(l, 0.03, -0.02)] })).toBe(true);
  });

  it("has circulation close to 2π round every circle in range, and the readouts' values count as right", () => {
    const [lo, hi] = l.scene.region.radiusRange;
    for (const R of [lo, 0.5, 1, hi]) {
      expect(Math.abs(circulation(l, R) - 2 * Math.PI) / (2 * Math.PI)).toBeLessThan(0.02);
    }
    expect(solves(l, "shrink", circulation(l, 0.5).toFixed(2))).toBe(true);
    expect(solves(l, "shrink", "2pi")).toBe(true);
    expect(solves(l, "perfect", "same")).toBe(true);
  });
});

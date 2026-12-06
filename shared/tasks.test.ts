import { describe, expect, test } from "vitest";
import { checkTask, describeChange, type SceneTask } from "./tasks.ts";

const task = (t: Partial<SceneTask>): SceneTask => ({ prompt: "Try it", kind: "wheel", min: 0, max: 10, ...t });

describe("scene tasks", () => {
  test("a wheel counts only where the task asks for it", () => {
    const nearRim = task({ kind: "wheel", min: 0.8, max: 1 });
    expect(checkTask(nearRim, { kind: "probe", x: 0.1, y: 0, curl: 0.03 })).toBeNull();
    expect(checkTask(nearRim, { kind: "probe", x: 0.6, y: 0.6, curl: 2.16 })).toBe("Dropped a wheel 0.85 from the centre; it spins at 2.16");
  });

  test("radius and rings count once they land in range", () => {
    expect(checkTask(task({ kind: "radius", min: 1.95, max: 2 }), { kind: "radius", value: 1.5 })).toBeNull();
    expect(checkTask(task({ kind: "radius", min: 1.95, max: 2 }), { kind: "radius", value: 2 })).toBe("Set the radius to 2.00");
    expect(checkTask(task({ kind: "rings", min: 20, max: 24 }), { kind: "rings", value: 22 })).toBe("Sliced the solid into 22 rings");
  });

  test("a walk counts when a lap is finished, not when it starts", () => {
    const walk = task({ kind: "walk", min: 0, max: 0 });
    expect(checkTask(walk, { kind: "walk_start" })).toBeNull();
    expect(checkTask(walk, { kind: "walk_done", circulation: 4.71 })).toBe("Walked once round C");
  });

  test("other changes to the scene don't count", () => {
    expect(checkTask(task({ kind: "radius", min: 0, max: 9 }), { kind: "probe", x: 0, y: 0, curl: 0 })).toBeNull();
  });

  test("a wheel dragged into place counts as much as one dropped there", () => {
    const atCentre = task({ kind: "wheel", min: 0, max: 0.1 });
    expect(checkTask(atCentre, { kind: "probe", x: 0.03, y: 0.04, curl: 800, from: [0.9, 0] })).toBe("Dragged a wheel 0.05 from the centre; it spins at 800.00");
  });
});

describe("what the learner did in the scene, for the tutor", () => {
  test("says where wheels went and how fast they spin", () => {
    expect(describeChange({ kind: "probe", x: 0.5, y: -0.25, curl: 0.94 })).toBe("Dropped a wheel at (0.50, -0.25); it spins at 0.94");
    expect(describeChange({ kind: "probe", x: 0.9, y: 0, curl: 2.43, from: [0.1, 0] })).toBe("Dragged a wheel from (0.10, 0.00) to (0.90, 0.00); it spins at 2.43");
  });

  test("says how far round the walker went and what it collected, never a negative zero", () => {
    expect(describeChange({ kind: "walk_to", progress: 0.125, total: 0.5 })).toBe("Dragged the walker 45° round C from the start; running total 0.500");
    expect(describeChange({ kind: "walk_done", circulation: -1e-13 })).toBe("Walked once round C; the total is 0.000");
  });

  test("says what the radius and rings were set to, and nothing for a walk just starting", () => {
    expect(describeChange({ kind: "radius", value: 1.625 })).toBe("Set the radius of C to 1.63");
    expect(describeChange({ kind: "rings", value: 12 })).toBe("Sliced the solid into 12 rings");
    expect(describeChange({ kind: "walk_start" })).toBeNull();
  });
});

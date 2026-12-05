import { describe, expect, test } from "vitest";
import { checkTask, type SceneTask } from "./tasks.ts";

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
});

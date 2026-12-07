import { describe, expect, test } from "vitest";
import { checkFieldTask as checkTask } from "./field.ts";
import type { SceneTask } from "./spec.ts";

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

describe("terrain tasks", () => {
  test("a move counts near the point asked for", async () => {
    const { checkSurfaceTask } = await import("./surface.ts");
    const t = task({ kind: "move", min: 0, max: 0.3, x: 1, y: 1 });
    expect(checkSurfaceTask(t, { kind: "move", x: 2, y: 1, z: 1.5 })).toBeNull();
    expect(checkSurfaceTask(t, { kind: "move", x: 1.1, y: 0.9, z: 2.6 })).toMatch(/^Moved the hiker to \(1.10, 0.90\)/);
  });

  test("a heading range can wrap through east", async () => {
    const { checkSurfaceTask } = await import("./surface.ts");
    const t = task({ kind: "heading", min: 350, max: 10 });
    expect(checkSurfaceTask(t, { kind: "heading", degrees: 5, slope: -1 })).toMatch(/θ = 5°/);
    expect(checkSurfaceTask(t, { kind: "heading", degrees: 180, slope: 1 })).toBeNull();
  });
});

describe("solid tasks", () => {
  test("a skewer, a sweep and a parameter count once in range", async () => {
    const { checkSolidTask } = await import("./solid.ts");
    expect(checkSolidTask(task({ kind: "skewer", min: 1.9, max: 2.5 }), { kind: "skewer", u: 0, v: 2.2, hit: null })).toMatch(/misses/);
    expect(checkSolidTask(task({ kind: "skewer", min: 1.9, max: 2.5 }), { kind: "skewer", u: 0, v: 1, hit: { lo: 1, hi: 4 } })).toBeNull();
    expect(checkSolidTask(task({ kind: "sweep", min: 0.9, max: 1 }), { kind: "sweep", built: 1, u: 6.28 })).toMatch(/100%/);
    expect(checkSolidTask(task({ kind: "param", min: 1.9, max: 2.1 }), { kind: "param", value: 2, volume: 6.28 })).toMatch(/volume is 6.280/);
  });
});

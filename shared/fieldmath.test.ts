import { describe, expect, it } from "vitest";
import { circulationAlongCircle, curl, curlVolumeOverDisk } from "./fieldmath.ts";
import { cubicSwirl } from "./lessons/cubic-swirl.ts";

const f = cubicSwirl.scene.field;

describe("cubic swirl", () => {
  it("has curl 3x² + 3y²", () => {
    expect(curl(f, 0.5, -1.5)).toBeCloseTo(3 * 0.25 + 3 * 2.25, 5);
  });

  it.each([0.5, 1, 2])("circulation and curl volume both equal 3πR⁴/2 at R = %s", (R) => {
    const exact = (3 * Math.PI * R ** 4) / 2;
    const line = circulationAlongCircle(f, R);
    const rel = (v: number) => Math.abs(v - exact) / exact;
    expect(rel(line[line.length - 1]!)).toBeLessThan(5e-6);
    expect(rel(curlVolumeOverDisk(f, R))).toBeLessThan(5e-6);
  });
});

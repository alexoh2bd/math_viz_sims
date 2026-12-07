import { describe, expect, it } from "vitest";
import { fixed } from "./numbers.ts";
import { circulationAlongCircle } from "./fieldmath.ts";
import type { LessonOfKind } from "./lesson.ts";
import { lessons } from "./lessons/index.ts";

describe("numbers for showing", () => {
  it("rounds to the places asked for", () => {
    expect(fixed(4.71238898, 3)).toBe("4.712");
    expect(fixed(-1.5708, 3)).toBe("-1.571");
    expect(fixed(2, 2)).toBe("2.00");
  });

  it("never shows a negative zero", () => {
    expect(fixed(-1e-12, 3)).toBe("0.000");
    expect(fixed(-0.0004, 3)).toBe("0.000");
    expect(fixed(-0, 2)).toBe("0.00");
  });

  it("shows a lap of the saddle, and of the best circle at its widest, as 0", () => {
    expect(fixed(circulationAlongCircle((lessons["saddle-hill"] as LessonOfKind<"field">).scene.field, 1).at(-1)!, 3)).toBe("0.000");
    expect(fixed(circulationAlongCircle((lessons["best-circle"] as LessonOfKind<"field">).scene.field, Math.SQRT2).at(-1)!, 3)).toBe("0.000");
  });
});

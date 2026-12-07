import { describe, expect, it } from "vitest";
import { checkAnswer, typedChoice } from "./answer.ts";
import type { Answer } from "./lesson.ts";
import type { FieldState as SceneState } from "./scenes/field.ts";
import { cubicSwirl } from "./lessons/cubic-swirl.ts";

const state: SceneState = { radius: 1, probes: [], rings: 0, walk: { progress: 0, laps: 0 } };
const step = (id: string): Answer => cubicSwirl.steps.find((s) => s.id === id)!.answer;

describe("expression answers", () => {
  const curl = step("curl");

  it.each(["3x^2 + 3y^2", "3y^2+3x^2", "3(x^2+y^2)", "3x²+3y²", "3*x*x + 3*y*y"])("accepts %s", (input) => {
    expect(checkAnswer(curl, input, state).ok).toBe(true);
  });

  it("names the sign slip", () => {
    const r = checkAnswer(curl, "3x^2 - 3y^2", state);
    expect(r.ok).toBe(false);
    expect(r.feedback).toMatch(/sign/);
  });

  it("asks for x and y when another variable is used", () => {
    expect(checkAnswer(curl, "3r^2", state)).toEqual({ ok: false, unreadable: true, feedback: "Write it using only x and y." });
  });

  it("explains unreadable input", () => {
    expect(checkAnswer(curl, "3x^^2", state)).toMatchObject({ ok: false, unreadable: true });
    expect(checkAnswer(curl, "why is it squared?", state)).toMatchObject({ ok: false, unreadable: true });
    expect(checkAnswer(curl, "3x^2 - 3y^2", state).unreadable).toBeUndefined();
  });

  it("rejects a wrong answer without inventing feedback", () => {
    expect(checkAnswer(curl, "x + y", state)).toEqual({ ok: false, feedback: undefined });
  });
});

describe("number answers", () => {
  const volume = step("volume");

  it.each(["3pi/2", "3π/2", "4.712", "1.5*pi"])("accepts %s", (input) => {
    expect(checkAnswer(volume, input, state).ok).toBe(true);
  });

  it("recognises the missing r in dA", () => {
    expect(checkAnswer(volume, "2pi", state).feedback).toMatch(/extra \$r\$/);
  });

  it("rejects non-numbers", () => {
    expect(checkAnswer(volume, "x", state).feedback).toMatch(/number/);
  });
});

describe("choice and scene answers", () => {
  it("gives the option's own feedback, and what the voice says with it", () => {
    const choice: Answer = {
      kind: "choice",
      correct: "edge",
      options: [{ id: "centre", label: "Near the centre", feedback: "It barely turns there.", say: "Look closer." }, { id: "edge", label: "Near the edge" }],
    };
    expect(checkAnswer(choice, "centre", state)).toEqual({ ok: false, feedback: "It barely turns there.", say: "Look closer." });
    expect(checkAnswer(choice, "edge", state).ok).toBe(true);
  });

  it("solves the first step once there's a wheel near the centre and one near the edge", () => {
    const wheel = (x: number) => ({ x, y: 0, curl: 3 * x * x });
    expect(checkAnswer(step("spin"), "", { ...state, probes: [wheel(0.1)] }).ok).toBe(false);
    expect(checkAnswer(step("spin"), "", { ...state, probes: [wheel(0.1), wheel(0.9)] }).ok).toBe(true);
  });

  it("solves the walk step after one lap", () => {
    expect(checkAnswer(step("walk"), "", state).ok).toBe(false);
    expect(checkAnswer(step("walk"), "", { ...state, walk: { progress: 0, laps: 1 } }).ok).toBe(true);
  });
});

describe("an option typed instead of picked", () => {
  const options = cubicSwirl.steps.find((s) => s.id === "spin")!.predict!.options;
  const typed = (text: string) => typedChoice(options, text);

  it("counts when the message names exactly one option", () => {
    expect(typed("near the edge")).toBe("edge");
    expect(typed("so the answer is Near the edge.")).toBe("edge");
    expect(typed("near the center")).toBe("centre");
    expect(typed("they dont spin")).toBe("none");
  });

  it("leaves questions, denials, several options and loose words to the tutor", () => {
    expect(typed("is it near the edge?")).toBeNull();
    expect(typed("it's not near the edge")).toBeNull();
    expect(typed("near the centre or near the edge")).toBeNull();
    expect(typed("the edge one is faster")).toBeNull();
  });
});

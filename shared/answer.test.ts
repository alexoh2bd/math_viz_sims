import { describe, expect, it } from "vitest";
import { checkAnswer, typedChoice } from "./answer.ts";
import type { Answer, SceneState } from "./lesson.ts";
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
  it("gives the option's own feedback", () => {
    expect(checkAnswer(step("spin"), "centre", state).feedback).toMatch(/barely turns/);
    expect(checkAnswer(step("spin"), "edge", state).ok).toBe(true);
  });

  it("solves the walk step after one lap", () => {
    expect(checkAnswer(step("walk"), "", state).ok).toBe(false);
    expect(checkAnswer(step("walk"), "", { ...state, walk: { progress: 0, laps: 1 } }).ok).toBe(true);
  });
});

describe("an option typed instead of picked", () => {
  const spin = step("spin") as Extract<Answer, { kind: "choice" }>;
  const typed = (text: string) => typedChoice(spin, text);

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

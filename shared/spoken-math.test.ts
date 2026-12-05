import { describe, expect, test } from "vitest";
import { checkAnswer } from "./answer.ts";
import { cubicSwirl } from "./lessons/cubic-swirl.ts";
import { spokenToMath } from "./spoken-math.ts";

const state = { radius: 1, probes: [], rings: 6, walk: { progress: 0, laps: 0 } };
const answerOf = (id: string) => cubicSwirl.steps.find((s) => s.id === id)!.answer;
/** What the lesson makes of a spoken answer. */
const hear = (id: string, said: string) => checkAnswer(answerOf(id), spokenToMath(said), state);

describe("spoken answers", () => {
  test.each([
    ["curl", "three x squared plus three y squared"],
    ["curl", "3x squared plus 3y squared."],
    ["curl", "I think it's 3 x squared + 3 y squared"],
    ["volume", "three pi over two"],
    ["volume", "Three pi divided by 2."],
    ["volume", "four point seven one two"],
    ["volume", "the answer is 4.712"],
    ["double", "sixteen"],
    ["double", "Is it 16?"],
    ["double", "two to the fourth"],
    ["double", "2 to the power of 4"],
  ])("%s: %s", (step, said) => {
    expect(hear(step, said).ok).toBe(true);
  });

  test("a spoken wrong answer still meets the lesson's feedback", () => {
    expect(hear("curl", "three x squared minus three y squared").feedback).toMatch(/Check the sign/);
    expect(hear("volume", "two pi").feedback).toMatch(/extra \$r\$/);
    expect(hear("double", "four")).toMatchObject({ ok: false });
  });

  test("questions stay questions", () => {
    expect(hear("curl", "why do we subtract the second part?").unreadable).toBe(true);
    expect(hear("volume", "how do I set up the integral?").unreadable).toBe(true);
  });

  test("numbers in words", () => {
    expect(spokenToMath("forty two point five")).toBe("42.5");
    expect(spokenToMath("twenty one over seven")).toBe("21 / 7");
  });
});

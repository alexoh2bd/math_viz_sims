import { describe, expect, test } from "vitest";
import { lessons } from "./lessons/index.ts";
import { toSpeech } from "./speech.ts";

describe("toSpeech", () => {
  test.each([
    ["The curl is $3x^2 + 3y^2 = 3r^2$.", "The curl is 3 x squared plus 3 y squared equals 3 r squared."],
    ["$\\oint_C -y^3\\,dx + x^3\\,dy$", "the integral around C of minus y cubed d x plus x cubed d y"],
    ["$\\iint_D 3r^2\\,dA$", "the double integral over D of 3 r squared d A"],
    ["$\\int_0^1 6\\pi r^3\\,dr$", "the integral from 0 to 1 of 6 pi r cubed d r"],
    ["$\\tfrac{3\\pi}{2} \\approx 4.712$", "3 pi over 2 is about 4.712"],
    ["$\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$", "partial Q over partial x minus partial P over partial y"],
    ["$\\partial P/\\partial y$ is $-3y^2$", "partial P over partial y is minus 3 y squared"],
    ["$\\mathbf F = (-y^3,\\ x^3)$", "F equals minus y cubed, x cubed"],
    ["$\\mathbf F \\cdot d\\mathbf r$", "F times d r"],
    ["$2^4 = 16$ and $R^{10}$", "2 to the fourth equals 16 and R to the power 10"],
    ["Plain prose stays as it is.", "Plain prose stays as it is."],
  ])("%s", (input, spoken) => {
    expect(toSpeech(input)).toBe(spoken);
  });

  test.each(Object.values(lessons))("every text in $id becomes plain words", (lesson) => {
    const texts = [lesson.problem, lesson.outro, lesson.reflect.prompt, ...lesson.recap];
    for (const s of lesson.steps) {
      texts.push(s.prompt, s.insight, s.result, ...s.hints, ...(s.predict ? [s.predict.prompt, ...s.predict.options.map((o) => o.reveal)] : []));
      const a = s.answer;
      if (a.kind === "choice") texts.push(...a.options.flatMap((o) => (o.feedback ? [o.feedback] : [])));
      if (a.kind === "expression" || a.kind === "number") texts.push(...(a.misconceptions ?? []).map((m) => m.feedback));
    }
    for (const t of texts) expect(toSpeech(t), t).not.toMatch(/[\\${}^_]/);
  });
});

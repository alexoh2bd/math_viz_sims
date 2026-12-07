import { describe, expect, it } from "vitest";
import { checkAnswer, sameExpression } from "./answer.ts";
import type { FieldState as SceneState } from "./scenes/field.ts";
import { lessons } from "./lessons/index.ts";
import { latexToPlain, learnerTex, plainToTex, tidyTex } from "./maths.ts";

const state: SceneState = { radius: 1, probes: [], rings: 6, walk: { progress: 0, laps: 0 } };
const value = (latex: string) => {
  const plain = latexToPlain(latex);
  return plain === null ? null : checkAnswer({ kind: "number", target: 0, tolerance: 0 }, plain, state);
};
const same = (latex: string, plain: string, vars = ["x", "y"]) => {
  const read = latexToPlain(latex);
  return read !== null && sameExpression(read, plain, vars);
};

describe("TeX from the maths field, read as plain maths", () => {
  it.each([
    ["3x^2+3y^2", "3x^2 + 3y^2"],
    ["3x^{2}+3y^{2}", "3x^2 + 3y^2"],
    ["3\\left(x^2+y^2\\right)", "3x^2 + 3y^2"],
    ["3\\cdot x\\cdot x+3y\\times y", "3x^2 + 3y^2"],
    ["\\frac{y^2-x^2}{\\left(x^2+y^2\\right)^2}", "(y^2 - x^2)/(x^2 + y^2)^2"],
    ["\\dfrac{-\\left(x^2-y^2\\right)}{(x^2+y^2)^{2}}", "(y^2 - x^2)/(x^2 + y^2)^2"],
    ["4-4x^2-4y^2", "4 - 4x^2 - 4y^2"],
    ["4\\left(1-x^2-y^2\\right)", "4 - 4x^2 - 4y^2"],
    ["\\frac{y-1}{2}", "(y - 1)/2"],
    ["\\frac12y-\\frac12", "(y - 1)/2"],
    ["\\frac{1}{2}\\left(y-1\\right)", "(y - 1)/2"],
    ["2xy", "2*x*y"],
    ["x^23", "3x^2"],
    ["\\sqrt{x^2+y^2}", "sqrt(x^2 + y^2)"],
    ["\\sqrt[3]{x}", "nthRoot(x, 3)"],
    ["\\left|x\\right|+|y|", "abs(x) + abs(y)"],
    ["\\sin x\\cos y", "sin(x) * cos(y)"],
    ["\\sin^2x+\\cos^{2}\\left(x\\right)", "1"],
    ["\\operatorname{sin}(2x)", "sin(2x)"],
    ["\\ln\\left(x^2+1\\right)", "log(x^2 + 1)"],
    ["e^{x}", "exp(x)"],
    ["x\\left(1-x\\right)", "x - x^2"],
    ["-x^2", "-(x^2)"],
    ["\\displaystyle 3x^{2}\\,+\\,3y^{2}", "3x^2 + 3y^2"],
  ])("reads %s", (latex, plain) => {
    expect(same(latex, plain)).toBe(true);
  });

  it.each([
    ["\\frac{3\\pi}{2}", (3 * Math.PI) / 2],
    ["\\frac32\\pi", (3 * Math.PI) / 2],
    ["1.5\\pi", (3 * Math.PI) / 2],
    ["1{,}5\\pi", (3 * Math.PI) / 2],
    ["-\\frac{\\pi}{2}", -Math.PI / 2],
    ["\\sqrt2", Math.SQRT2],
    ["R=\\sqrt{2}", Math.SQRT2],
    ["\\frac{1}{\\sqrt{2}}\\cdot\\frac{1}{\\sqrt{2}}", 0.5],
    ["2^4", 16],
    ["8\\pi", 8 * Math.PI],
    [".5", 0.5],
  ])("reads the number %s", (latex, n) => {
    const plain = latexToPlain(latex);
    expect(plain).not.toBeNull();
    expect(checkAnswer({ kind: "number", target: n, tolerance: 1e-9 }, plain!, state).ok).toBe(true);
  });

  it.each(["", "\\placeholder{}", "\\frac{3}{\\placeholder{}}", "\\text{why}", "x^", "\\frac{1}", "\\pm 2", "(x+1", "\\foo"])("refuses %j", (latex) => {
    expect(latexToPlain(latex)).toBeNull();
  });

  it("reads subscripts as names", () => {
    expect(same("x_1+x_{12}", "x_1 + x_12", ["x_1", "x_12"])).toBe(true);
  });

  it("refuses an unknown command rather than guessing", () => {
    expect(value("\\mathbb{R}")).toBeNull();
  });
});

describe("every lesson's answers, written in the maths field", () => {
  // Each answer as TeX (via the same TeX the board shows), then read back, must still be the answer.
  for (const lesson of Object.values(lessons)) {
    for (const step of lesson.steps) {
      const a = step.answer;
      if (a.kind === "expression") {
        it(`${lesson.id}/${step.id}: ${a.target}`, () => {
          const tex = plainToTex(a.target)!;
          expect(tex).not.toBeNull();
          expect(checkAnswer(a, `$${tex}$`, state).ok).toBe(true);
          for (const m of a.misconceptions ?? []) {
            expect(checkAnswer(a, `$${plainToTex(m.expr)}$`, state)).toEqual({ ok: false, feedback: m.feedback, say: m.say });
          }
        });
      }
      if (a.kind === "number") {
        it(`${lesson.id}/${step.id}: ${a.target}`, () => {
          expect(checkAnswer(a, `$${a.target.toFixed(6)}$`, state).ok).toBe(true);
          for (const m of a.misconceptions ?? []) {
            expect(checkAnswer(a, `$${m.value.toFixed(6)}$`, state).feedback).toBe(m.feedback);
          }
        });
      }
    }
  }

  it("takes the forms people write the cubic swirl's answers in", () => {
    const steps = lessons["cubic-swirl"]!.steps;
    const curl = steps.find((s) => s.id === "curl")!.answer;
    const volume = steps.find((s) => s.id === "volume")!.answer;
    for (const tex of ["3x^2+3y^2", "3\\left(x^2+y^2\\right)", "3y^2+3x^2", "3\\cdot\\left(x^{2}+y^{2}\\right)"]) {
      expect(checkAnswer(curl, `$${tex}$`, state).ok, tex).toBe(true);
    }
    expect(checkAnswer(curl, "$3x^2-3y^2$", state).feedback).toMatch(/sign/);
    for (const tex of ["\\frac{3\\pi}{2}", "\\frac{3}{2}\\pi", "1.5\\pi", "4.712"]) {
      expect(checkAnswer(volume, `$${tex}$`, state).ok, tex).toBe(true);
    }
    expect(checkAnswer(volume, "$2\\pi$", state).feedback).toMatch(/extra \$r\$/);
  });

  it("takes the whirlpool's quotient in any of its shapes", () => {
    const curl = lessons["whirlpool-core"]!.steps.find((s) => s.id === "curl")!.answer;
    for (const tex of [
      "\\frac{y^2-x^2}{\\left(x^2+y^2\\right)^2}",
      "\\frac{-x^2+y^2}{x^4+2x^2y^2+y^4}",
      "-\\frac{x^2-y^2}{\\left(x^2+y^2\\right)^2}",
    ]) {
      expect(checkAnswer(curl, `$${tex}$`, state).ok, tex).toBe(true);
    }
    expect(checkAnswer(curl, "$\\frac{x^2-y^2}{(x^2+y^2)^2}$", state).feedback).toMatch(/order/);
  });

  it("takes an answer written as an equation by its right-hand side", () => {
    const curl = lessons["cubic-swirl"]!.steps.find((s) => s.id === "curl")!.answer;
    expect(checkAnswer(curl, "curl = 3x^2 + 3y^2", state).ok).toBe(true);
    expect(checkAnswer(curl, "dQ/dx - dP/dy = 3x^2 + 3y^2", state).ok).toBe(true);
    expect(checkAnswer(curl, "$\\operatorname{curl}\\mathbf{F}=3x^2+3y^2$", state).ok).toBe(true);
    expect(checkAnswer(curl, "$\\frac{\\partial Q}{\\partial x}-\\frac{\\partial P}{\\partial y}=3\\left(x^2+y^2\\right)$", state).ok).toBe(true);
  });

  it("marks an empty slot in the field as unreadable, not wrong", () => {
    const curl = lessons["cubic-swirl"]!.steps.find((s) => s.id === "curl")!.answer;
    expect(checkAnswer(curl, "$3x^2+\\placeholder{}$", state)).toMatchObject({ ok: false, unreadable: true });
  });
});

describe("plain typing keeps working", () => {
  const curl = lessons["cubic-swirl"]!.steps.find((s) => s.id === "curl")!.answer;
  it.each(["3x^2 + 3y^2", "3(x^2+y^2)", "3x²+3y²", "3*x*x + 3*y*y", "3xx + 3yy"])("accepts %s", (input) => {
    expect(checkAnswer(curl, input, state).ok).toBe(true);
  });

  it("reads a variable before brackets as multiplying, not as a function", () => {
    const shear = lessons["river-shear"]!.steps.find((s) => s.id === "curl")!.answer;
    expect(checkAnswer(shear, "y/2 - 1/2", state).ok).toBe(true);
    expect(sameExpression("y(1 - y)", "y - y^2", ["x", "y"])).toBe(true);
  });
});

describe("showing what the learner wrote", () => {
  it("sets a message that is all maths in display style", () => {
    expect(learnerTex("$\\frac{3\\pi}{2}$")).toBe("$\\displaystyle \\frac{3\\pi}{2}$");
    expect(learnerTex("3x^2 + 3y^2")).toBe("$\\displaystyle 3{ x}^{2}+3{ y}^{2}$");
    expect(learnerTex("(y^2-x^2)/(x^2+y^2)^2")).toContain("\\frac");
  });

  it("shows plain maths the way the checker read it", () => {
    expect(learnerTex("3pi/2")).toBe("$\\displaystyle \\frac{3\\pi}{2}$");
  });

  it("marks the maths inside words and leaves the words alone", () => {
    expect(learnerTex("is it 3x^2 + 3y^2?")).toBe("is it $3{ x}^{2}+3{ y}^{2}$?");
    expect(learnerTex("why is the x squared")).toBe("why is the x squared");
    expect(learnerTex("is it a bowl or a dome")).toBe("is it a bowl or a dome");
    expect(learnerTex("near the edge")).toBe("near the edge");
    expect(learnerTex("the x-axis, counter-clockwise")).toBe("the x-axis, counter-clockwise");
    expect(learnerTex("I got 2pi, then 4pi")).toBe("I got $2\\pi$, then $4\\pi$");
    expect(learnerTex("step 2 please")).toBe("step 2 please");
  });

  it("leaves words that happen to parse as maths alone", () => {
    expect(learnerTex("yes")).toBe("yes");
    expect(learnerTex("ok")).toBe("ok");
    expect(learnerTex("idk")).toBe("idk");
  });

  it("shows a line of working as an equation, with upright differentials", () => {
    expect(learnerTex("dQ/dx = 3x^2")).toBe("$\\displaystyle \\frac{\\mathrm{d}Q}{\\mathrm{d}x} = 3{ x}^{2}$");
    expect(learnerTex("r dr dtheta")).toBe("$\\displaystyle  r\\mathrm{d}r\\mathrm{d}\\theta$");
  });

  it("drops brackets the fraction bar makes redundant, and keeps the ones it needs", () => {
    expect(tidyTex("\\frac{\\left(y^2-x^2\\right)}{\\left(x^2+y^2\\right)^2}")).toBe("\\frac{y^2-x^2}{\\left(x^2+y^2\\right)^2}");
    expect(tidyTex("\\frac{\\left(a\\right)\\left(b\\right)}{\\left(c+d\\right)}")).toBe("\\frac{\\left(a\\right)\\left(b\\right)}{c+d}");
    expect(tidyTex("2\\left(x+1\\right)")).toBe("2\\left(x+1\\right)");
    expect(tidyTex("\\frac{1}{\\frac{\\left(x\\right)}{2}}")).toBe("\\frac{1}{\\frac{x}{2}}");
  });

  it("keeps TeX the learner wrote inside words", () => {
    expect(learnerTex("so it's $3r^2$ then")).toBe("so it's $3r^2$ then");
  });
});

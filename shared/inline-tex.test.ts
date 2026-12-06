import { describe, expect, it } from "vitest";
import { texParts } from "./inline-tex.ts";

const t = (value: string) => ({ kind: "text", value });
const m = (value: string) => ({ kind: "tex", value });

describe("splitting text and maths", () => {
  it("renders each paired formula", () => {
    expect(texParts("The curl is $3x^2$, so $r^2$ grows.")).toEqual([t("The curl is "), m("3x^2"), t(", so "), m("r^2"), t(" grows.")]);
  });

  it("keeps an escaped dollar as a dollar", () => {
    expect(texParts("It costs \\$5.")).toEqual([t("It costs $5.")]);
  });

  it("never shows the stray sign of an unclosed number", () => {
    expect(texParts("for each $10^\\circ$ of arc: about $0.17")).toEqual([t("for each "), m("10^\\circ"), t(" of arc: about 0.17")]);
  });

  it("renders an unclosed formula that reads as TeX up to the next space", () => {
    expect(texParts("so it's $\\frac{3\\pi}{2}. Nice.")).toEqual([t("so it's "), m("\\frac{3\\pi}{2}"), t(". Nice.")]);
  });

  it("holds back an unclosed formula while the reply is still streaming", () => {
    expect(texParts("The answer is $\\frac{3", { streaming: true })).toEqual([t("The answer is ")]);
    expect(texParts("The answer is $\\frac{3}{2}$", { streaming: true })).toEqual([t("The answer is "), m("\\frac{3}{2}")]);
  });

  it("drops an empty formula", () => {
    expect(texParts("a $$ b")).toEqual([t("a  b")]);
  });
});

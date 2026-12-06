import { describe, expect, test } from "vitest";
import { ReplyStream } from "./reply.ts";

/** Streams the pieces through and joins the result per channel. */
function split(...pieces: string[]) {
  const s = new ReplyStream();
  const out = [...pieces.flatMap((p) => s.push(p)), ...s.flush()];
  const said = out.filter((p) => p.channel === "say").map((p) => p.text).join("");
  const written = out.filter((p) => p.channel === "write").map((p) => p.text).join("");
  const noted = out.filter((p) => p.channel === "note").map((p) => p.text).join("");
  return noted ? { said, written, noted } : { said, written };
}

describe("what the tutor says and what it writes", () => {
  test("are split by their markers", () => {
    expect(split("SAY: Nice, half of it.\nWRITE: That's $\\partial Q/\\partial x$. Now the other piece?")).toEqual({
      said: "Nice, half of it.",
      written: "That's $\\partial Q/\\partial x$. Now the other piece?",
    });
  });

  test("markers split across pieces are still found", () => {
    expect(split("S", "AY", ": Look", " here.\nWR", "ITE", ":", " What do you see?")).toEqual({ said: "Look here.", written: "What do you see?" });
  });

  test("forgive case, spacing and blank lines", () => {
    expect(split("say:  Hmm.\n\n  Write : Check the sign.\nThen try again.")).toEqual({ said: "Hmm.", written: "Check the sign.\nThen try again." });
  });

  test("a reply without markers is all written", () => {
    expect(split("Saying it plainly: the curl grows.")).toEqual({ said: "", written: "Saying it plainly: the curl grows." });
  });

  test("words that start like a marker are just words", () => {
    expect(split("SAY: Sa", "me again.\nWRITE: Wr", "ite it as $3x^2$.")).toEqual({ said: "Same again.", written: "Write it as $3x^2$." });
  });

  test("notes for the board come after, and words starting like NOTE are just words", () => {
    expect(split("SAY: No", "pe, not quite.\nWRITE: Not the sign: the power.\nNO", "TE: $\\partial Q/\\partial x = 3x^2$")).toEqual({
      said: "Nope, not quite.",
      written: "Not the sign: the power.",
      noted: "$\\partial Q/\\partial x = 3x^2$",
    });
  });

  test("two parts of the same kind stay on separate lines", () => {
    expect(split("WRITE: Good.\nNOTE: $a = 1$\nNOTE: $b = 2$")).toEqual({ said: "", written: "Good.", noted: "$a = 1$\n$b = 2$" });
  });
});

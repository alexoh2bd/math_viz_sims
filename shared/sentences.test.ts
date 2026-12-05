import { describe, expect, test } from "vitest";
import { SentenceSplitter } from "./sentences.ts";

/** Streams pieces through; a piece that is a number places a cue with that id there. */
function split(pieces: (string | number)[]) {
  const out: { sentence: string; cues: { at: number; item: number }[] }[] = [];
  const s = new SentenceSplitter<number>((sentence, cues) => out.push({ sentence, cues }));
  for (const p of pieces) {
    if (typeof p === "number") s.cue(p);
    else s.push(p);
  }
  s.flush();
  return out;
}
const sentences = (pieces: string[]) => split(pieces).map((o) => o.sentence);

describe("sentences for the voice", () => {
  test("splits on sentence ends as text streams in", () => {
    expect(sentences(["Look at the ri", "m. What do you", " see? Tell me."])).toEqual(["Look at the rim.", "What do you see?", "Tell me."]);
  });

  test("does not split inside maths or decimals", () => {
    expect(sentences(["The volume is $4.712$. ", "Close to 4.7 units. Yes."])).toEqual(["The volume is $4.712$.", "Close to 4.7 units.", "Yes."]);
    expect(sentences(["Is it $a. b$? Maybe."])).toEqual(["Is it $a. b$?", "Maybe."]);
  });
});

describe("cues in the voice's sentences", () => {
  test("a cue travels with its sentence, with how far through it comes", () => {
    const out = split(["Look at ", 1, "this arrow. Which way", 2, " does it push?"]);
    expect(out.map((o) => o.sentence)).toEqual(["Look at this arrow.", "Which way does it push?"]);
    expect(out[0]!.cues).toEqual([{ at: 8 / 19, item: 1 }]);
    expect(out[1]!.cues).toEqual([{ at: 9 / 23, item: 2 }]);
  });

  test("a cue between sentences opens the next one", () => {
    const out = split(["First this. ", 1, "Then that."]);
    expect(out[1]).toEqual({ sentence: "Then that.", cues: [{ at: 0, item: 1 }] });
  });

  test("cues after the last words still come out, on an empty sentence", () => {
    const out = split(["All done.", 1]);
    expect(out.at(-1)).toEqual({ sentence: "All done.", cues: [{ at: 1, item: 1 }] });
    expect(split(["Done. ", 2]).at(-1)).toEqual({ sentence: "", cues: [{ at: 1, item: 2 }] });
  });
});

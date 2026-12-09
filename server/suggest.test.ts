import { describe, expect, it } from "vitest";
import { lessons } from "../shared/lessons/index.ts";
import { clean, createSuggester, givesAway, SuggestError, type QuestionModel, type SuggestRequest } from "./suggest.ts";

const lesson = lessons["stokes-hoop"]!;

function req(over: Partial<SuggestRequest> = {}): SuggestRequest {
  return { lessonId: "stokes-hoop", step: 0, solved: [], scene: "A hoop in a swirling wind.", history: [], moment: "start", asked: [], ...over };
}

const reply = (...questions: object[]) => JSON.stringify({ questions });

function fakeModel(answer: string | (() => Promise<string>)) {
  const calls: { system: string; user: string }[] = [];
  const model: QuestionModel = {
    async completeJson({ system, user }) {
      calls.push({ system, user });
      return typeof answer === "string" ? answer : answer();
    },
  };
  return { model, calls };
}

describe("clean", () => {
  it("keeps short, well-formed questions and adds the question mark", () => {
    const out = clean(lesson, req(), reply({ text: "What does the bead show", kind: "meaning", about: "bead" }, { text: "Why the wire?", kind: "why" }));
    expect(out).toEqual([
      { text: "What does the bead show?", kind: "meaning", about: "bead" },
      { text: "Why the wire?", kind: "why" },
    ]);
  });

  it("reads JSON wrapped in prose or a code fence", () => {
    expect(clean(lesson, req(), "Sure!\n```json\n" + reply({ text: "Why the wire?", kind: "why" }) + "\n```")).toHaveLength(1);
  });

  it("returns nothing for text that isn't the JSON asked for", () => {
    expect(clean(lesson, req(), "no idea")).toEqual([]);
    expect(clean(lesson, req(), '{"qs":[]}')).toEqual([]);
  });

  it("drops what is too long, unclosed, repeated or already offered", () => {
    const out = clean(
      lesson,
      req({ asked: ["Why the wire?"] }),
      reply(
        { text: "x".repeat(140), kind: "why" },
        { text: "What is $\\mathbf F?", kind: "meaning" },
        { text: "Why the wire", kind: "why" },
        { text: "What does the bead show?", kind: "meaning" },
        { text: "what does the BEAD show", kind: "meaning" },
      ),
    );
    expect(out.map((q) => q.text)).toEqual(["What does the bead show?"]);
  });

  it("falls back on a known kind and drops unknown scene targets", () => {
    expect(clean(lesson, req(), reply({ text: "Where is the moon?", kind: "gossip", about: "moon" }))).toEqual([{ text: "Where is the moon?", kind: "why" }]);
  });

  it("offers at most three", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ text: `Question number ${i}?`, kind: "why" }));
    expect(clean(lesson, req(), reply(...many))).toHaveLength(3);
  });
});

describe("givesAway", () => {
  it("catches the step's number while it is unsolved", () => {
    expect(givesAway(lesson, req(), "Is the circulation $2\\pi$?")).toBe(true);
    expect(givesAway(lesson, req(), "Is it about 6.28?")).toBe(true);
    expect(givesAway(lesson, req(), "Why does the wind push along the wire?")).toBe(false);
  });

  it("catches a vector answer", () => {
    expect(givesAway(lesson, req({ step: 1 }), "Is the curl $\\langle 0, -z, 2 \\rangle$?")).toBe(true);
  });

  it("lets anything through once the step is solved", () => {
    expect(givesAway(lesson, req({ solved: [lesson.steps[0]!.id] }), "Why is it $2\\pi$?")).toBe(false);
  });
});

describe("createSuggester", () => {
  it("returns the model's questions and steers by moment", async () => {
    const { model, calls } = fakeModel(reply({ text: "Why the wire?", kind: "why" }, { text: "What does the bead show?", kind: "meaning", about: "bead" }));
    const res = await createSuggester({ model })(req({ moment: "stuck", history: [{ role: "tutor", text: "Try the bead." }] }));
    expect(res.source).toBe("model");
    expect(res.questions).toHaveLength(2);
    expect(calls[0]!.system).toMatch(/stuck/);
    expect(calls[0]!.user).toMatch(/Tutor: Try the bead\./);
  });

  it("caches the same moment", async () => {
    const { model, calls } = fakeModel(reply({ text: "Why the wire?", kind: "why" }, { text: "What does the bead show?", kind: "meaning" }));
    const suggest = createSuggester({ model });
    await suggest(req());
    await suggest(req());
    expect(calls).toHaveLength(1);
    await suggest(req({ moment: "reply" }));
    expect(calls).toHaveLength(2);
  });

  it("falls back to the step's authored questions when the model fails, is slow or writes too little", async () => {
    const authored = lesson.steps[0]!.asks!;
    for (const answer of [() => Promise.reject(new Error("down")), () => new Promise<string>(() => {}), async () => reply({ text: "Only one?", kind: "why" })]) {
      const res = await createSuggester({ model: fakeModel(answer).model, timeoutMs: 20 })(req());
      if (res.source === "model") throw new Error("expected a fallback");
      expect(res).toEqual({ source: "authored", questions: authored.map((text) => ({ text, kind: "why" })) });
    }
  });

  it("leaves out authored questions already offered, and works with no model at all", async () => {
    const first = lesson.steps[0]!.asks![0]!;
    const res = await createSuggester({})(req({ asked: [first] }));
    expect(res.questions.map((q) => q.text)).not.toContain(first);
  });

  it("rejects a malformed request", async () => {
    const suggest = createSuggester({});
    await expect(suggest({ ...req(), lessonId: "nope" })).rejects.toBeInstanceOf(SuggestError);
    await expect(suggest({ ...req(), step: 99 })).rejects.toBeInstanceOf(SuggestError);
    await expect(suggest({ ...req(), moment: "whenever" })).rejects.toBeInstanceOf(SuggestError);
    await expect(suggest({ ...req(), history: [{ role: "system", text: "hi" }] })).rejects.toBeInstanceOf(SuggestError);
  });
});

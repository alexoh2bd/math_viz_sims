// "You could ask": two or three questions the learner could send next, offered
// above the composer for a learner who doesn't know what to ask. A click sends
// one as their own message; hovering one pulses the thing in the scene it's about.
// The questions come from /api/suggest in the background and are only ever an
// offer: when they're late, the moment has passed and they're dropped.

import type { ChatLine } from "./tutor.ts";

export type Moment = "start" | "reply" | "stuck" | "solved";
export type Suggestion = { text: string; kind: string; about?: string };
type SuggestTurn = { lessonId: string; step: number; solved: string[]; scene: string; history: ChatLine[]; moment: Moment; asked: string[] };

export async function fetchSuggestions(turn: SuggestTurn, signal: AbortSignal): Promise<{ questions: Suggestion[]; source: string } | null> {
  try {
    const res = await fetch("/api/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(turn), signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export class AskRow {
  private pending: AbortController | null = null;
  /** Offered or asked on this step, so they aren't offered again. */
  readonly asked: string[] = [];
  private list: HTMLElement;

  constructor(
    private root: HTMLElement,
    private on: {
      turn: (moment: Moment) => SuggestTurn | null;
      /** Whether the questions would still fit, now they've arrived. */
      stillFits: () => boolean;
      ask: (q: Suggestion, source: string) => void;
      hover: (about: string) => void;
      tex: (el: HTMLElement, text: string) => void;
      /** The row has appeared (the composer grew). */
      shown: () => void;
    },
  ) {
    const label = document.createElement("span");
    label.className = "asks-label";
    label.textContent = "You could ask";
    this.list = document.createElement("div");
    this.list.className = "asks-list";
    root.replaceChildren(label, this.list);
    root.hidden = true;
  }

  /** A new step: nothing offered yet. */
  reset() {
    this.asked.length = 0;
    this.hide();
  }

  hide() {
    this.pending?.abort();
    this.pending = null;
    this.root.hidden = true;
  }

  /** Asks for questions that fit this moment, and shows them if they still fit when they come. */
  async offer(moment: Moment) {
    this.hide();
    const turn = this.on.turn(moment);
    if (!turn) return;
    const pending = new AbortController();
    this.pending = pending;
    const res = await fetchSuggestions({ ...turn, asked: [...this.asked] }, pending.signal);
    if (this.pending !== pending || !res?.questions.length || !this.on.stillFits()) return;
    this.pending = null;
    this.show(res.questions, res.source);
  }

  private show(questions: Suggestion[], source: string) {
    this.list.replaceChildren(
      ...questions.map((q, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ask";
        b.dataset.kind = q.kind;
        b.style.animationDelay = `${i * 60}ms`;
        this.on.tex(b, q.text);
        // Clicking one leaves the caret where it was, in the composer.
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("pointerenter", () => q.about && this.on.hover(q.about));
        b.addEventListener("focus", () => q.about && this.on.hover(q.about));
        b.addEventListener("click", () => {
          this.hide();
          this.on.ask(q, source);
        });
        return b;
      }),
    );
    this.asked.push(...questions.map((q) => q.text));
    this.root.dataset.source = source;
    this.root.hidden = false;
    this.on.shown();
  }
}

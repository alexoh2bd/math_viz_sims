/** Something to do partway through a sentence: `at` is how far through it, 0 to 1. */
export type SentenceCue<T> = { at: number; item: T };

/**
 * Splits streamed text into sentences for the voice, without breaking inside
 * $maths$ or on decimals like 4.712. Call push() with each piece and flush() at the end.
 *
 * Cues placed between pieces travel with the sentence they fall in, with how far
 * through it they come, so whoever speaks the sentence can act on them on time.
 * Cues after the last words come out with flush(), on an empty sentence.
 */
export class SentenceSplitter<T = never> {
  private buffer = "";
  /** Cues waiting for their sentence, by position in the buffer. */
  private cues: { pos: number; item: T }[] = [];
  constructor(private readonly emit: (sentence: string, cues: SentenceCue<T>[]) => void) {}

  push(text: string) {
    this.buffer += text;
    let start = 0;
    let inMath = false;
    for (let i = 0; i < this.buffer.length; i++) {
      const ch = this.buffer[i]!;
      if (ch === "$") inMath = !inMath;
      if (inMath || !".?!".includes(ch)) continue;
      const next = this.buffer[i + 1];
      if (next === undefined) break; // can't tell yet whether the sentence ends here
      if (/\s/.test(next)) {
        this.send(start, i + 1);
        start = i + 1;
      }
    }
    this.buffer = this.buffer.slice(start);
    for (const c of this.cues) c.pos -= start;
  }

  /** Marks this point in the text, between the pieces pushed so far and the next. */
  cue(item: T) {
    this.cues.push({ pos: this.buffer.length, item });
  }

  flush() {
    this.send(0, this.buffer.length, true);
    this.buffer = "";
  }

  /** Emits buffer[start, end) with the cues that fall inside it (or, at the end, every cue left). */
  private send(start: number, end: number, last = false) {
    const raw = this.buffer.slice(start, end);
    const sentence = raw.trim();
    const lead = raw.length - raw.trimStart().length;
    const mine = this.cues.filter((c) => last || c.pos < end);
    this.cues = this.cues.filter((c) => !mine.includes(c));
    const cues = mine.map((c) => ({ at: sentence ? clamp((c.pos - start - lead) / sentence.length) : 1, item: c.item }));
    if (sentence || cues.length) this.emit(sentence, cues);
  }
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

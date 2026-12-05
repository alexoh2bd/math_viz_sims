/**
 * Splits streamed text into sentences for the voice, without breaking inside
 * $maths$ or on decimals like 4.712. Call push() with each piece and flush() at the end.
 */
export class SentenceSplitter {
  private buffer = "";
  constructor(private readonly emit: (sentence: string) => void) {}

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
        const sentence = this.buffer.slice(start, i + 1).trim();
        if (sentence) this.emit(sentence);
        start = i + 1;
      }
    }
    this.buffer = this.buffer.slice(start);
  }

  flush() {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (rest) this.emit(rest);
  }
}

/**
 * The tutor talks and writes at once, like a teacher at the board. Each reply
 * comes in parts, each starting on its own line:
 *
 *   SAY: Hmm, look at the sign again.
 *   WRITE: You subtracted $\partial P/\partial y = -3y^2$. What is minus a negative?
 *   NOTE: $\partial Q/\partial x = 3x^2$
 *
 * The voice speaks SAY (a few words that react and steer); the chat shows WRITE
 * (the explanation); NOTE, which is optional, puts a line on the learner's board,
 * one note per line. Text before any marker counts as written.
 */
export type Channel = "say" | "write" | "note";
export type ReplyPiece = { channel: Channel; text: string };

const MARKER = /^[ \t]*(say|write|note)[ \t]*:[ \t]*/i;
/** A line so far that could still turn into a marker: "", "SA", " WRIT", "say ", "NOT". */
const PARTIAL_MARKER = /^[ \t]*(s(a(y[ \t]*)?)?|w(r(i(t(e[ \t]*)?)?)?)?|n(o(t(e[ \t]*)?)?)?)?$/i;

/** Splits a streamed reply into what is said, written and noted, as it arrives. */
export class ReplyStream {
  private buffer = "";
  private channel: Channel = "write";
  private atLineStart = true;
  /** Line breaks held back: dropped before a marker or at the end, kept inside a part. */
  private breaks = "";
  /** Just past a marker: spaces still to come belong to it, not the text. */
  private afterMarker = false;
  /** Text has come in the current part, since its marker. */
  private partHasText = false;

  push(chunk: string): ReplyPiece[] {
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): ReplyPiece[] {
    const out = this.drain(true);
    this.breaks = "";
    return out;
  }

  private drain(end: boolean): ReplyPiece[] {
    const out: ReplyPiece[] = [];
    const emit = (text: string) => {
      if (!text) return;
      const last = out.at(-1);
      if (last?.channel === this.channel) last.text += text;
      else out.push({ channel: this.channel, text });
    };
    while (this.buffer) {
      if (this.atLineStart) {
        const m = MARKER.exec(this.buffer);
        if (m) {
          const channel = m[1]!.toLowerCase() as Channel;
          // A second part of the same kind ("NOTE: a" then "NOTE: b") stays on its own line.
          this.breaks = channel === this.channel && this.partHasText ? "\n" : "";
          this.channel = channel;
          this.partHasText = false;
          this.buffer = this.buffer.slice(m[0].length);
          this.atLineStart = false;
          this.afterMarker = true;
          continue;
        }
        // Wait for the rest of a line that might still be a marker.
        if (!end && !this.buffer.includes("\n") && PARTIAL_MARKER.test(this.buffer)) break;
        this.atLineStart = false;
      }
      if (this.afterMarker) {
        this.buffer = this.buffer.replace(/^[ \t]+/, "");
        if (!this.buffer) break;
        this.afterMarker = false;
      }
      const nl = this.buffer.indexOf("\n");
      const line = nl < 0 ? this.buffer : this.buffer.slice(0, nl);
      this.buffer = nl < 0 ? "" : this.buffer.slice(nl + 1);
      if (line.trim()) {
        emit(this.breaks + line);
        this.breaks = "";
        this.partHasText = true;
      }
      if (nl >= 0) {
        this.breaks += "\n";
        this.atLineStart = true;
      }
    }
    return out;
  }
}

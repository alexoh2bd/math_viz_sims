// Text with maths between dollar signs, split into what to render as maths and
// what to show as words. The tutor model sometimes leaves a dollar sign unpaired
// ("about $0.17"), and while a reply streams in the closing one hasn't arrived
// yet; neither should ever show a raw "$" or half a formula.

export type TexPart = { kind: "text" | "tex"; value: string };

/** TeX that needs rendering: a command, a power or subscript, or a group. */
const LOOKS_LIKE_TEX = /[\\^_{}]/;

/**
 * Splits `text` into words and maths. `\$` is a literal dollar sign. An unpaired
 * `$` is handled by `streaming`: while the text is still arriving, what follows
 * it is held back until the formula closes; once it is final, the unclosed
 * formula is taken to run to the next space, and shown as maths if it reads as
 * TeX ("$10^\circ"), else as words without the stray sign ("$0.17" → "0.17").
 */
export function texParts(text: string, opts: { streaming?: boolean } = {}): TexPart[] {
  const parts: TexPart[] = [];
  const push = (kind: TexPart["kind"], value: string) => {
    if (!value) return;
    const last = parts.at(-1);
    if (last && last.kind === kind && kind === "text") last.value += value;
    else parts.push({ kind, value });
  };
  let i = 0;
  let words = "";
  while (i < text.length) {
    if (text.startsWith("\\$", i)) {
      words += "$";
      i += 2;
      continue;
    }
    if (text[i] !== "$") {
      words += text[i++];
      continue;
    }
    const close = closingDollar(text, i + 1);
    if (close > i + 1) {
      push("text", words);
      words = "";
      push("tex", text.slice(i + 1, close));
      i = close + 1;
      continue;
    }
    if (close === i + 1) {
      // "$$": an empty formula; nothing to show.
      i += 2;
      continue;
    }
    // Unpaired.
    push("text", words);
    words = "";
    if (opts.streaming) return parts;
    const rest = text.slice(i + 1);
    const run = /^\S*/.exec(rest)![0];
    const trail = /[.,;:!?)]*$/.exec(run)![0];
    const body = run.slice(0, run.length - trail.length);
    if (LOOKS_LIKE_TEX.test(body)) {
      push("tex", body);
      words = trail;
    } else {
      words = run;
    }
    i += 1 + run.length;
  }
  push("text", words);
  return parts;
}

/** Where the `$` that closes a formula opened before `from` is, or -1. */
function closingDollar(text: string, from: number): number {
  for (let j = from; j < text.length; j++) {
    if (text[j] === "\\") j++;
    else if (text[j] === "$") return j;
  }
  return -1;
}

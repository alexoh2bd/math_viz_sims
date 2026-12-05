/**
 * Reads an answer said (or typed) in words as maths the answer checker
 * understands: "three pi over two" → "3 pi / 2", "3x squared plus 3y squared"
 * → "3x ^2 + 3y ^2". Text that isn't maths passes through and stays unreadable.
 */
export function spokenToMath(text: string): string {
  let s = ` ${text.toLowerCase().replace(/[,!?]/g, " ").replace(/\.(?!\d)/g, " ")} `;

  // Lead-ins people put before an answer.
  s = s.replace(/^\s*((i think|i guess|maybe|so|um|uh|well|it's|it is|is it|the answer is|the \w+ is|answer)\s+)+/, " ");

  s = replaceNumberWords(s);

  const phrases: [RegExp, string][] = [
    [/\bto the power of (\S+)/g, "^$1"],
    [/\bto the (\d+)(st|nd|rd|th)?( power)?\b/g, "^$1"],
    [/\bsquared\b/g, "^2"],
    [/\bcubed\b/g, "^3"],
    [/\b(multiplied by|times)\b/g, "*"],
    [/\b(divided by|over)\b/g, "/"],
    [/\bplus\b/g, "+"],
    [/\b(minus|negative)\b/g, "-"],
    [/\bpie?\b/g, "pi"],
  ];
  for (const [re, to] of phrases) s = s.replace(re, ` ${to} `);
  return s.replace(/\s+/g, " ").trim();
}

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINAL: Record<string, number> = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };

/** "forty two point seven one" → "42.71"; "to the fourth" → "to the 4". */
function replaceNumberWords(s: string): string {
  const words = s.split(/\s+/);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w === "the" && words[i - 1] === "to" && ORDINAL[words[i + 1] ?? ""] !== undefined) {
      out.push("the", String(ORDINAL[words[i + 1]!]));
      i++;
      continue;
    }
    let n: number | undefined;
    if (w in TENS) {
      n = TENS[w]!;
      const next = words[i + 1] ?? "";
      if (next in UNITS && UNITS[next]! < 10) (n += UNITS[next]!), i++;
    } else if (w in UNITS && !(w === "oh" && !/^\d|point/.test(out.at(-1) ?? ""))) {
      n = UNITS[w]!;
    } else if (/^\d+(\.\d+)?$/.test(w)) {
      n = Number(w);
    }
    if (n === undefined) {
      out.push(w);
      continue;
    }
    let num = String(n);
    if (words[i + 1] === "point") {
      let digits = "";
      let j = i + 2;
      for (; j < words.length; j++) {
        const d = words[j]!;
        if (d in UNITS && UNITS[d]! < 10) digits += UNITS[d];
        else if (/^\d+$/.test(d)) digits += d;
        else break;
      }
      if (digits) {
        num += `.${digits}`;
        i = j - 1;
      }
    }
    out.push(num);
  }
  return out.join(" ");
}

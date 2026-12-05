/**
 * Turns tutor text (prose with inline $TeX$) into words a text-to-speech voice
 * reads naturally: "$3x^2 + 3y^2$" becomes "3 x squared plus 3 y squared".
 */
export function toSpeech(text: string): string {
  const spoken = text
    .split(/(\$[^$]+\$)/)
    .map((part) => (part.startsWith("$") && part.endsWith("$") && part.length > 1 ? texToWords(part.slice(1, -1)) : part))
    .join("");
  return spoken
    .replace(/\s+/g, " ")
    .replace(/\s+([,.:;?!])/g, "$1")
    .trim();
}

const ORDINALS = ["zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const SYMBOLS: Record<string, string> = {
  pi: "pi", partial: "partial", cdot: "times", times: "times", approx: "is about", infty: "infinity",
  theta: "theta", alpha: "alpha", beta: "beta", lambda: "lambda", omega: "omega", nabla: "del",
  le: "is at most", leq: "is at most", ge: "is at least", geq: "is at least", ne: "is not", neq: "is not",
};
const IGNORED = new Set(["displaystyle", "left", "right", "quad", "qquad"]);
const OPERATORS: Record<string, string> = { "+": "plus", "-": "minus", "=": "equals", "<": "is less than", ">": "is greater than", "/": "over" };

/** A small recursive reader for the TeX the lessons use; unknown commands are read by name. */
export function texToWords(tex: string): string {
  let i = 0;
  const words: string[] = [];

  const readCommand = () => {
    i++; // backslash
    const m = /^[A-Za-z]+/.exec(tex.slice(i));
    if (!m) {
      i++; // \, \; \! \  and similar spacing
      return "";
    }
    i += m[0].length;
    return m[0];
  };

  const skipSpace = () => {
    while (tex[i] === " ") i++;
  };

  /** One argument: a {group}, a \command, or a single character. */
  const readArg = (): string => {
    skipSpace();
    const ch = tex[i];
    if (ch === undefined) return "";
    if (ch === "{") {
      i++;
      return readSequence("}");
    }
    if (ch === "\\") {
      const name = readCommand();
      return name ? speakCommand(name) : "";
    }
    i++;
    return speakAtom(ch);
  };

  const power = (exp: string) => {
    if (exp === "2") return "squared";
    if (exp === "3") return "cubed";
    if (/^\d$/.test(exp)) return `to the ${ORDINALS[Number(exp)]}`;
    return `to the power ${exp}`;
  };

  const integral = (kind: string) => {
    let lower = "", upper = "";
    for (;;) {
      skipSpace();
      if (tex[i] === "_") (i++, (lower = readArg()));
      else if (tex[i] === "^") (i++, (upper = readArg()));
      else break;
    }
    if (kind === "oint") return `the integral around ${lower || "the curve"} of`;
    if (kind === "iint") return `the double integral over ${lower || "the region"} of`;
    return lower && upper ? `the integral from ${lower} to ${upper} of` : "the integral of";
  };

  const speakCommand = (name: string): string => {
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const a = readArg(), b = readArg();
      return `${a} over ${b}`;
    }
    if (name === "sqrt") return `the square root of ${readArg()}`;
    if (name === "mathbf" || name === "mathrm" || name === "text" || name === "operatorname" || name === "vec") return readArg();
    if (name === "int" || name === "iint" || name === "oint") return integral(name);
    if (IGNORED.has(name)) return "";
    return SYMBOLS[name] ?? name;
  };

  const speakAtom = (ch: string): string => {
    if (/[A-Za-z0-9]/.test(ch)) return ch;
    if (ch in OPERATORS) return OPERATORS[ch]!;
    if (ch === "," || ch === ".") return ch;
    return ""; // brackets and anything else are left to the pauses around them
  };

  function readSequence(close?: string): string {
    const out: string[] = [];
    while (i < tex.length) {
      const ch = tex[i]!;
      if (close && ch === close) {
        i++;
        break;
      }
      if (ch === "\\") {
        const name = readCommand();
        if (name) out.push(speakCommand(name));
      } else if (ch === "{") {
        i++;
        out.push(readSequence("}"));
      } else if (ch === "^") {
        i++;
        out.push(power(readArg()));
      } else if (ch === "_") {
        i++;
        out.push(readArg());
      } else if (/[0-9]/.test(ch)) {
        const m = /^\d+(\.\d+)?/.exec(tex.slice(i))!;
        i += m[0].length;
        out.push(m[0]);
      } else if (ch === "-" && out.length === 0) {
        i++;
        out.push("minus");
      } else {
        i++;
        out.push(speakAtom(ch));
      }
    }
    return out.filter(Boolean).join(" ");
  }

  words.push(readSequence());
  return words.join(" ");
}

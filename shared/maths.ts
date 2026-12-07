import type { MathNode } from "mathjs";
import { parse } from "./mathjs.ts";

// How the learner's maths gets from what they wrote to what the answer checker
// reads and what everyone sees. A learner writes maths in one of two forms:
//
// - TeX between dollar signs, from the maths field: "$\frac{3\pi}{2}$". The same
//   form the lessons and the tutor use for their own maths.
// - Plain typing or speech: "3pi/2", "3x^2 + 3y^2", "three pi over two".
//
// The checker reads plain maths (mathjs syntax); `toPlainMaths` turns either form
// into it. `learnerTex` turns either form into text with its maths marked as TeX,
// so it renders the same way in the chat, on the board and in the teacher's replay.

/** Accept the symbols people type or paste: π, ², ×, a Unicode minus. */
export function normaliseSymbols(input: string): string {
  return input
    .replaceAll("π", "pi")
    .replaceAll("²", "^2")
    .replaceAll("³", "^3")
    .replaceAll("⁴", "^4")
    .replaceAll("×", "*")
    .replaceAll("·", "*")
    .replaceAll("÷", "/")
    .replaceAll("−", "-")
    .trim();
}

/** A message that is a single piece of TeX between dollar signs, and nothing else. */
const ONLY_TEX = /^\s*\$([^$]+)\$\s*$/;

/**
 * What the answer checker should read for a message: the TeX converted to plain
 * maths, or plain text as it is. Null when the message is TeX that isn't maths
 * the checker can read (an empty slot, a command it doesn't know).
 */
export function toPlainMaths(message: string): string | null {
  const tex = ONLY_TEX.exec(message);
  return tex ? latexToPlain(tex[1]!) : message;
}

// ---------- TeX to plain maths ----------

type Tok = { t: string };

/** Commands that are just spacing or styling. */
const IGNORED = new Set(["\\,", "\\;", "\\:", "\\!", "\\ ", "\\quad", "\\qquad", "\\displaystyle", "\\textstyle", "\\limits", "\\nonumber"]);
/** Commands that stand for a value. */
const VALUES: Record<string, string> = {
  "\\pi": "pi", "\\infty": "Infinity", "\\exponentialE": "e",
  "\\theta": "theta", "\\alpha": "alpha", "\\beta": "beta", "\\phi": "phi", "\\varphi": "phi", "\\rho": "rho", "\\omega": "omega", "\\tau": "tau",
};
/** Functions, by the name TeX gives them, as mathjs names them. */
const FUNCTIONS: Record<string, string> = {
  sin: "sin", cos: "cos", tan: "tan", sec: "sec", csc: "csc", cot: "cot",
  arcsin: "asin", arccos: "acos", arctan: "atan", sinh: "sinh", cosh: "cosh", tanh: "tanh",
  exp: "exp", ln: "log", log: "log10", abs: "abs", sqrt: "sqrt",
};
const MULTIPLY = new Set(["*", "\\cdot", "\\times", "\\ast"]);
const DIVIDE = new Set(["/", "\\div"]);
const FRACTIONS = new Set(["\\frac", "\\dfrac", "\\tfrac", "\\cfrac"]);
const OPEN: Record<string, string> = { "(": ")", "[": "]", "\\lbrack": "\\rbrack", "\\{": "\\}", "\\lbrace": "\\rbrace" };

function tokenize(latex: string): Tok[] {
  const s = normaliseSymbols(latex).replaceAll("{,}", ".").replaceAll("~", " ");
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "\\") {
      const word = /^\\[a-zA-Z]+/.exec(s.slice(i));
      const t = word ? word[0] : s.slice(i, i + 2);
      i += t.length;
      if (!IGNORED.has(t)) out.push({ t });
    } else if (/[0-9.]/.test(c)) {
      const n = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!n) throw new Error("stray dot");
      out.push({ t: n[0] });
      i += n[0].length;
    } else {
      out.push({ t: c });
      i++;
    }
  }
  return out;
}

const isNumber = (t: string) => /^(\d+\.?\d*|\.\d+)$/.test(t);
const isLetter = (t: string) => /^[a-zA-Z]$/.test(t);

class TexReader {
  private i = 0;
  /** How many |...| bars are open, so a bar knows whether it opens or closes. */
  private bars = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(k = 0) {
    return this.toks[this.i + k]?.t;
  }
  private next() {
    const t = this.toks[this.i++]?.t;
    if (t === undefined) throw new Error("ran out");
    return t;
  }
  private expect(t: string) {
    if (this.next() !== t) throw new Error(`expected ${t}`);
  }

  /** The whole input. */
  read(): string {
    const value = this.sum();
    if (this.peek() !== undefined) throw new Error(`unexpected ${this.peek()}`);
    return value;
  }

  private sum(): string {
    let left = this.product();
    for (;;) {
      const t = this.peek();
      if (t !== "+" && t !== "-" && t !== "\\pm") return left;
      if (t === "\\pm") throw new Error("±");
      this.next();
      left = `(${left} ${t} ${this.product()})`;
    }
  }

  private product(): string {
    let left = this.signed();
    for (;;) {
      const t = this.peek();
      if (t !== undefined && MULTIPLY.has(t)) {
        this.next();
        left = `(${left} * ${this.signed()})`;
      } else if (t !== undefined && DIVIDE.has(t)) {
        this.next();
        left = `(${left} / ${this.signed()})`;
      } else if (this.startsFactor()) {
        // Written side by side: 3x, 2\pi, x(x+1), \frac12 x.
        left = `(${left} * ${this.power()})`;
      } else {
        return left;
      }
    }
  }

  private signed(): string {
    const t = this.peek();
    if (t === "-") {
      this.next();
      return `(-${this.signed()})`;
    }
    if (t === "+") {
      this.next();
      return this.signed();
    }
    return this.power();
  }

  /** A factor with any powers, subscripts and factorials after it. */
  private power(): string {
    let base = this.primary();
    for (;;) {
      const t = this.peek();
      if (t === "^") {
        this.next();
        base = `(${base} ^ ${this.argument()})`;
      } else if (t === "!") {
        this.next();
        base = `(${base})!`;
      } else {
        return base;
      }
    }
  }

  /** What a TeX command or ^ takes: a {group}, or the single token after it (x^23 is x² times 3). */
  private argument(): string {
    const t = this.peek();
    if (t === "{") return this.group();
    if (t !== undefined && isNumber(t) && t.length > 1) {
      // Split the number: TeX takes its first digit only.
      this.toks[this.i] = { t: t.slice(1) };
      if (t.slice(1).startsWith(".")) throw new Error("ambiguous digits");
      return t[0]!;
    }
    return this.primary();
  }

  private group(): string {
    this.expect("{");
    if (this.peek() === "}") throw new Error("empty group");
    const v = this.sum();
    this.expect("}");
    return `(${v})`;
  }

  /** Whether the next token starts a factor written straight after another one. */
  private startsFactor(): boolean {
    const t = this.peek();
    if (t === undefined) return false;
    if (t === "|" || t === "\\vert") return this.bars === 0;
    return (
      isNumber(t) || isLetter(t) || t in OPEN || t === "{" || t === "\\left" || t === "\\lvert" ||
      t in VALUES || FRACTIONS.has(t) || t === "\\sqrt" || t === "\\operatorname" || t === "\\mathrm" || t === "\\mathit" ||
      t.slice(1) in FUNCTIONS
    );
  }

  private primary(): string {
    const t = this.next();
    if (isNumber(t)) return t;
    if (isLetter(t)) return this.subscripted(t);
    if (t in VALUES) return VALUES[t]!;
    if (t === "{") {
      this.i--;
      return this.group();
    }
    if (t in OPEN) return this.fenced(OPEN[t]!);
    if (t === "\\left") return this.leftRight();
    if (t === "|" || t === "\\vert" || t === "\\lvert") return this.bar(t === "\\lvert" ? "\\rvert" : t);
    if (FRACTIONS.has(t)) {
      const top = this.argument();
      const bottom = this.argument();
      return `(${top} / ${bottom})`;
    }
    if (t === "\\sqrt") {
      if (this.peek() === "[") {
        this.next();
        const n = this.sum();
        this.expect("]");
        return `nthRoot(${this.argument()}, ${n})`;
      }
      return `sqrt(${this.argument()})`;
    }
    if (t === "\\operatorname" || t === "\\mathrm" || t === "\\mathit") return this.named(this.word());
    if (t.slice(1) in FUNCTIONS) return this.applied(t.slice(1));
    throw new Error(`can't read ${t}`);
  }

  /** x_1 or x_{12}: one name. */
  private subscripted(letter: string): string {
    if (this.peek() !== "_") return letter;
    this.next();
    const sub = this.peek() === "{" ? this.word() : this.next();
    if (!/^[a-zA-Z0-9]+$/.test(sub)) throw new Error("subscript");
    return `${letter}_${sub}`;
  }

  /** The letters and digits inside a {group}, as one word. */
  private word(): string {
    this.expect("{");
    let w = "";
    while (this.peek() !== "}") w += this.next();
    this.next();
    return w;
  }

  /** A name written as \operatorname{...}: a function, or a single letter. */
  private named(w: string): string {
    if (w in FUNCTIONS) return this.applied(w);
    if (isLetter(w)) return w;
    throw new Error(`unknown name ${w}`);
  }

  /** A function and its argument: \sin(x), \sin x, \sin^2 x, \log_2 8. */
  private applied(name: string): string {
    let base: string | null = null;
    if (name === "log" && this.peek() === "_") {
      this.next();
      base = this.argument();
    }
    let power: string | null = null;
    if (this.peek() === "^") {
      this.next();
      power = this.argument();
    }
    // A bracketed argument is the whole argument; otherwise it runs over the factors
    // written after it, up to the next operator or function: \sin 2x is sin(2x).
    let arg: string;
    const t = this.peek();
    if (t !== undefined && (t in OPEN || t === "\\left")) {
      arg = this.power();
    } else {
      arg = this.power();
      while (this.startsFactor() && !(this.peek()!.slice(1) in FUNCTIONS)) arg = `(${arg} * ${this.power()})`;
    }
    const fn = name === "log" && base ? `log(${arg}, ${base})` : `${FUNCTIONS[name]}(${arg})`;
    return power ? `(${fn} ^ ${power})` : fn;
  }

  private fenced(close: string): string {
    const v = this.sum();
    this.expect(close);
    return `(${v})`;
  }

  /** \left( ... \right), \left| ... \right|, \left[ ... \right] and so on. */
  private leftRight(): string {
    const open = this.next();
    const closeOf: Record<string, string> = { "(": ")", "[": "]", "\\lbrack": "\\rbrack", "\\{": "\\}", "\\lbrace": "\\rbrace", "|": "|", "\\vert": "\\vert", "\\lvert": "\\rvert" };
    const close = closeOf[open];
    if (!close) throw new Error(`can't read \\left${open}`);
    const abs = open === "|" || open === "\\vert" || open === "\\lvert";
    if (abs) this.bars++;
    const v = this.sum();
    if (abs) this.bars--;
    this.expect("\\right");
    this.expect(close);
    return abs ? `abs(${v})` : `(${v})`;
  }

  private bar(close: string): string {
    this.bars++;
    const v = this.sum();
    this.bars--;
    this.expect(close);
    return `abs(${v})`;
  }
}

/** TeX (as a maths field writes it) as plain maths the checker reads, or null if it isn't maths it can read. */
export function latexToPlain(latex: string): string | null {
  try {
    // An equation counts as its right-hand side, whatever the left says: "\operatorname{curl}F = 3r^2".
    const all = tokenize(latex);
    let depth = 0;
    let start = 0;
    all.forEach((k, i) => {
      if (k.t === "{") depth++;
      if (k.t === "}") depth--;
      if (k.t === "=" && depth === 0) start = i + 1;
    });
    const toks = all.slice(start);
    if (!toks.length || toks.some((k) => k.t === "\\placeholder" || k.t === "\\text")) return null;
    return new TexReader(toks).read();
  } catch {
    return null;
  }
}

// ---------- plain maths to TeX, for showing ----------

/** Names that read as maths even though they are more than one letter. */
const MATH_NAMES = new Set(["pi", "e", "theta", "alpha", "beta", "phi", "rho", "omega", "tau", "Infinity"]);
const MATH_FUNCTIONS = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "asin", "acos", "atan", "sinh", "cosh", "tanh", "exp", "log", "ln", "sqrt", "abs", "nthRoot", "log10"]);

/** A single letter, run-together variables ("xy"), a differential ("dx", "dQ", "dtheta"), or a known constant. */
const isMathName = (name: string): boolean =>
  MATH_NAMES.has(name) || /^[a-zA-Z]$/.test(name) || /^[xyz]{2,3}$/.test(name) || /^d([xyzrtsuvAPQSV]|theta|phi)$/.test(name);

/**
 * Whether a parsed expression reads as maths rather than words: its names are
 * maths names (see isMathName) and its functions known ones. "near the edge"
 * parses too, but its names are words.
 */
function readsAsMaths(node: MathNode): boolean {
  let ok = true;
  node.traverse((n, path, parent) => {
    switch (n.type) {
      case "SymbolNode": {
        const name = (n as unknown as { name: string }).name;
        const isFunctionName = parent?.type === "FunctionNode" && path === "fn";
        if (isFunctionName ? !MATH_FUNCTIONS.has(name) : !isMathName(name)) ok = false;
        break;
      }
      case "ConstantNode":
        if (typeof (n as unknown as { value: unknown }).value !== "number") ok = false;
        break;
      case "OperatorNode":
      case "ParenthesisNode":
      case "FunctionNode":
      case "AssignmentNode":
        break;
      default:
        ok = false;
    }
  });
  return ok;
}

/** Plain maths as TeX, exactly as the checker reads it ("1/2x" shows as ½x), or null if it isn't maths. */
export function plainToTex(text: string): string | null {
  const s = normaliseSymbols(text);
  if (!s || /[$\\{}[\];:'"?,]/.test(s)) return null;
  // An equation shows each side: "dQ/dx = 3x^2".
  const sides = s.split(/(?<![<>=!])=(?!=)/);
  if (sides.length > 1) {
    const tex = sides.map((side) => (side.trim() ? plainToTex(side) : null));
    return tex.every((t) => t !== null) ? tex.join(" = ") : null;
  }
  try {
    const node = parse(s);
    if (!readsAsMaths(node)) return null;
    const tex = node.toTex({
      implicit: "hide",
      parenthesis: "auto",
      // A differential is an upright d and its variable: dθ, not the name "dtheta".
      handler: (n: MathNode) => {
        const name = n.type === "SymbolNode" ? (n as unknown as { name: string }).name : "";
        return /^d./.test(name) && !MATH_NAMES.has(name) && name.length > 1 && isMathName(name)
          ? `\\mathrm{d}${name.length > 2 ? `\\${name.slice(1)}` : name.slice(1)}`
          : undefined;
      },
    });
    // mathjs puts a ~ (a wide space) between factors written side by side; TeX needs none.
    return tex.replaceAll("~", "");
  } catch {
    return null;
  }
}

/**
 * Drops brackets the fraction bar makes redundant: typing "(a+b)/c" in the maths
 * field gives \frac{\left(a+b\right)}{c}, which shows as (a+b) over c.
 */
export function tidyTex(tex: string): string {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    const frac = /^\\d?frac(?=\{)/.exec(tex.slice(i));
    const top = frac ? group(tex, i + frac[0].length) : null;
    const bottom = top ? group(tex, top.end) : null;
    if (!frac || !top || !bottom) {
      out += tex[i++];
      continue;
    }
    out += `${frac[0]}{${unwrap(tidyTex(top.inner))}}{${unwrap(tidyTex(bottom.inner))}}`;
    i = bottom.end;
  }
  return out;
}

/** The {group} starting at `at`: what is inside it, and where it ends. */
function group(tex: string, at: number): { inner: string; end: number } | null {
  if (tex[at] !== "{") return null;
  let depth = 0;
  for (let j = at; j < tex.length; j++) {
    if (tex[j] === "{") depth++;
    else if (tex[j] === "}" && --depth === 0) return { inner: tex.slice(at + 1, j), end: j + 1 };
  }
  return null;
}

/** \left(a+b\right) as a+b, when the brackets wrap all of it. */
function unwrap(tex: string): string {
  const inner = tex.startsWith("\\left(") && tex.endsWith("\\right)") ? tex.slice("\\left(".length, -"\\right)".length) : null;
  return inner !== null && balanced(inner) ? inner : tex;
}

/** Whether every \left in a piece of TeX is closed by a \right inside it. */
function balanced(tex: string): boolean {
  let depth = 0;
  for (const m of tex.matchAll(/\\(left|right)/g)) {
    depth += m[1] === "left" ? 1 : -1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** A run of words that could be maths: a formula's characters, with an operator, a power or a digit next to a letter. */
const MATHY_TOKEN = /^[0-9a-zA-Z^*/+\-().=<>π²³×·−]+$/;
const OPERATOR_TOKEN = /^[+\-*/=<>×·−]$/;
const LOOKS_LIKE_A_FORMULA = /[\^*/=+\-−×·()²³]|\d[a-zA-Z]|[a-zA-Z]\d/;

/**
 * The learner's words with their maths marked as TeX between dollar signs, for
 * showing: "$\frac{3\pi}{2}$" and "3pi/2" both render as the fraction, and
 * "is it 3x^2 + 3y^2?" renders its formula and keeps its words. A message that
 * is all maths is set in display style, like an answer written on its own line.
 */
export function learnerTex(text: string): string {
  const only = ONLY_TEX.exec(text);
  if (only) return `$\\displaystyle ${tidyTex(only[1]!.trim())}$`;
  if (text.includes("$")) return text;
  const whole = plainToTex(text);
  if (whole !== null) return `$\\displaystyle ${whole}$`;

  // Mark each run of formula-like words that reads as maths, leaving the rest as words.
  const parts = text.split(/(\s+)/);
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (!run.length) return;
    // A run keeps its trailing punctuation outside the maths: "3x^2?" → "$3x^{2}$?".
    const joined = run.join("");
    const trail = /[?,.!;:]*$/.exec(joined)![0];
    const body = joined.slice(0, joined.length - trail.length);
    const lead = /^\s*/.exec(body)![0];
    const core = body.trim();
    const tex = LOOKS_LIKE_A_FORMULA.test(core) ? plainToTex(core) : null;
    out.push(tex === null ? joined : `${lead}$${tex}$${trail}`);
    run = [];
  };
  for (const part of parts) {
    const bare = part.replace(/[?,.!;:]+$/, "");
    const mathy = part.trim() !== "" && (MATHY_TOKEN.test(bare) && (LOOKS_LIKE_A_FORMULA.test(bare) || /^[a-zA-Z]$/.test(bare) || OPERATOR_TOKEN.test(bare)));
    if (/^\s+$/.test(part)) {
      if (run.length) run.push(part);
      else out.push(part);
    } else if (mathy) {
      run.push(part);
      // Punctuation ends a run: "3x^2, or 3y^2" is two formulas.
      if (bare !== part) flush();
    } else {
      // Trailing spaces in the run belong to the words after it.
      const spaces: string[] = [];
      while (run.length && /^\s+$/.test(run.at(-1)!)) spaces.unshift(run.pop()!);
      flush();
      out.push(...spaces, part);
    }
  }
  const spaces: string[] = [];
  while (run.length && /^\s+$/.test(run.at(-1)!)) spaces.unshift(run.pop()!);
  flush();
  out.push(...spaces);
  return out.join("");
}

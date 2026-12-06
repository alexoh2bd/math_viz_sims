import { CaseSensitive, createElement, type IconNode, Radical } from "lucide";
import type { MathfieldElement } from "mathlive";
import { plainToTex, tidyTex } from "../../shared/maths.ts";

// Where the learner writes: one box that takes maths or words.
//
// - Maths: a maths field (MathLive). Typing "x^2" or "(a+b)/c" builds the
//   formula as you go, the way it will look; on a phone a maths keypad opens.
//   Its message is TeX between dollar signs, the same form the lessons use.
// - Words: a plain text box, for questions and thoughts. Typed maths still works
//   there ("3x^2 + 3y^2"), and still renders once sent.
//
// The button at the left of the box switches between them. In maths, typing a
// word and a space ("why ") switches to words by itself, carrying the word over.
// MathLive is large, so it loads after the page; until then maths is typed plain.

export type InputMode = "maths" | "words";

const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });

let mathlive: Promise<typeof MathfieldElement | null> | null = null;

/** Loads MathLive once, set up for this app: KaTeX's fonts (already on the page), no sounds, our keypad. */
function loadMathLive(): Promise<typeof MathfieldElement | null> {
  mathlive ??= import("mathlive")
    .then(({ MathfieldElement }) => {
      // The KaTeX stylesheet already declares these fonts; MathLive uses them rather than loading its own copies.
      MathfieldElement.fontsDirectory = null;
      MathfieldElement.soundsDirectory = null;
      MathfieldElement.keypressSound = null;
      MathfieldElement.plonkSound = null;
      const keyboard = window.mathVirtualKeyboard;
      keyboard.layouts = [KEYPAD];
      // Lift the page above the keypad while it is open, so the box being typed in stays in view.
      keyboard.addEventListener("geometrychange", () => {
        const h = keyboard.visible ? keyboard.boundingRect.height : 0;
        document.documentElement.style.setProperty("--keypad-h", `${Math.round(h)}px`);
        document.documentElement.toggleAttribute("data-keypad", h > 0);
      });
      return MathfieldElement;
    })
    .catch(() => null);
  return mathlive;
}

/** The maths keypad on touch screens: the variables, π, digits and the shapes that are slow to type. */
const KEYPAD = {
  id: "maths",
  displayEditToolbar: false,
  rows: [
    ["x", "y", "\\pi", "[separator-5]", "7", "8", "9", { latex: "\\frac{#@}{#?}", class: "small" }],
    ["(", ")", { latex: "#@^{2}" }, "[separator-5]", "4", "5", "6", "\\times"],
    [{ latex: "#@^{#?}" }, { latex: "\\sqrt{#0}" }, "=", "[separator-5]", "1", "2", "3", "-"],
    ["[left]", "[right]", "[backspace]", "[separator-5]", "0", ".", "[return]", "+"],
  ],
};

/** Names that are maths when typed as letters in the maths field. */
const MATH_WORDS = new Set(["e"]);

/** The field's content as plain text, for the words box: "so" rather than MathLive's "s o". */
const asText = (f: MathfieldElement) => f.getValue("ascii-math").replace(/\b([a-zA-Z]) (?=[a-zA-Z]\b)/g, "$1");

export class MathInput {
  readonly root: HTMLElement;
  /** The words box; also takes maths typed plain while the maths field loads. */
  readonly text: HTMLInputElement;
  private field: MathfieldElement | null = null;
  private readonly hint: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private current: InputMode = "words";
  private placeholderText = "";
  private locked = false;

  constructor(
    private readonly opts: {
      label: string;
      /** The variables the maths uses, so "xy" stays maths and "is" becomes words. */
      vars: () => string[];
      /** The learner pressed Enter (or the keypad's return). */
      submit: () => void;
      /** The value changed. */
      input?: () => void;
      maxLength?: number;
    },
  ) {
    this.text = document.createElement("input");
    Object.assign(this.text, { autocomplete: "off", spellcheck: false });
    this.text.setAttribute("aria-label", opts.label);
    if (opts.maxLength) this.text.maxLength = opts.maxLength;
    this.text.addEventListener("input", () => opts.input?.());

    this.hint = document.createElement("span");
    this.hint.className = "mi-hint";
    this.hint.setAttribute("aria-hidden", "true");

    this.toggle = document.createElement("button");
    this.toggle.type = "button";
    this.toggle.className = "icon-btn mi-toggle";
    // Keep focus in the box when the switch is clicked, so typing carries on.
    this.toggle.addEventListener("pointerdown", (e) => e.preventDefault());
    this.toggle.addEventListener("click", () => {
      this.setMode(this.current === "maths" ? "words" : "maths");
      this.focus({ evenOnTouch: true });
    });

    this.root = document.createElement("div");
    this.root.className = "mi";
    this.root.append(this.text, this.hint);
    this.render();
    void loadMathLive().then((Field) => Field && this.mountField(Field));
  }

  get mode(): InputMode {
    return this.current;
  }

  /** The button that switches between maths and words; the owner places it. */
  get switchButton(): HTMLButtonElement {
    return this.toggle;
  }

  /** What the learner has written: TeX between dollar signs from the maths field, or plain text. */
  get value(): string {
    if (this.usingField()) {
      const latex = this.field!.value.trim();
      return latex ? `$${tidyTex(latex)}$` : "";
    }
    return this.text.value.trim();
  }

  clear() {
    this.text.value = "";
    if (this.field) this.field.value = "";
    this.render();
  }

  set placeholder(text: string) {
    this.placeholderText = text;
    this.render();
  }

  /** Read-only while the mic listens. */
  set readOnly(on: boolean) {
    this.locked = on;
    this.text.readOnly = on;
    if (this.field) this.field.readOnly = on;
  }

  /** Whether the learner is in the box. */
  get focused(): boolean {
    const a = document.activeElement;
    return a === this.text || (a !== null && a === this.field);
  }

  /**
   * Puts the cursor in the box. On a touch screen only when asked (`evenOnTouch`),
   * since focus there opens a keyboard over the scene.
   */
  focus(opts: { evenOnTouch?: boolean } = {}) {
    if (!opts.evenOnTouch && matchMedia("(pointer: coarse)").matches) return;
    (this.usingField() ? this.field! : this.text).focus({ preventScroll: true });
  }

  /** Switches between maths and words, carrying over what was written when it reads the same in the other. */
  setMode(mode: InputMode) {
    if (mode === this.current) return;
    if (this.field) {
      if (mode === "maths") {
        const tex = this.text.value.trim() ? plainToTex(this.text.value) : null;
        if (tex !== null) {
          this.field.value = tex;
          this.text.value = "";
        }
      } else if (this.field.value.trim() && !this.text.value.trim()) {
        this.text.value = asText(this.field);
        this.field.value = "";
      }
    }
    this.current = mode;
    this.render();
    this.opts.input?.();
  }

  private usingField() {
    return this.current === "maths" && this.field !== null;
  }

  private mountField(Field: typeof MathfieldElement) {
    const f = new Field();
    f.className = "mi-field";
    f.setAttribute("aria-label", this.opts.label);
    f.smartMode = false;
    f.mathVirtualKeyboardPolicy = "auto";
    f.readOnly = this.locked;
    f.addEventListener("input", (e) => {
      if ((e as InputEvent).inputType === "insertLineBreak") {
        this.opts.submit();
        return;
      }
      this.render();
      this.opts.input?.();
    });
    // A word and a space is words, not maths: switch to the words box and carry it over.
    f.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== " " || !this.endsInWord(f.value)) return;
        e.preventDefault();
        e.stopPropagation();
        this.text.value = `${asText(f)} `;
        f.value = "";
        this.current = "words";
        this.render();
        this.text.focus();
        this.opts.input?.();
      },
      { capture: true },
    );
    // Whatever was typed plain while MathLive loaded moves into the field if it reads as maths.
    const typed = this.current === "maths" && this.text.value.trim() ? plainToTex(this.text.value) : null;
    const hadFocus = document.activeElement === this.text;
    if (typed !== null) {
      f.value = typed;
      this.text.value = "";
    }
    this.field = f;
    this.root.prepend(f);
    // No context menu: the field is for an answer, not a document. (Only settable once mounted.)
    f.menuItems = [];
    this.render();
    if (hadFocus && this.current === "maths") this.focus();
  }

  /** Whether the field ends in a word: letters that aren't the maths' variables, like "why" or "is". */
  private endsInWord(latex: string): boolean {
    const word = /(?:^|[^a-zA-Z\\])([a-zA-Z]+)$/.exec(latex.replace(/\\[a-zA-Z]+\s*/g, "\\"))?.[1];
    if (!word) return false;
    const vars = this.opts.vars();
    const maths = [...word].every((c) => vars.includes(c) || MATH_WORDS.has(c));
    return !maths && (word.length > 1 || latex.trim() === word);
  }

  private render() {
    const field = this.usingField();
    this.root.dataset.mode = this.current;
    this.text.hidden = field;
    if (this.field) this.field.hidden = !field;
    this.text.placeholder = field ? "" : this.placeholderText;
    // The maths field has no placeholder of its own in the page's font, so the box shows one over it.
    this.hint.textContent = this.placeholderText;
    this.hint.hidden = !field || this.field!.value.trim() !== "";
    const toWords = this.current === "maths";
    const label = toWords ? "Type words" : "Type maths";
    this.toggle.replaceChildren(icon(toWords ? CaseSensitive : Radical));
    this.toggle.setAttribute("aria-label", label);
    this.toggle.dataset.tip = label;
  }
}

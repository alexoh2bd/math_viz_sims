import { Check, createElement, type IconNode, PanelRightClose, X } from "lucide";
import type { Lesson } from "../../shared/lesson.ts";
import { learnerTex } from "../../shared/maths.ts";
import { MathInput } from "./math-input.ts";
import { setTex } from "./tex.ts";
import type { BoardLine } from "./tutor.ts";

type Line = BoardLine & { id: number };

/** Lines of working one step may hold. */
const MAX_LINES = 40;
const MAX_LINE_LENGTH = 200;

const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

/**
 * The learner's board, beside the scene, so they never have to scroll the chat
 * to find their place: the problem, what each solved step established (its
 * result, from the lesson), and the working on the step they are on.
 *
 * The working is the learner's own lines plus the tutor's notes, kept per step.
 * Once the learner moves on, a step's working folds away under its result.
 * Either kind of line can be removed.
 */
export class Board {
  private readonly lines = new Map<string, Line[]>();
  private readonly solved = new Set<string>();
  private current = 0;
  private nextId = 1;
  /** Lines and results added since the last render, which arrive with a little motion. */
  private readonly fresh = new Set<number | string>();
  /** Folded-away steps the learner has opened. */
  private readonly open = new Set<string>();

  private readonly body = el("div", "board-body");
  private readonly knownSection = el("section", "b-sec");
  private readonly workSection = el("section", "b-sec");
  /** Where the learner writes a line: maths by default, since working is mostly maths. */
  private readonly input: MathInput;

  constructor(
    root: HTMLElement,
    private readonly lesson: Lesson,
    private readonly on: {
      /** The learner wrote a line on the current step. */
      wrote: (stepId: string, text: string) => void;
      removed: (stepId: string, line: BoardLine) => void;
      hide: () => void;
    },
  ) {
    const hide = el("button", "icon-btn tip-below", icon(PanelRightClose));
    hide.type = "button";
    hide.setAttribute("aria-label", "Hide the board");
    hide.dataset.tip = "Hide the board";
    hide.addEventListener("click", () => on.hide());

    const problem = el("p");
    setTex(problem, lesson.problem);
    this.body.append(el("section", "b-sec", el("h3", "", "Problem"), problem), this.knownSection, this.workSection);

    const write = () => {
      const text = this.input.value;
      if (!text) return;
      this.input.clear();
      // Working is mostly maths: after a line in words, the next starts in maths again.
      this.input.setMode("maths");
      this.add("learner", text);
      on.wrote(this.stepId, text);
    };
    this.input = new MathInput({
      label: "Write a line of working",
      vars: () => {
        const a = this.lesson.steps[this.current]!.answer;
        return a.kind === "expression" ? a.vars : ["x", "y"];
      },
      submit: write,
      maxLength: MAX_LINE_LENGTH,
    });
    this.input.placeholder = "Write a line of working";
    this.input.setMode("maths");
    const form = el("form", "board-add", this.input.switchButton, this.input.root);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      write();
    });

    root.append(el("header", "board-head", el("b", "", "Board"), hide), this.body, form);
    this.render();
  }

  private get stepId() {
    return this.lesson.steps[this.current]!.id;
  }

  /** The working on the current step, in order, as the tutor should see it. */
  working(): BoardLine[] {
    return (this.lines.get(this.stepId) ?? []).map(({ by, text }) => ({ by, text }));
  }

  setStep(i: number) {
    this.current = i;
    this.render();
  }

  /** A step solved: its result joins what we know. `quiet` for steps solved in an earlier visit. */
  solve(stepId: string, opts: { quiet?: boolean } = {}) {
    if (this.solved.has(stepId)) return;
    this.solved.add(stepId);
    if (!opts.quiet) this.fresh.add(stepId);
    this.render();
  }

  /** A line on the current step: the learner's own, or a note from the tutor. */
  add(by: BoardLine["by"], text: string) {
    const lines = this.lines.get(this.stepId) ?? [];
    if (lines.length >= MAX_LINES) return;
    const line = { id: this.nextId++, by, text: text.slice(0, MAX_LINE_LENGTH) };
    this.lines.set(this.stepId, [...lines, line]);
    this.fresh.add(line.id);
    this.render();
    requestAnimationFrame(() => this.body.scrollTo({ top: this.body.scrollHeight, behavior: "smooth" }));
  }

  private remove(stepId: string, line: Line) {
    this.lines.set(stepId, (this.lines.get(stepId) ?? []).filter((l) => l.id !== line.id));
    this.on.removed(stepId, { by: line.by, text: line.text });
    this.render();
    this.input.focus();
  }

  private lineList(stepId: string, editable: boolean) {
    const list = el("ol", "b-lines");
    for (const line of this.lines.get(stepId) ?? []) {
      const text = el("span", "b-text");
      setTex(text, line.by === "tutor" ? line.text : learnerTex(line.text));
      const li = el("li", `b-line ${line.by}`, text);
      if (line.by === "tutor") li.setAttribute("aria-label", `Tutor's note: ${line.text}`);
      if (this.fresh.has(line.id)) li.dataset.fresh = "";
      if (editable) {
        const x = el("button", "b-remove", icon(X));
        x.type = "button";
        x.setAttribute("aria-label", "Remove this line");
        x.addEventListener("click", () => this.remove(stepId, line));
        li.append(x);
      }
      list.append(li);
    }
    return list;
  }

  private render() {
    const known = this.lesson.steps.filter((s) => this.solved.has(s.id));
    this.knownSection.hidden = !known.length;
    const list = el("ol", "b-known");
    for (const step of known) {
      const result = el("span", "b-result");
      setTex(result, step.result);
      const head = [el("span", "b-check", icon(Check)), result];
      const folded = step.id !== this.stepId && (this.lines.get(step.id)?.length ?? 0) > 0;
      let item: HTMLElement;
      if (folded) {
        const details = el("details", "", el("summary", "", ...head), this.lineList(step.id, false));
        details.open = this.open.has(step.id);
        details.addEventListener("toggle", () => (details.open ? this.open.add(step.id) : this.open.delete(step.id)));
        item = el("li", "b-fact", details);
      } else {
        item = el("li", "b-fact", el("div", "b-fact-row", ...head));
      }
      if (this.fresh.has(step.id)) item.dataset.fresh = "";
      list.append(item);
    }
    this.knownSection.replaceChildren(el("h3", "", "What we know"), list);

    const step = this.lesson.steps[this.current]!;
    const lines = this.lineList(step.id, true);
    lines.hidden = !lines.children.length;
    this.workSection.replaceChildren(el("h3", "", `Step ${this.current + 1} · `, el("span", "", step.title)), lines);
    this.fresh.clear();
  }
}

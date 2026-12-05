import { ArrowRight, ArrowUp, Box, Check, createElement, Eraser, Fan, Footprints, type IconNode, Lightbulb, RectangleHorizontal, RotateCcw, Ruler, Disc3, Square } from "lucide";
import { checkAnswer } from "../../shared/answer.ts";
import type { CheckResult, Readout, SceneAction, Step, View } from "../../shared/lesson.ts";
import { cubicSwirl } from "../../shared/lessons/cubic-swirl.ts";
import { mountChatGpt } from "./chatgpt.ts";
import { startSession } from "./log.ts";
import { MathScene } from "./scene.ts";
import { setTex } from "./tex.ts";

const lesson = cubicSwirl;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

mountChatGpt(document.querySelector<HTMLElement>(".chat-head")!);
const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

const scene = new MathScene($("stage"), lesson);
const log = startSession(lesson.id);

let current = 0;
const solved = new Set<string>();
const hintsShown = new Map<string, number>();
const readouts = new Set<Readout>();

$("title").textContent = lesson.title;
$("send").append(icon(ArrowUp));
$("hint").append(icon(Lightbulb));

// ---------- the conversation ----------

const thread = $("thread");
let lastSpeaker: "tutor" | "learner" | null = null;

function scrollDown() {
  requestAnimationFrame(() => thread.scrollTo({ top: thread.scrollHeight }));
}

type Tone = "hint" | "wrong" | "right";
const TAGS: Record<Tone, [string, IconNode]> = {
  hint: ["Hint", Lightbulb],
  wrong: ["Not quite", RotateCcw],
  right: ["Correct", Check],
};

function tutorSays(text: string | string[], tone?: Tone) {
  const body = el("div", "body");
  if (tone) {
    const [label, ic] = TAGS[tone];
    body.append(el("span", "tag", icon(ic), label));
  }
  for (const t of Array.isArray(text) ? text : [text]) {
    const p = el("p");
    setTex(p, t);
    body.append(p);
  }
  const avatar = el("span", lastSpeaker === "tutor" ? "avatar hidden" : "avatar");
  thread.append(el("div", `msg tutor${tone ? ` ${tone}` : ""}`, avatar, body));
  lastSpeaker = "tutor";
  scrollDown();
}

function learnerSays(text: string, mono: boolean) {
  thread.append(el("div", `msg learner${mono ? " mono" : ""}`, text));
  lastSpeaker = "learner";
  scrollDown();
}

function stepDivider(i: number, step: Step) {
  const b = el("b", "", step.title);
  thread.append(el("div", "divider", `Step ${i + 1}`, " · ", b));
  lastSpeaker = null;
}

// ---------- steps ----------

function renderProgress() {
  $("steps").replaceChildren(
    ...lesson.steps.map((s, i) => {
      const seg = el("span", "seg");
      if (solved.has(s.id)) seg.dataset.done = "";
      else if (i === current) seg.dataset.current = "";
      return seg;
    }),
  );
  $("stepCount").textContent = `${Math.min(current + 1, lesson.steps.length)} / ${lesson.steps.length}`;
}

function run(actions: SceneAction[] | undefined) {
  for (const a of actions ?? []) {
    if (a.type === "readout") {
      if (a.on) readouts.add(a.name);
      else readouts.delete(a.name);
    } else {
      scene.apply(a);
    }
  }
}

function enterStep(i: number) {
  current = i;
  const step = lesson.steps[i]!;
  readouts.clear();
  scene.clearMarks();
  scene.setLayers(step.layers);
  setProbes(step.tools.includes("probe"));
  run(step.onEnter);

  stepDivider(i, step);
  tutorSays(step.prompt);
  renderComposer(step);
  renderTools(step);
  renderProgress();
  log("step_enter", { step: step.id });
}

// ---------- composer ----------

const compose = $<HTMLFormElement>("compose");
const reply = $<HTMLInputElement>("reply");
const sendBtn = $<HTMLButtonElement>("send");
const hintBtn = $<HTMLButtonElement>("hint");

function renderComposer(step: Step) {
  const done = solved.has(step.id);
  const a = step.answer;
  const chips = $("chips");
  chips.replaceChildren();
  compose.hidden = done;
  $("nextRow").hidden = !done;
  if (done) {
    renderNext();
    return;
  }

  reply.value = "";
  const typed = a.kind === "expression" || a.kind === "number";
  reply.disabled = !typed;
  sendBtn.disabled = !typed;
  reply.placeholder =
    a.kind === "expression" ? "Type a formula, like 2x^2 + y"
    : a.kind === "number" ? "Type a number, like 5pi/4 or 3.93"
    : a.kind === "choice" ? "Pick an answer above"
    : "Use the scene to answer";
  updateHintButton(step);

  if (a.kind === "choice") {
    for (const o of a.options) {
      const b = el("button", "chip", o.label);
      b.type = "button";
      b.addEventListener("click", () => {
        if (b.dataset.wrong !== undefined) return;
        learnerSays(o.label, false);
        if (!submit(step, o.id).ok) b.dataset.wrong = "";
      });
      chips.append(b);
    }
  }
  if (typed) reply.focus();
}

compose.addEventListener("submit", (e) => {
  e.preventDefault();
  const step = lesson.steps[current]!;
  const text = reply.value.trim();
  if (!text || solved.has(step.id)) return;
  learnerSays(text, true);
  reply.value = "";
  submit(step, text);
});

function submit(step: Step, input: string): CheckResult {
  const r = checkAnswer(step.answer, input, scene.state);
  log("answer", { step: step.id, input, ok: r.ok, feedback: r.feedback ?? null });
  if (r.ok) markSolved(step);
  else {
    tutorSays(r.feedback ?? "Try again, or ask for a hint.", "wrong");
    delete compose.dataset.shake;
    void compose.offsetWidth; // restart the animation
    compose.dataset.shake = "";
  }
  return r;
}

function markSolved(step: Step) {
  if (solved.has(step.id)) return;
  solved.add(step.id);
  const last = current === lesson.steps.length - 1;
  const lines = [step.insight];
  if (last) lines.push("That's the whole problem: $\\oint_C -y^3\\,dx + x^3\\,dy = \\tfrac{3\\pi}{2}$.");
  tutorSays(lines, "right");
  run(step.onSolved);
  log("step_solved", { step: step.id, hints: hintsShown.get(step.id) ?? 0 });
  renderComposer(step);
  renderTools(step);
  renderProgress();
}

function updateHintButton(step: Step) {
  hintBtn.disabled = (hintsShown.get(step.id) ?? 0) >= step.hints.length || solved.has(step.id);
}

hintBtn.addEventListener("click", () => {
  const step = lesson.steps[current]!;
  const n = hintsShown.get(step.id) ?? 0;
  const hint = step.hints[n];
  if (!hint) return;
  hintsShown.set(step.id, n + 1);
  log("hint", { step: step.id, n: n + 1 });
  tutorSays(hint, "hint");
  updateHintButton(step);
});

function renderNext() {
  const next = $<HTMLButtonElement>("next");
  const following = lesson.steps[current + 1];
  next.replaceChildren(following ? `Next: ${following.title}` : "Start over", icon(following ? ArrowRight : RotateCcw));
  next.focus({ preventScroll: true });
}
$("next").addEventListener("click", () => {
  if (current + 1 < lesson.steps.length) enterStep(current + 1);
  else location.reload();
});

// ---------- scene toolbar ----------

function setProbes(on: boolean) {
  scene.enableProbes(on);
  if (on) $("stage").dataset.probe = "";
  else delete $("stage").dataset.probe;
}

function toolButton(label: string, ic: IconNode, opts: { iconOnly?: boolean; cls?: string; pressed?: boolean } = {}) {
  const b = el("button", `tool${opts.iconOnly ? " icon" : ""}${opts.cls ? ` ${opts.cls}` : ""}`, icon(ic));
  b.type = "button";
  if (opts.iconOnly) {
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
  } else {
    b.append(label);
  }
  if (opts.pressed !== undefined) b.setAttribute("aria-pressed", String(opts.pressed));
  return b;
}

const VIEW_TOOLS: [View, string, IconNode][] = [
  ["default", "Perspective view", Box],
  ["top", "Top view", Square],
  ["side", "Side view", RectangleHorizontal],
];

function renderTools(step: Step) {
  const box = $("tools");
  box.replaceChildren();
  for (const [view, label, ic] of VIEW_TOOLS) {
    const b = toolButton(label, ic, { iconOnly: true });
    b.addEventListener("click", () => {
      scene.setView(view);
      log("view", { view });
    });
    box.append(b);
  }
  const extras: HTMLElement[] = [];
  if (step.tools.includes("probe")) {
    const wheels = toolButton("Paddle wheels", Fan, { pressed: true });
    wheels.dataset.tip = "Click the plane to drop one";
    wheels.addEventListener("click", () => {
      const on = wheels.getAttribute("aria-pressed") !== "true";
      wheels.setAttribute("aria-pressed", String(on));
      setProbes(on);
    });
    const clear = toolButton("Clear wheels", Eraser, { iconOnly: true });
    clear.addEventListener("click", () => scene.clearProbes());
    extras.push(wheels, clear);
  }
  if (step.tools.includes("rings")) {
    extras.push(slider("Rings", Disc3, 2, 24, 1, scene.state.rings, (v) => scene.setRings(v), String));
  }
  if (step.tools.includes("radius")) {
    const [lo, hi] = lesson.region.radiusRange;
    extras.push(slider("Radius", Ruler, lo, hi, 0.05, scene.state.radius, (v) => scene.setRadius(v), (v) => v.toFixed(2)));
  }
  if (step.tools.includes("walk")) {
    const walk = toolButton(scene.state.walk.laps ? "Walk again" : "Walk round C", Footprints, { cls: "go" });
    walk.addEventListener("click", () => scene.startWalk());
    extras.push(walk);
  }
  if (extras.length) box.append(el("span", "sep"), ...extras);
}

function slider(label: string, ic: IconNode, min: number, max: number, step: number, value: number, set: (v: number) => void, fmt: (v: number) => string) {
  const input = el("input");
  Object.assign(input, { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
  input.setAttribute("aria-label", label);
  const out = el("output", "", fmt(value));
  input.addEventListener("input", () => {
    set(Number(input.value));
    out.textContent = fmt(Number(input.value));
  });
  return el("label", "slider", icon(ic), label, input, out);
}

scene.onChange((c) => {
  log("scene", c);
  const step = lesson.steps[current]!;
  if (c.kind === "walk_done") renderTools(step);
  if (step.answer.kind === "scene" && !solved.has(step.id)) {
    const r = checkAnswer(step.answer, "", scene.state);
    if (r.ok) markSolved(step);
  }
});

// ---------- readouts ----------

const readoutBox = $("readouts");
function updateReadouts() {
  const s = scene.state;
  const walking = s.walk.progress > 0 && s.walk.progress < 1;
  const items: [string, string][] = [];
  if (readouts.has("circulation")) {
    const v = walking || !s.walk.laps ? scene.walked : scene.circulation;
    items.push([walking ? "Walked so far" : "Circulation round C", v.toFixed(3)]);
  }
  if (readouts.has("volume")) items.push(["Volume under the bowl", scene.volume.toFixed(3)]);
  if (readouts.size && lesson.steps[current]!.tools.includes("radius")) items.push(["Radius", s.radius.toFixed(2)]);
  const key = items.map(([k]) => k).join("|");
  if (readoutBox.dataset.key !== key) {
    readoutBox.dataset.key = key;
    readoutBox.replaceChildren(...items.map(([k]) => el("div", "readout", k, el("b"))));
  }
  items.forEach(([, v], i) => {
    const b = readoutBox.children[i]?.querySelector("b");
    if (b && b.textContent !== v) b.textContent = v;
  });
  requestAnimationFrame(updateReadouts);
}
requestAnimationFrame(updateReadouts);

// ---------- start ----------

tutorSays(["Here's the problem we'll work through together.", lesson.problem]);
enterStep(0);

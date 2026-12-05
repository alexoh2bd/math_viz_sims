import { ArrowRight, ArrowUp, Box, Check, createElement, Disc3, Eraser, Fan, Footprints, type IconNode, Lightbulb, Mic as MicIcon, RectangleHorizontal, RotateCcw, Ruler, Square, Volume2, VolumeOff, X } from "lucide";
import { checkAnswer } from "../../shared/answer.ts";
import type { Readout, SceneAction, Step, View } from "../../shared/lesson.ts";
import { cubicSwirl } from "../../shared/lessons/cubic-swirl.ts";
import { SentenceSplitter } from "../../shared/sentences.ts";
import { spokenToMath } from "../../shared/spoken-math.ts";
import { startSession } from "./log.ts";
import { Mic, type MicState } from "./mic.ts";
import { MathScene } from "./scene.ts";
import { setTex } from "./tex.ts";
import { askTutor, type ChatLine } from "./tutor.ts";
import { Voice } from "./voice.ts";
import { Waveform } from "./waveform.ts";

const lesson = cubicSwirl;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

const scene = new MathScene($("stage"), lesson);
const log = startSession(lesson.id);
const voice = new Voice();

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
/** The avatar shown for the current run of tutor messages; it animates while the voice speaks. */
let tutorAvatar: HTMLElement | null = null;

function scrollDown() {
  requestAnimationFrame(() => thread.scrollTo({ top: thread.scrollHeight }));
}

type Tone = "hint" | "wrong" | "right";
const TAGS: Record<Tone, [string, IconNode]> = {
  hint: ["Hint", Lightbulb],
  wrong: ["Not quite", RotateCcw],
  right: ["Correct", Check],
};
/** What the voice says before the message; the hint label is only visual. */
const SPOKEN_TAG: Record<Tone, string> = { hint: "", wrong: "Not quite.", right: "Correct." };

/** The conversation as the tutor model sees it. */
const history: ChatLine[] = [];

/** Adds an empty tutor message to the thread; returns its body and the avatar that speaks for it. */
function tutorMessage(tone?: Tone) {
  const body = el("div", "body");
  if (tone) {
    const [label, ic] = TAGS[tone];
    body.append(el("span", "tag", icon(ic), label));
  }
  const avatar = el("span", lastSpeaker === "tutor" ? "avatar hidden" : "avatar");
  if (lastSpeaker !== "tutor" || !tutorAvatar) tutorAvatar = avatar;
  thread.append(el("div", `msg tutor${tone ? ` ${tone}` : ""}`, avatar, body));
  lastSpeaker = "tutor";
  scrollDown();
  return { body, speaker: tutorAvatar };
}

/** A written tutor line from the lesson itself (prompts, hints, feedback, insights). */
function tutorSays(text: string | string[], tone?: Tone) {
  const lines = Array.isArray(text) ? text : [text];
  const { body, speaker } = tutorMessage(tone);
  for (const t of lines) {
    const p = el("p");
    setTex(p, t);
    body.append(p);
  }
  const said = [tone ? SPOKEN_TAG[tone] : "", ...lines].filter(Boolean).join(" ");
  history.push({ role: "tutor", text: said });
  voice.say(said, speaker);
}

function learnerSays(text: string, mono: boolean, spoken = false) {
  voice.stop();
  stopTutor();
  thread.append(el("div", `msg learner${mono ? " mono" : ""}${spoken ? " spoken" : ""}`, text));
  history.push({ role: "learner", text });
  lastSpeaker = "learner";
  scrollDown();
}

// ---------- the tutor model ----------

let tutorTurn: AbortController | null = null;

function stopTutor() {
  tutorTurn?.abort();
  tutorTurn = null;
}

/** Lets the tutor model reply to the learner's last line, streaming into the thread and the voice. */
async function askTheTutor(opts: { wrongAnswer?: boolean; fallback?: string } = {}) {
  stopTutor();
  const turn = new AbortController();
  tutorTurn = turn;
  const { body, speaker } = tutorMessage();
  const p = el("p", "typing");
  body.append(p);
  let text = "";
  const sentences = new SentenceSplitter((s) => voice.say(s, speaker));
  const actions: SceneAction[] = [];
  const { ok } = await askTutor(
    { lessonId: lesson.id, step: current, solved: [...solved], scene: describeScene(), history, wrongAnswer: opts.wrongAnswer },
    {
      text: (t) => {
        if (turn.signal.aborted) return;
        text += t;
        p.classList.remove("typing");
        setTex(p, text);
        sentences.push(t);
        scrollDown();
      },
      action: (a) => {
        if (turn.signal.aborted) return;
        actions.push(a);
        run([a]);
      },
    },
    turn.signal,
  );
  if (tutorTurn === turn) tutorTurn = null;
  if (!text.trim()) {
    // Nothing came back (no connection, no key, or interrupted before a word): fall back to the lesson's own words.
    text = turn.signal.aborted ? "" : (opts.fallback ?? "I couldn't answer just now. Try a hint, or ask me again.");
    p.classList.remove("typing");
    if (text) {
      setTex(p, text);
      voice.say(text, speaker);
    } else {
      p.closest(".msg")?.remove();
      lastSpeaker = "learner";
    }
  } else if (!turn.signal.aborted) {
    sentences.flush();
  }
  if (text) history.push({ role: "tutor", text });
  log("tutor", { step: lesson.steps[current]!.id, reply: text, actions, ok });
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

  stopTutor();
  stepDivider(i, step);
  history.push({ role: "tutor", text: `Step ${i + 1}: ${step.title}.` });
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
/** What the empty input says for this step; the mic shows its own state over it. */
let basePlaceholder = "";

function renderComposer(step: Step) {
  const done = solved.has(step.id);
  const a = step.answer;
  const chips = $("chips");
  chips.replaceChildren();
  $("nextRow").hidden = !done;
  reply.value = "";
  basePlaceholder =
    done ? "Ask anything about this step"
    : a.kind === "expression" ? "Type the formula, or ask a question"
    : a.kind === "number" ? "Type a number, or ask a question"
    : a.kind === "choice" ? "Pick an answer, or ask a question"
    : "Ask a question";
  reply.placeholder = basePlaceholder;
  updateHintButton(step);
  if (done) {
    renderNext();
    return;
  }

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
  if (a.kind === "expression" || a.kind === "number") reply.focus();
}

compose.addEventListener("submit", (e) => {
  e.preventDefault();
  const step = lesson.steps[current]!;
  const text = reply.value.trim();
  if (!text) return;
  const kind = step.answer.kind;
  const answerable = !solved.has(step.id) && (kind === "expression" || kind === "number");
  const r = answerable ? readAnswer(step, text) : null;
  learnerSays(text, Boolean(r && !r.unreadable), compose.dataset.spoken !== undefined);
  delete compose.dataset.spoken;
  reply.value = "";
  if (!r || r.unreadable) {
    // A question or a thought, not an answer: the tutor replies.
    log("ask", { step: step.id, text });
    void askTheTutor({ fallback: r?.feedback });
    return;
  }
  log("answer", { step: step.id, input: text, ok: r.ok, feedback: r.feedback ?? null });
  if (r.ok) markSolved(step);
  else wrong(r.feedback);
});

/** Checks typed or spoken text as an answer; "three pi over two" counts as much as "3pi/2". */
function readAnswer(step: Step, text: string) {
  const r = checkAnswer(step.answer, text, scene.state);
  if (!r.unreadable) return r;
  const spoken = checkAnswer(step.answer, spokenToMath(text), scene.state);
  return spoken.unreadable ? r : spoken;
}

/** A choice picked from the chips. */
function submit(step: Step, input: string) {
  const r = checkAnswer(step.answer, input, scene.state);
  log("answer", { step: step.id, input, ok: r.ok, feedback: r.feedback ?? null });
  if (r.ok) markSolved(step);
  else wrong(r.feedback);
  return r;
}

/** A wrong answer: the lesson's own feedback for a known mistake, otherwise the tutor helps find the slip. */
function wrong(feedback: string | undefined) {
  if (feedback) tutorSays(feedback, "wrong");
  else void askTheTutor({ wrongAnswer: true, fallback: "Not quite. Try again, or ask for a hint." });
  delete compose.dataset.shake;
  void compose.offsetWidth; // restart the animation
  compose.dataset.shake = "";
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
  voice.stop();
  stopTutor();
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
  voice.stop();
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

/** The scene for the tutor: what is drawn, plus only the numbers the learner can see. */
function describeScene() {
  const seen = [...readoutBox.querySelectorAll(".readout")].map((r) => `${r.firstChild?.textContent}: ${r.querySelector("b")?.textContent}`);
  return `${scene.describe()}\nreadouts on screen: ${seen.length ? seen.join("; ") : "none"}`;
}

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

// ---------- voice toggle ----------

const voiceBtn = $<HTMLButtonElement>("voice");
function renderVoiceButton() {
  const label = voice.muted ? "Turn voice on" : "Mute voice";
  voiceBtn.replaceChildren(icon(voice.muted ? VolumeOff : Volume2));
  voiceBtn.setAttribute("aria-label", label);
  voiceBtn.setAttribute("aria-pressed", String(!voice.muted));
  voiceBtn.dataset.tip = label;
}
voiceBtn.addEventListener("click", () => {
  voice.setMuted(!voice.muted);
  log("voice", { on: !voice.muted });
});
voice.onChange(renderVoiceButton);
renderVoiceButton();

// ---------- voice input ----------

const micBtn = $<HTMLButtonElement>("mic");
// Both icons are always there; CSS morphs one into the other.
micBtn.append(el("span", "ic ic-mic", icon(MicIcon)), el("span", "ic ic-stop", icon(Square)));
$("micCancel").append(icon(X));
const wave = new Waveform($<HTMLCanvasElement>("wave"));
const mic = new Mic({
  state: (s: MicState) => {
    micBtn.dataset.state = s;
    compose.dataset.mic = s;
    wave.setMode(s);
    micBtn.setAttribute("aria-label", s === "listening" ? "Stop and send" : "Speak");
    micBtn.dataset.tip = s === "listening" ? "Stop and send" : "Speak";
    reply.placeholder = s === "listening" ? "Listening…" : s === "transcribing" ? "…" : basePlaceholder;
    reply.readOnly = s !== "idle";
  },
  level: (v) => {
    micBtn.style.setProperty("--level", v.toFixed(2));
    wave.push(v);
  },
  ending: (p) => wave.setEnding(p),
  text: (t) => {
    reply.value = t;
    compose.dataset.spoken = "";
    log("speech", { text: t });
    compose.requestSubmit();
  },
  error: (message) => {
    reply.placeholder = message;
    setTimeout(() => {
      if (mic.state === "idle" && reply.placeholder === message) reply.placeholder = basePlaceholder;
    }, 2500);
  },
});
micBtn.addEventListener("click", () => {
  if (mic.state === "listening") return mic.stop();
  if (mic.state !== "idle") return;
  // The learner talking interrupts the tutor, as in a real conversation.
  voice.stop();
  stopTutor();
  void mic.start();
});
$("micCancel").addEventListener("click", () => mic.cancel());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && mic.state === "listening") mic.cancel();
});

// ---------- start ----------

tutorSays(["Here's the problem we'll work through together.", lesson.problem]);
enterStep(0);

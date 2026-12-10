import { ArrowRight, ArrowUp, BookOpen, Box, Check, ChevronLeft, createElement, Eye, EyeClosed, Hand, type IconNode, Lightbulb, Mic as MicIcon, NotebookPen, RectangleHorizontal, RotateCcw, Square, Volume2, VolumeOff, X } from "lucide";
import { checkAnswer, typedChoice } from "../../shared/answer.ts";
import type { CheckResult, NotTheAnswer, SceneAction, SceneChange, Step, View } from "../../shared/lesson.ts";
import { lessons } from "../../shared/lessons/index.ts";
import { SentenceSplitter } from "../../shared/sentences.ts";
import { learnerTex } from "../../shared/maths.ts";
import { spokenToMath } from "../../shared/spoken-math.ts";
import { specFor } from "../../shared/scenes/index.ts";
import type { SceneTask } from "../../shared/scenes/spec.ts";
import { me, type User } from "./account.ts";
import { Board } from "./board.ts";
import { mountModelSwitch } from "./chatgpt.ts";
import { startSession } from "./log.ts";
import { type InputMode, MathInput } from "./math-input.ts";
import { Mic, type MicState } from "./mic.ts";
import { Mascot } from "./mascot.ts";
import { Panes } from "./panes.ts";
import type { ToolUI } from "./scenes/base.ts";
import { createScene } from "./scenes/index.ts";
import { SceneAgentLayer } from "./scene-agent.ts";
import { setTex } from "./tex.ts";
import { Sounds } from "./sounds.ts";
import { AskRow } from "./asks.ts";
import { askTutor, type ChatLine } from "./tutor.ts";
import { Voice } from "./voice.ts";
import { Waveform } from "./waveform.ts";

// /lesson.html?id=<lesson id>; an unknown or missing id plays the first lesson.
const requested = new URLSearchParams(location.search).get("id");
const lesson = requested && Object.hasOwn(lessons, requested) ? lessons[requested]! : Object.values(lessons)[0]!;
/** Who is signed in, if anyone; their progress is saved and they finish back at their lessons. */
let user: User | null = null;
// Asked before the scene is built, so the network and the geometry overlap.
const boot = Promise.all([
  me().catch(() => null),
  fetch(`/api/progress/${encodeURIComponent(lesson.id)}`)
    .then((r) => r.json() as Promise<{ solved?: string[] }>)
    .catch(() => ({ solved: [] as string[] })),
]);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Which model the tutor runs on, picked in the chat header. */
const tutorModel = mountModelSwitch(document.querySelector<HTMLElement>(".title-row .actions")!);
const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

const scene = createScene($("stage"), lesson);
/** PROTOTYPE (docs/scene-agent.md): with ?agent, the tutor also draws with edit_scene. */
const agent = new URLSearchParams(location.search).has("agent") ? new SceneAgentLayer(scene, lesson) : null;
if (agent && import.meta.env.DEV) (window as unknown as { sceneAgent: SceneAgentLayer }).sceneAgent = agent;
const spec = specFor(lesson);
const log = startSession(lesson.id);
const voice = new Voice();

/** The chat and the board beside the scene: each can be resized or shut. */
const panes = new Panes(document.querySelector<HTMLElement>(".app")!, { chat: document.querySelector<HTMLElement>(".chat")!, board: $("board") }, $("stage"), {
  changed: (side, hidden) => log("pane", { side, hidden }),
});
/** The learner's board: the problem, what each solved step established, and their working. */
const board = new Board($("board"), lesson, {
  wrote: (step, text) => log("board_line", { step, text }),
  removed: (step, line) => log("board_remove", { step, by: line.by, text: line.text }),
  hide: () => panes.hide("board"),
});
$("boardOpen").append(icon(NotebookPen));
$("boardOpen").addEventListener("click", () => panes.show("board"));

let current = 0;
const solved = new Set<string>();
const hintsShown = new Map<string, number>();
const readouts = new Set<string>();
/** Steps whose textbook explanation the learner has opened. */
const explained = new Set<string>();
/** Wrong answers on the current step. */
let tries = 0;
/**
 * Whose words the learner is replying to: the lesson's (the step's prompt, its
 * feedback, a hint) or the tutor's. Maths that isn't the answer only counts as a
 * wrong answer against the lesson's question; after the tutor's, it is most
 * likely the answer to the tutor's own smaller question, so the tutor judges it.
 */
let lastWords: "lesson" | "tutor" = "lesson";
/** The guesses made before steps, by step id. */
const guesses = new Map<string, string>();
/**
 * The end of the lesson: asked to explain it in their own words ("reflect"),
 * the tutor replying to that ("replying"), then the recap shown ("done").
 */
let closing: "reflect" | "replying" | "done" | null = null;
const sounds = new Sounds(() => voice.muted);

/** The current step's guess, while it is still to be made. */
function guessing() {
  const step = lesson.steps[current]!;
  return step.predict && !guesses.has(step.id) && !solved.has(step.id) ? step.predict : null;
}

$("title").textContent = lesson.title;
$("topic").textContent = lesson.topic;
document.title = `${lesson.title} · Math Viz Sims`;
$("back").append(icon(ChevronLeft));
const goLabel = el("span", "go");
$("send").append(el("span", "ic-send", icon(ArrowUp)), goLabel);
$("hint").append(icon(Lightbulb));
$("explain").append(icon(BookOpen));

// ---------- the conversation ----------

const thread = $("thread");

function scrollDown() {
  requestAnimationFrame(() => thread.scrollTo({ top: thread.scrollHeight }));
}

type Tone = "hint" | "wrong" | "right" | "explain";
const TAGS: Record<Tone, [string, IconNode]> = {
  hint: ["Hint", Lightbulb],
  wrong: ["Not quite", RotateCcw],
  right: ["Correct", Check],
  explain: ["Explanation", BookOpen],
};
/** How the tag reads to the tutor model, in the conversation it sees. */
const TAG_FOR_TUTOR: Record<Tone, string> = { hint: "Hint:", wrong: "Not quite.", right: "Correct.", explain: "(The textbook's explanation)" };

/** The conversation as the tutor model sees it. */
const history: ChatLine[] = [];

/** Adds an empty tutor message to the thread; returns its body. */
function tutorMessage(tone?: Tone) {
  const body = el("div", "body");
  if (tone) {
    const [label, ic] = TAGS[tone];
    body.append(el("span", "tag", icon(ic), label));
  }
  thread.append(el("div", `msg tutor${tone ? ` ${tone}` : ""}`, body));
  scrollDown();
  return body;
}

/**
 * A written tutor line from the lesson itself (prompts, hints, feedback,
 * insights). The voice never reads it out: it says only `spoken`, a few words
 * that react or steer, and nothing if there is none.
 */
function tutorSays(text: string | string[], opts: { tone?: Tone; spoken?: string } = {}) {
  const { tone } = opts;
  const lines = Array.isArray(text) ? text : [text];
  const body = tutorMessage(tone);
  for (const t of lines) {
    const p = el("p");
    setTex(p, t);
    body.append(p);
  }
  lastWords = "lesson";
  history.push({ role: "tutor", text: [tone ? TAG_FOR_TUTOR[tone] : "", ...lines].filter(Boolean).join(" ") });
  if (opts.spoken) voice.say(opts.spoken);
}

/** What the learner wrote or said, with its maths rendered; the tutor gets it as written. */
function learnerSays(text: string, spoken = false) {
  voice.stop();
  stopTutor();
  scene.fadeInk();
  const bubble = el("div", `msg learner${spoken ? " spoken" : ""}`);
  setTex(bubble, learnerTex(text));
  thread.append(bubble);
  asks.hide();
  history.push({ role: "learner", text });
  scrollDown();
}

/** Something the learner did in the scene, shown in the chat and told to the tutor. */
function learnerDid(text: string, forTutor: string) {
  voice.stop();
  stopTutor();
  scene.fadeInk();
  thread.append(el("div", "msg learner action", icon(Hand), text));
  asks.hide();
  history.push({ role: "learner", text: `(In the scene) ${forTutor}` });
  scrollDown();
}

// ---------- the tutor model ----------

let tutorTurn: AbortController | null = null;
/** The turn whose first words have arrived; until then, the tutor is thinking. */
let tutorHeardFrom: AbortController | null = null;

function stopTutor() {
  tutorTurn?.abort();
  tutorTurn = null;
}

/**
 * Lets the tutor model reply to the learner's last line, or speak up
 * unprompted with a nudge, streaming into the thread and the voice.
 *
 * What the tutor does in the scene happens as its voice reaches the words it
 * goes with: each action rides in the sentence it was written in, and a task
 * appears once the tutor has finished speaking. Its marks from before fade first.
 */
async function askTheTutor(opts: { notTheAnswer?: NotTheAnswer; nudge?: "idle" | "fidgeting"; fallback?: string; reflecting?: boolean } = {}) {
  stopTutor();
  asks.hide();
  const turn = new AbortController();
  tutorTurn = turn;
  const body = tutorMessage();
  const p = el("p", "typing");
  body.append(p);
  scene.fadeInk();
  let text = "";
  let said = "";
  /** Both parts as the tutor wrote them, cues included, for the tutor to see again next turn. */
  const raw = { say: "", write: "" };
  /** What it put on the board. */
  const notes: string[] = [];
  const sentences = new SentenceSplitter<() => void>((s, cues) => voice.say(s, cues.map((c) => ({ at: c.at, run: c.item }))));
  const actions: SceneAction[] = [];
  const { ok } = await askTutor(
    {
      lessonId: lesson.id, step: current, solved: [...solved], scene: describeScene(), history,
      notTheAnswer: opts.notTheAnswer, tries, nudge: opts.nudge, provider: tutorModel(),
      predicting: Boolean(guessing()), reflecting: opts.reflecting, board: board.working(),
      ...(agent ? { objects: agent.objects() } : {}),
    },
    {
      say: (t) => {
        if (turn.signal.aborted) return;
        tutorHeardFrom = turn;
        said += t;
        raw.say += t;
        lastWords = "tutor";
        sentences.push(t);
      },
      text: (t) => {
        if (turn.signal.aborted) return;
        tutorHeardFrom = turn;
        if (voice.muted) mascot.chatter();
        text += t;
        raw.write += t;
        lastWords = "tutor";
        p.classList.remove("typing");
        setTex(p, text, { streaming: true });
        scrollDown();
      },
      note: (t) => {
        if (turn.signal.aborted) return;
        notes.push(t);
        board.add("tutor", t);
      },
      action: (a, cue, channel) => {
        if (turn.signal.aborted) return;
        actions.push(a);
        raw[channel] += `[[${cue}]]`;
        sentences.cue(() => run([a]));
      },
      task: (t) => {
        if (turn.signal.aborted) return;
        sentences.cue(() => setTask(t));
      },
      edit: (ops) => {
        if (!turn.signal.aborted) agent?.edit(ops);
      },
      reveal: (id) => {
        if (turn.signal.aborted) return;
        raw.say += `[[show ${id}]]`;
        sentences.cue(() => agent?.reveal(id));
      },
    },
    turn.signal,
    agent ? "/api/tutor-agent" : "/api/tutor",
  );
  // Anything the tutor drew but never cued appears once it has finished speaking.
  if (agent && !turn.signal.aborted) sentences.cue(() => agent.revealAll());
  if (tutorTurn === turn) tutorTurn = null;
  // The last words, and anything cued after them.
  if (!turn.signal.aborted) sentences.flush();
  let written = [raw.say.trim() && `SAY: ${raw.say.trim()}`, raw.write.trim() && `WRITE: ${raw.write.trim()}`, ...notes.map((n) => `NOTE: ${n}`)].filter(Boolean).join("\n");
  // The whole reply is in: a formula the model left unclosed now shows as well as it can.
  if (text.trim()) setTex(p, text);
  if (!text.trim() && said.trim()) {
    // Only spoken: the chat still needs it, for anyone with the sound off.
    text = said.trim();
    p.classList.remove("typing");
    setTex(p, text);
  } else if (!text.trim()) {
    // Nothing came back (no connection, no key, or interrupted before a word): fall back to the lesson's own words.
    // Speaking up unprompted has nothing to fall back to: better silence than a canned line.
    text = turn.signal.aborted || opts.nudge ? "" : (opts.fallback ?? "I couldn't answer just now. Try a hint, or ask me again.");
    p.classList.remove("typing");
    if (text) {
      setTex(p, text);
    } else {
      p.closest(".msg")?.remove();
    }
    written = text;
  }
  if (written) history.push({ role: "tutor", text: written });
  log("tutor", { step: lesson.steps[current]!.id, reply: text, said, notes, actions, nudge: opts.nudge ?? null, provider: tutorModel(), ok });
  // Follow-ups to what it said; questions for a smaller next step once the learner seems stuck.
  if (text && !turn.signal.aborted && !opts.reflecting) {
    const unsolved = !solved.has(lesson.steps[current]!.id);
    void asks.offer(unsolved && (tries >= 2 || opts.nudge) ? "stuck" : "reply");
  }
}

function stepDivider(i: number, step: Step) {
  const b = el("b", "", step.title);
  thread.append(el("div", "divider", `Step ${i + 1}`, " · ", b));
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

/** Carries out scene actions from the lesson or the tutor; the scene marks their changes as not the learner's. */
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
  tries = 0;
  nudged.clear();
  setTask(null);
  taskTools.clear();
  scene.clearMarks();
  agent?.reset(i, [...solved]);
  scene.setLayers(step.layers);
  scene.setLabels?.(step.labels ?? {});
  run(step.onEnter as SceneAction[] | undefined);

  stopTutor();
  board.setStep(i);
  stepDivider(i, step);
  history.push({ role: "tutor", text: `Step ${i + 1}: ${step.title}` });
  // A guess comes first, before the tools that would answer it.
  const predict = guessing();
  if (predict) tutorSays(predict.prompt, { spoken: predict.say });
  else tutorSays(step.prompt, { spoken: step.intro });
  for (const layer of [...(predict?.scene?.layers ?? []), ...(solved.has(step.id) ? [] : (step.pick?.layers ?? []))]) {
    scene.apply({ type: "showLayer", layer, on: true } as SceneAction);
  }
  for (const layer of predict?.scene?.hide ?? []) scene.apply({ type: "showLayer", layer, on: false } as SceneAction);
  scene.setTools(liveTools(step));
  renderComposer(step);
  renderTools(step);
  renderProgress();
  asks.reset();
  void asks.offer("start");
  log("step_enter", { step: step.id });
}

/** The learner's guess before the step: never right or wrong; the step itself will answer it. */
function guess(step: Step, option: string) {
  guesses.set(step.id, option);
  log("guess", { step: step.id, guess: option });
  for (const layer of step.predict?.scene?.hide ?? []) scene.apply({ type: "showLayer", layer, on: true } as SceneAction);
  sounds.tick();
  tutorSays(step.prompt, { spoken: step.intro });
  scene.setTools(liveTools(step));
  renderComposer(step);
  renderTools(step);
  void asks.offer("start");
}

// ---------- composer ----------

const compose = $<HTMLFormElement>("compose");
const sendBtn = $<HTMLButtonElement>("send");
/** The step is done and the lesson can move on. */
let canGoOn = false;
const hintBtn = $<HTMLButtonElement>("hint");
/** What the empty input says for this step; the mic shows its own state over it. */
let basePlaceholder = "";

/** Where the learner writes: maths or words (math-input.ts). */
const reply = new MathInput({
  label: "Your answer",
  vars: () => {
    const a = lesson.steps[current]!.answer;
    return a.kind === "expression" || a.kind === "vector" ? a.vars : [];
  },
  submit: () => compose.requestSubmit(),
  input: () => {
    renderSend();
    // Out of the way while the learner writes their own; back if they clear it.
    $("asks").toggleAttribute("data-typing", !!reply.value);
  },
});

const asks = new AskRow($("asks"), {
  turn: (moment) =>
    closing || guessing() ? null : { lessonId: lesson.id, step: current, solved: [...solved], scene: describeScene(), history, moment, asked: [] },
  stillFits: () => tutorTurn === null && !closing && !guessing() && mic.state === "idle",
  ask: (q, source) => {
    log("ask_suggested", { step: lesson.steps[current]!.id, text: q.text, kind: q.kind, source });
    send(q.text, false);
    requestAnimationFrame(() => reply.focus());
  },
  hover: (about) => scene.apply({ type: "highlight", target: about } as SceneAction),
  tex: (b, text) => setTex(b, learnerTex(text)),
  shown: scrollDown,
});
$("field").prepend(reply.root);
compose.prepend(reply.switchButton);

/** Maths while the step asks for a formula or a number; words otherwise. */
function inputModeFor(step: Step): InputMode {
  const a = step.answer;
  return !solved.has(step.id) && !guessing() && (a.kind === "expression" || a.kind === "number" || a.kind === "vector") ? "maths" : "words";
}

function renderComposer(step: Step) {
  const done = solved.has(step.id);
  const ending = done && (closing === "reflect" || closing === "replying");
  const predict = guessing();
  const a = step.answer;
  const chips = $("chips");
  chips.replaceChildren();
  canGoOn = done && !ending;
  reply.clear();
  reply.setMode(inputModeFor(step));
  basePlaceholder =
    ending ? "In your own words"
    : done ? "Ask about this step"
    : predict ? (predict.scene?.how ?? "Make a guess")
    : a.kind === "expression" ? "Type the formula"
    : a.kind === "number" ? "Type a number"
    : a.kind === "vector" ? "Type a vector, like ⟨x, 0, 1⟩"
    : a.kind === "choice" ? (step.pick?.how ?? "Pick one, or ask")
    : "Ask a question";
  reply.placeholder = basePlaceholder;
  renderSend();
  updateHintButton(step);
  if (ending) {
    if (closing === "reflect") {
      const skip = el("button", "chip", "Skip");
      skip.type = "button";
      skip.addEventListener("click", finishLesson);
      chips.append(skip);
    }
    reply.focus();
    return;
  }
  if (done) {
    reply.focus();
    return;
  }
  if (predict) {
    for (const o of predict.options) {
      const b = el("button", "chip");
      setTex(b, o.label);
      b.type = "button";
      b.dataset.option = o.id;
      b.addEventListener("click", () => {
        learnerSays(o.label);
        guess(step, o.id);
      });
      chips.append(b);
    }
    return;
  }

  if (a.kind === "choice") {
    for (const o of a.options) {
      const b = el("button", "chip");
      setTex(b, o.label);
      b.type = "button";
      b.dataset.option = o.id;
      b.addEventListener("click", () => {
        if (b.dataset.wrong !== undefined) return;
        learnerSays(o.label);
        pick(step, o.id);
      });
      chips.append(b);
    }
  }
  if (a.kind === "expression" || a.kind === "number" || a.kind === "vector") reply.focus();
}

compose.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = reply.value;
  if (!text) {
    if (canGoOn) goOn();
    return;
  }
  reply.clear();
  renderSend();
  send(text, false);
});

/**
 * A message from the learner, typed or spoken: an answer, a guess, a choice, or
 * something for the tutor. Typed maths is plain ("3x^2") or TeX from the maths
 * field ("$3x^{2}$"); the checker reads both, and the chat shows both rendered.
 */
function send(text: string, spoken: boolean) {
  const step = lesson.steps[current]!;
  if (closing === "reflect") {
    learnerSays(text, spoken);
    log("reflect", { text });
    closing = "replying";
    renderComposer(step);
    void askTheTutor({ reflecting: true }).then(finishLesson);
    return;
  }
  const predict = guessing();
  if (predict) {
    // "I think near the edge" is as much a guess as the chip; anything else is for the tutor.
    learnerSays(text, spoken);
    const option = typedChoice(predict.options, text);
    if (option) guess(step, option);
    else {
      log("ask", { step: step.id, text });
      void askTheTutor();
    }
    return;
  }
  const kind = step.answer.kind;
  const answerable = !solved.has(step.id) && (kind === "expression" || kind === "number" || kind === "vector");
  const r = answerable ? readAnswer(step, text) : null;
  // "I think it's near the edge" picks that option as surely as the chip does.
  const option = !solved.has(step.id) && step.answer.kind === "choice" ? typedChoice(step.answer.options, text) : null;
  learnerSays(text, spoken);
  if (option) {
    pick(step, option);
    return;
  }
  if (!r || r.unreadable) {
    // A question or a thought, not an answer: the tutor replies.
    log("ask", { step: step.id, text });
    void askTheTutor({ fallback: r?.feedback });
    return;
  }
  // The step's answer counts wherever it is typed; anything else counts against the lesson's question only.
  if (r.ok || lastWords === "lesson") {
    judge(step, text, r);
    return;
  }
  log("ask", { step: step.id, text });
  void askTheTutor({ notTheAnswer: { counted: false, note: r.feedback } });
}

/** Checks typed or spoken text as an answer; "three pi over two" counts as much as "3pi/2". */
function readAnswer(step: Step, text: string) {
  const r = checkAnswer(step.answer, text, scene.state);
  if (!r.unreadable || text.startsWith("$")) return r;
  const spoken = checkAnswer(step.answer, spokenToMath(text), scene.state);
  return spoken.unreadable ? r : spoken;
}

/** An option picked, from the chips or by typing it; a wrong one stays crossed out. */
function pick(step: Step, option: string) {
  const r = checkAnswer(step.answer, option, scene.state);
  judge(step, option, r);
  const chip = $("chips").querySelector<HTMLElement>(`[data-option="${option}"]`);
  if (!r.ok && chip) chip.dataset.wrong = "";
}

/** After this many wrong answers on a step, the tutor takes over from the lesson's set feedback and changes tack. */
const STUCK_AFTER = 3;

/**
 * Logs an answer and replies to it. A wrong answer gets the lesson's own
 * feedback for a known mistake, otherwise (or once stuck) the tutor helps find
 * the slip. The log says which, so the teacher's replay shows what the learner saw.
 */
function judge(step: Step, input: string, r: CheckResult) {
  if (r.ok) {
    log("answer", { step: step.id, input, ok: true, feedback: null });
    markSolved(step);
    return;
  }
  tries += 1;
  mascot.react("wrong");
  const byTutor = !r.feedback || tries >= STUCK_AFTER;
  log("answer", { step: step.id, input, ok: false, feedback: r.feedback ?? null, reply: byTutor ? "tutor" : "feedback" });
  sounds.wrong();
  if (byTutor) void askTheTutor({ notTheAnswer: { counted: true, note: r.feedback }, fallback: r.feedback ?? "Not quite. Try again, or ask for a hint." });
  else {
    tutorSays(r.feedback!, { tone: "wrong", spoken: r.say });
    if (tries >= 2) void asks.offer("stuck");
  }
  delete compose.dataset.shake;
  void compose.offsetWidth; // restart the animation
  compose.dataset.shake = "";
}

/** How long the scene has to show why an answer is right before the words come. */
const REVEAL_PAUSE_MS = 700;

/**
 * The right-answer moment: a chime and the scene answering at once, the words a
 * beat later (the reveal for their guess, then the insight), and after the last
 * step, the closing question.
 */
function markSolved(step: Step) {
  if (solved.has(step.id)) return;
  solved.add(step.id);
  mascot.react(current === lesson.steps.length - 1 ? "celebrate" : "correct");
  setTask(null);
  log("step_solved", { step: step.id, hints: hintsShown.get(step.id) ?? 0 });
  voice.stop();
  stopTutor();
  sounds.right();
  run(step.onSolved as SceneAction[] | undefined);
  renderTools(step);
  hintBtn.disabled = true;
  const at = current;
  window.setTimeout(() => {
    // The result goes on the board with the insight, even if the learner has already moved on.
    board.solve(step.id);
    if (current !== at) return;
    const guessed = step.predict?.options.find((o) => o.id === guesses.get(step.id));
    // "Correct" is for an answer given; a step done in the scene speaks for itself.
    const tone = step.answer.kind === "scene" ? undefined : "right";
    tutorSays([...(guessed ? [guessed.reveal] : []), step.insight], { tone, spoken: step.say });
    if (current === lesson.steps.length - 1) {
      closing = "reflect";
      tutorSays(lesson.reflect.prompt, { spoken: lesson.reflect.say });
    }
    renderComposer(step);
    if (!closing) void asks.offer("solved");
  }, REVEAL_PAUSE_MS);
}

/** The end: the whole problem answered, and what the learner can now do. */
function finishLesson() {
  if (closing === "done") return;
  closing = "done";
  const body = tutorMessage();
  const outro = el("p");
  setTex(outro, lesson.outro);
  const list = el("ul", "recap");
  for (const line of lesson.recap) {
    const li = el("li");
    setTex(li, line);
    list.append(li);
  }
  body.append(outro, el("p", "recap-title", "What you can do now"), list);
  scrollDown();
  log("lesson_done", {});
  renderComposer(lesson.steps[current]!);
}

function updateHintButton(step: Step) {
  hintBtn.disabled = (hintsShown.get(step.id) ?? 0) >= step.hints.length || solved.has(step.id) || Boolean(guessing());
  explainBtn.hidden = !step.explain;
  explainBtn.disabled = explained.has(step.id) || Boolean(guessing());
}

const explainBtn = $<HTMLButtonElement>("explain");
explainBtn.addEventListener("click", () => {
  const step = lesson.steps[current]!;
  if (!step.explain || explained.has(step.id)) return;
  explained.add(step.id);
  log("explain", { step: step.id });
  voice.stop();
  stopTutor();
  scene.fadeInk();
  explainCard(step.explain, "explain");
  updateHintButton(step);
});

/**
 * The textbook's explanation, or the lesson's background, as a card in the
 * thread. It is for reading, so the voice only says that it's there.
 */
function explainCard(text: string, kind: "explain" | "background") {
  const body = tutorMessage("explain");
  body.closest(".msg")!.classList.add("reading");
  if (kind === "background") body.querySelector(".tag")!.lastChild!.textContent = "Background";
  for (const para of text.split(/\n\n+/)) {
    const p = el("p");
    setTex(p, para);
    body.append(p);
  }
  lastWords = "lesson";
  history.push({ role: "tutor", text: `(${kind === "background" ? "Background" : "The textbook's explanation"}) ${text}` });
  voice.say(kind === "background" ? "Here's what to know going in." : "Here's how the book explains it.");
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
  scene.fadeInk();
  tutorSays(hint, { tone: "hint" });
  updateHintButton(step);
});

/**
 * Once a step is done, the send button turns into the way on: "Next", in the
 * same spot, so nothing new appears. Typing a question turns it back into send,
 * and Enter in an empty box moves on.
 */
function renderSend() {
  const go = canGoOn && !reply.value;
  const following = lesson.steps[current + 1];
  if (go) {
    const [label, ic] = following ? ["Next", ArrowRight] : user ? ["Your lessons", ArrowRight] : ["Start over", RotateCcw];
    goLabel.replaceChildren(label, icon(ic));
    sendBtn.dataset.go = "";
  } else {
    delete sendBtn.dataset.go;
  }
  sendBtn.setAttribute("aria-label", go ? (following ? `Next: ${following.title}` : goLabel.textContent!) : canGoOn ? "Send" : "Check answer");
  if (go && following) sendBtn.dataset.tip = following.title;
  else delete sendBtn.dataset.tip;
}

function goOn() {
  voice.stop();
  if (current + 1 < lesson.steps.length) enterStep(current + 1);
  else if (user) location.href = "/";
  else location.reload();
}

// ---------- scene toolbar ----------

/** The tools live now: the step's own, and any a task from the tutor brought out. The tools that would answer a guess come out once it is made. */
function liveTools(step: Step) {
  const predict = guessing();
  return new Set<string>(predict ? (predict.scene?.tools ?? []) : [...step.tools, ...taskTools]);
}

const ui: ToolUI = {
  button(label, ic, onClick, opts = {}) {
    const b = el("button", `tool${opts.iconOnly ? " icon" : ""}${opts.cls ? ` ${opts.cls}` : ""}`, icon(ic));
    b.type = "button";
    if (opts.iconOnly) {
      b.setAttribute("aria-label", label);
      b.dataset.tip = label;
    } else {
      b.append(label);
    }
    if (opts.pressed !== undefined) b.setAttribute("aria-pressed", String(opts.pressed));
    b.addEventListener("click", onClick);
    return b;
  },
  slider(label, ic, { min, max, step, value }, set, fmt) {
    const input = el("input");
    Object.assign(input, { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
    input.setAttribute("aria-label", label);
    const out = el("output", "", fmt(value));
    // A drag fires more inputs than frames: rebuild the scene once per frame, for the latest value.
    let pending = false;
    const apply = () => {
      if (!pending) return;
      pending = false;
      set(Number(input.value));
    };
    input.addEventListener("input", () => {
      out.textContent = fmt(Number(input.value));
      if (!pending) requestAnimationFrame(apply);
      pending = true;
    });
    input.addEventListener("change", apply);
    return el("label", "slider", icon(ic), label, input, out);
  },
};

const VIEW_TOOLS: [View, string, IconNode][] = [
  ["default", "Perspective view", Box],
  ["top", "Top view", Square],
  ["side", "Side view", RectangleHorizontal],
];

function renderTools(step: Step) {
  const box = $("tools");
  box.replaceChildren();
  // The World ↔ Math dial comes first: it is about what the scene is, before how it is seen.
  const dial = scene.worldControl();
  if (dial) box.append(dial, el("span", "sep"));
  for (const [view, label, ic] of VIEW_TOOLS) {
    box.append(ui.button(label, ic, () => {
      scene.setView(view);
      log("view", { view });
    }, { iconOnly: true }));
  }
  const tools = liveTools(step);
  scene.setTools(tools);
  const extras = scene.toolControls(tools, ui);
  if (extras.length) box.append(el("span", "sep"), ...extras);
}

scene.onChange((c, driven) => {
  const step = lesson.steps[current]!;
  if (!driven) answerInScene(step, c);
  // Only the learner's own move answers a step done in the scene: the tutor showing it doesn't.
  if (!driven && step.answer.kind === "scene" && !solved.has(step.id) && checkAnswer(step.answer, "", scene.state).ok) {
    // A beat to watch what they just did (the wheel spin up, the walker arrive) before the lesson answers.
    window.setTimeout(() => {
      if (lesson.steps[current] === step) markSolved(step);
    }, SCENE_SETTLE_MS);
  }
  if (driven) return;
  if (scene.redrawsTools(c)) renderTools(step);
  // The learner acting is the learner moving on from what the tutor marked.
  scene.fadeInk();
  settle(c);
});

/**
 * A guess or a choice made in the scene. A click answers at once; a drag (a
 * sketch, a water level) only lights up the chip it picks, for the learner to
 * lock in when they are happy with it.
 */
function answerInScene(step: Step, c: SceneChange) {
  const predict = guessing();
  const choice = step.answer.kind === "choice" && !solved.has(step.id) ? step.answer : null;
  const read = predict ? predict.scene?.read : choice ? step.pick?.read : undefined;
  if (!read) return;
  const option = read(scene.state as never, c as never);
  const chips = $("chips");
  for (const chip of chips.querySelectorAll<HTMLElement>("[data-picked]")) delete chip.dataset.picked;
  if (!option) return;
  const label = (predict ? predict.options : choice!.options).find((o) => o.id === option)?.label ?? option;
  const pickDef = predict ? predict.scene : step.pick;
  if (spec.settles(c) || pickDef?.lockIn) {
    const chip = chips.querySelector<HTMLElement>(`[data-option="${option}"]`);
    if (chip && chip.dataset.wrong === undefined) chip.dataset.picked = "";
    return;
  }
  if (choice && chips.querySelector(`[data-option="${option}"][data-wrong]`)) return;
  learnerSays(label);
  if (predict) guess(step, option);
  else pick(step, option);
}

/** How long a scene answer shows before the step is marked solved. */
const SCENE_SETTLE_MS = 1200;
/** A drag counts where the learner lets it rest, not every value it passes on the way: this long still. */
const DRAG_SETTLE_MS = 450;

const settleTimers = new Map<SceneChange["kind"], number>();

/** A learner's change to the scene, once it has come to rest. */
function settle(c: SceneChange) {
  const dragged = spec.settles(c);
  clearTimeout(settleTimers.get(c.kind));
  // A lap finished (or a walk started) says more than the drag of the walker that came before it.
  if (c.kind === "walk_done" || c.kind === "walk_start") clearTimeout(settleTimers.get("walk_to"));
  if (!dragged) return settled(c);
  settleTimers.set(c.kind, window.setTimeout(() => settled(c), DRAG_SETTLE_MS));
}

/**
 * Logs a settled change and tells the tutor about it: as the task it finishes,
 * if there is one, or else in the line of what the learner did in the scene.
 * Setting a size over and over (the radius, the rings) without settling on one is fidgeting.
 */
function settled(c: SceneChange) {
  log("scene", c);
  if (!finishTask(c)) tellTutor(c);
  // Dragging a size or a place back and forth (not the walker round a lap) without settling is fidgeting.
  if (spec.settles(c) && c.kind !== "walk_to") fidget();
}

/**
 * The learner's own moves in the scene since anyone last spoke, as one line in
 * the conversation the tutor sees. The chat doesn't show it: the learner saw it happen.
 */
let sceneLine: { line: ChatLine; moves: string[] } | null = null;
const MAX_MOVES = 6;

function tellTutor(c: SceneChange) {
  const did = spec.describeChange(c);
  if (!did) return;
  if (!sceneLine || history.at(-1) !== sceneLine.line) {
    sceneLine = { line: { role: "learner", text: "" }, moves: [] };
    history.push(sceneLine.line);
  }
  sceneLine.moves = [...sceneLine.moves, did].slice(-MAX_MOVES);
  sceneLine.line.text = `(In the scene) ${sceneLine.moves.join(". ")}.`;
}

// ---------- hands-on tasks from the tutor ----------

let task: SceneTask | null = null;
/** Tools a task brought out in this step; they stay until the step changes. */
const taskTools = new Set<string>();
const taskCard = $("task");
const taskText = el("span", "text");
taskCard.append(el("span", "ic ic-task", icon(Hand)), el("span", "ic ic-done", icon(Check)), taskText);
let taskTimer = 0;

function setTask(t: SceneTask | null) {
  task = t;
  clearTimeout(taskTimer);
  if (!t) {
    if (!taskCard.hidden) leaveTaskCard();
    return;
  }
  taskTools.add(spec.tasks.tool(t.kind));
  run(spec.tasks.layers(t.kind).map((layer: string) => ({ type: "showLayer", layer, on: true }) as SceneAction));
  renderTools(lesson.steps[current]!);

  taskText.textContent = t.prompt;
  delete taskCard.dataset.done;
  delete taskCard.dataset.leaving;
  taskCard.hidden = false;
  // Restart the entrance even when one task replaces another.
  taskCard.style.animation = "none";
  void taskCard.offsetWidth;
  taskCard.style.animation = "";
  log("task", { step: lesson.steps[current]!.id, task: t });
}

function leaveTaskCard() {
  taskCard.dataset.leaving = "";
  taskTimer = window.setTimeout(() => {
    taskCard.hidden = true;
    delete taskCard.dataset.leaving;
  }, 260);
}

/** Finishes the waiting task if this change does it; returns whether it did. */
function finishTask(c: SceneChange): boolean {
  const t = task;
  const did = t && spec.tasks.check(t, c);
  if (!t || !did) return false;
  task = null;
  sounds.tick();
  taskCard.dataset.done = "";
  taskTimer = window.setTimeout(leaveTaskCard, 1200);
  log("task_done", { step: lesson.steps[current]!.id, task: t, did });
  mascot.react("nod");
  learnerDid(did, `Done: "${t.prompt}". ${did}.`);
  void askTheTutor();
  return true;
}

// ---------- readouts ----------

/** The scene for the tutor: what is drawn, plus only the numbers the learner can see. */
function describeScene() {
  const seen = [...readoutBox.querySelectorAll(".readout")].map((r) => `${r.querySelector<HTMLElement>(".label")?.dataset.raw}: ${r.querySelector("b")?.textContent}`);
  const waiting = task ? `\ntask waiting for the learner: "${task.prompt}" (${task.kind})` : "";
  return `${scene.describe()}\nreadouts on screen: ${seen.length ? seen.join("; ") : "none"}${waiting}${agent ? `\n${agent.describe()}` : ""}`;
}

const readoutBox = $("readouts");
let readoutsSeen = "";
function updateReadouts() {
  requestAnimationFrame(updateReadouts);
  // Nothing on screen changed, and neither did which readouts are on: nothing to do.
  const seen = `${scene.revision}|${current}|${[...readouts].join()}|${[...taskTools].join()}`;
  if (seen === readoutsSeen) return;
  readoutsSeen = seen;
  const items = scene.readouts(readouts, liveTools(lesson.steps[current]!));
  const key = items.map(([k]) => k).join("|");
  if (readoutBox.dataset.key !== key) {
    readoutBox.dataset.key = key;
    readoutBox.replaceChildren(
      ...items.map(([k]) => {
        const label = el("span", "label");
        setTex(label, k);
        label.dataset.raw = k;
        return el("div", "readout", label, el("b"));
      }),
    );
  }
  items.forEach(([, v], i) => {
    const b = readoutBox.children[i]?.querySelector("b");
    if (b && b.textContent !== v) b.textContent = v;
  });
}
requestAnimationFrame(updateReadouts);

// ---------- voice toggle ----------

const voiceBtn = $<HTMLButtonElement>("voice");
function renderVoiceButton() {
  const label = voice.muted ? "Turn sound on" : "Mute sound";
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
    log("speech", { text: t });
    reply.clear();
    renderSend();
    send(t, true);
  },
  error: (message) => {
    reply.placeholder = message;
    setTimeout(() => {
      if (mic.state === "idle") reply.placeholder = basePlaceholder;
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

// ---------- the tutor's companion ----------

const mascot = new Mascot($("mascot"), {
  mood: () =>
    tutorTurn && tutorHeardFrom !== tutorTurn ? "thinking"
    : mic.state !== "idle" || (reply.focused && reply.value) ? "listening"
    : "idle",
  speech: () => voice.speech,
  focus: () => scene.focus(),
});

const MASCOT_HIDDEN_KEY = "mascot-hidden";
const mascotBtn = $<HTMLButtonElement>("mascotToggle");
function showMascot(on: boolean) {
  mascot.show(on);
  localStorage.setItem(MASCOT_HIDDEN_KEY, on ? "0" : "1");
  const label = on ? "Hide mascot" : "Show mascot";
  mascotBtn.replaceChildren(icon(on ? Eye : EyeClosed));
  mascotBtn.setAttribute("aria-label", label);
  mascotBtn.setAttribute("aria-pressed", String(on));
  mascotBtn.dataset.tip = label;
}
mascotBtn.addEventListener("click", () => {
  const on = mascotBtn.getAttribute("aria-pressed") !== "true";
  showMascot(on);
  log("mascot", { on });
});
showMascot(localStorage.getItem(MASCOT_HIDDEN_KEY) !== "1");

// ---------- speaking up unprompted ----------

/** Quiet this long on an unsolved step, and the tutor speaks up. */
const IDLE_MS = 30_000;
/** This many slider drags within FIDGET_MS without solving, and the tutor speaks up. */
const FIDGETS = 5;
const FIDGET_MS = 30_000;

/** Ways the tutor has already spoken up in this step: each at most once. */
const nudged = new Set<"idle" | "fidgeting">();
let lastActive = Date.now();
let drags: number[] = [];

function busy() {
  return voice.busy || tutorTurn !== null || mic.state !== "idle";
}

/** Returns whether the tutor spoke up; not while it is already talking, and each way at most once a step. */
function speakUp(why: "idle" | "fidgeting") {
  const step = lesson.steps[current]!;
  if (solved.has(step.id) || nudged.has(why) || busy()) return false;
  nudged.add(why);
  log("nudge", { step: step.id, why });
  mascot.react("nudge");
  void askTheTutor({ nudge: why });
  return true;
}

function fidget() {
  const now = Date.now();
  drags = [...drags.filter((t) => now - t < FIDGET_MS), now];
  // A slider task in progress is the learner doing what was asked, not fidgeting.
  if (drags.length >= FIDGETS && !task && speakUp("fidgeting")) drags = [];
}

for (const type of ["pointerdown", "keydown", "wheel"]) {
  document.addEventListener(type, () => (lastActive = Date.now()), { capture: true, passive: true });
}
setInterval(() => {
  // Time the tutor spends talking, and time away from the tab, isn't the learner being quiet.
  if (busy() || document.hidden) lastActive = Date.now();
  else if (Date.now() - lastActive > IDLE_MS && speakUp("idle")) lastActive = Date.now();
}, 1000);

// ---------- start ----------

/** The lesson's background, one click away under the problem. */
function offerBackground(text: string) {
  const b = el("button", "chip ghost", icon(BookOpen), "What to know first");
  b.type = "button";
  b.addEventListener("click", () => {
    b.remove();
    log("background", {});
    voice.stop();
    explainCard(text, "background");
  }, { once: true });
  thread.append(el("div", "offer", b));
}

async function start() {
  const [signedIn, progress] = await boot;
  user = signedIn;
  // Pick up at the first step not yet solved. With every step done, the lesson starts over, for review.
  const done = lesson.steps.filter((s) => progress.solved?.includes(s.id));
  let resumeAt = lesson.steps.findIndex((s) => !done.includes(s));
  // In development, ?step=N opens a lesson at step N, for checking each step's picture.
  const jump = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get("step")) : 0;
  if (jump > 0 && jump < lesson.steps.length) {
    for (const s of lesson.steps.slice(0, jump)) if (!done.includes(s)) done.push(s);
    resumeAt = jump;
  }
  if (done.length && resumeAt > 0) {
    for (const s of done) {
      solved.add(s.id);
      board.solve(s.id, { quiet: true });
    }
    tutorSays(["Welcome back. Here's where we are.", lesson.problem], { spoken: "Welcome back. Let's pick up where you left off." });
    enterStep(resumeAt);
  } else {
    tutorSays(["Here's the problem we'll work through together.", lesson.problem], { spoken: lesson.intro });
    if (lesson.background) offerBackground(lesson.background);
    enterStep(0);
  }
}
void start();

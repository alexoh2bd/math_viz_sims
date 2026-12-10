import { type CuePiece, CueStream, cueGuide, parseCue } from "../shared/cues.ts";
import { type Channel, ReplyStream } from "../shared/reply.ts";
import type { Answer, Lesson, NotTheAnswer, SceneAction } from "../shared/lesson.ts";
import { lessons } from "../shared/lessons/index.ts";
import { SceneGraph } from "../shared/edit-scene/graph.ts";
import { COLORS, KINDS, type Op, type SceneObject } from "../shared/edit-scene/ops.ts";
import { specFor } from "../shared/scenes/index.ts";
import type { Args, SceneTask } from "../shared/scenes/spec.ts";

const MAX_ROUNDS = 3;
const MAX_HISTORY = 40;
/** Notes the tutor may put on the board in one turn, and how long each may be. */
const MAX_NOTES = 2;
const MAX_NOTE_LENGTH = 160;
const MAX_BOARD_LINES = 40;

/** The parts of a reply that are said or written, which may carry scene cues; a note never does. */
type Spoken = Exclude<Channel, "note">;

export type ChatLine = { role: "learner" | "tutor"; text: string };

/** A line of working on the learner's board: theirs, or a note of the tutor's. */
export type BoardLine = { by: "learner" | "tutor"; text: string };

/** The models the tutor can run on; the learner picks one per turn. */
export const PROVIDERS = ["openrouter", "chatgpt"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Why the tutor speaks up without being asked. */
export const NUDGES = ["idle", "fidgeting"] as const;
export type Nudge = (typeof NUDGES)[number];

/**
 * What the client sends for one tutor turn: a reply to the learner's last
 * line, or, with a nudge, the tutor speaking up unprompted.
 */
export type TutorRequest = {
  lessonId: string;
  step: number;
  solved: string[];
  /** The scene as plain text (MathScene.describe()). */
  scene: string;
  history: ChatLine[];
  /** Set when the learner's last line read as maths but wasn't the step's answer. */
  notTheAnswer?: NotTheAnswer;
  /** Wrong answers so far on this step. */
  tries?: number;
  nudge?: Nudge;
  /** The learner is making the step's guess before starting it. */
  predicting?: boolean;
  /** The lesson is over and the learner has just explained it in their own words. */
  reflecting?: boolean;
  /** The working on the board for the current step, in order. */
  board?: BoardLine[];
  /** What the tutor has drawn in the scene so far (edit_scene). */
  objects?: SceneObject[];
  provider: Provider;
};

/** One line of the streamed reply (newline-delimited JSON). */
export type TutorEvent =
  /** Written, for the chat. */
  | { type: "text"; text: string }
  /** Said aloud: a few words that react and steer. */
  | { type: "say"; text: string }
  /** A line for the learner's board. */
  | { type: "note"; text: string }
  /** A scene cue the tutor wrote at this point in what it said (or wrote); `cue` is how it was written. */
  | { type: "action"; action: SceneAction; cue: string; channel: Spoken }
  | { type: "task"; task: SceneTask }
  /** Changes the tutor made to the scene with edit_scene, to apply in order. */
  | { type: "edit"; ops: Op[] }
  | { type: "error"; message: string }
  | { type: "done" };

// The conversation in OpenAI chat-completions shapes, which every tutor model speaks.
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ChatTool = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };

/** The language model behind the tutor: one streamed completion, text as it comes and tool calls at the end. */
export type TutorModel = {
  streamChat(req: { system: string; messages: ChatMessage[]; tools: ChatTool[]; onText: (t: string) => void }): Promise<{ text: string; toolCalls: ToolCall[] }>;
};

/**
 * One Socratic tutor turn on the model the turn asks for. Text streams to the
 * learner as it is written; the scene cues in it are checked here and passed on
 * as scene actions in their place in the text, and a hands-on task comes as a
 * tool call. A model that isn't configured refuses the turn.
 */
export function createTutor(opts: { models: Partial<Record<Provider, TutorModel>> }) {
  return async function respond(body: unknown): Promise<Response> {
    const req = parseRequest(body);
    if (typeof req === "string") return Response.json({ error: req }, { status: 400 });
    const model = opts.models[req.provider];
    if (!model) return Response.json({ error: `the ${req.provider} model is not configured` }, { status: 503 });
    const lesson = lessons[req.lessonId]!;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (e: TutorEvent) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(e)}\n`));
        try {
          await runTurn(lesson, req, model, send);
        } catch (err) {
          console.error("tutor failed", err);
          send({ type: "error", message: "The tutor couldn't answer just now." });
        }
        send({ type: "done" });
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  };
}

async function runTurn(lesson: Lesson, req: TutorRequest, model: TutorModel, send: (e: TutorEvent) => void) {
  const system = systemPrompt(lesson, req);
  const messages: ChatMessage[] = req.history
    .slice(-MAX_HISTORY)
    .map((l): ChatMessage => ({ role: l.role === "learner" ? "user" : "assistant", content: l.text }));
  if (req.nudge) messages.push({ role: "user", content: NUDGE_NOTE[req.nudge] });
  let taskSet = false;
  let wrote = false;
  const drawn = new SceneGraph();
  drawn.restore(req.objects);
  let notes = 0;
  /** A note arrives in pieces; it goes to the board once its line is complete. */
  let noteLine = "";
  const endNote = () => {
    const text = noteLine.replace(/\[\[[^\]]*\]\]/g, "").trim();
    noteLine = "";
    if (!text || notes >= MAX_NOTES || text.length > MAX_NOTE_LENGTH) return;
    notes++;
    send({ type: "note", text });
  };
  const note = (text: string) => {
    const lines = (noteLine + text).split("\n");
    noteLine = lines.pop()!;
    for (const line of lines) {
      noteLine = line;
      endNote();
    }
  };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = new ReplyStream();
    const cues: Record<Spoken, CueStream> = { say: new CueStream(), write: new CueStream() };
    let channel: Channel = "write";
    /** Moving on to another part finishes the one before. */
    const finish = (part: Channel) => {
      if (part === "note") endNote();
      else pass(part, cues[part].flush());
    };
    const pass = (from: Spoken, pieces: CuePiece[]) => {
      for (const piece of pieces) {
        if ("text" in piece) {
          wrote = true;
          send({ type: from === "say" ? "say" : "text", text: piece.text });
          continue;
        }
        const action = parseCue(lesson, piece.cue);
        // A cue that doesn't read is left out; the words around it still stand.
        if (typeof action === "string") console.warn(`tutor cue [[${piece.cue}]] refused: ${action}`);
        else send({ type: "action", action, cue: piece.cue, channel: from });
      }
    };
    const take = (parts: { channel: Channel; text: string }[]) => {
      for (const part of parts) {
        if (part.channel !== channel) finish(channel);
        channel = part.channel;
        if (channel === "note") note(part.text);
        else pass(channel, cues[channel].push(part.text));
      }
    };
    const { text, toolCalls } = await model.streamChat({ system, messages, tools: toolsFor(lesson), onText: (t) => take(reply.push(t)) });
    take(reply.flush());
    finish(channel);
    if (!toolCalls.length) return;
    messages.push({ role: "assistant", content: text || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      const reply = (content: string) => messages.push({ role: "tool", tool_call_id: call.id, content });
      if (call.function.name === "edit_scene") {
        const { applied, errors } = drawn.apply(opsOf(call.function.arguments));
        if (errors.length) console.warn(`tutor edit_scene refused: ${errors.join("; ")} (arguments: ${call.function.arguments.slice(0, 400)})`);
        if (applied.length) send({ type: "edit", ops: applied });
        reply(`${applied.length ? "Done." : "Nothing changed."}${errors.length ? ` Not done: ${errors.join("; ")}.` : ""}\nWhat you have drawn now:\n${drawn.describe()}`);
        continue;
      }
      if (call.function.name !== "ask_in_scene") {
        reply(`There is no tool called ${call.function.name}. Use the scene through cues in your text, like ${cueGuide(lesson)[0]![0]}, or edit_scene.`);
        continue;
      }
      const task = taskSet ? "only one task at a time" : toTask(lesson, call.function.arguments);
      if (typeof task === "string") {
        reply(`Not set: ${task}`);
      } else {
        taskSet = true;
        send({ type: "task", task });
        reply("The task is on screen. Leave it to the learner; the lesson will tell you when they have done it.");
      }
    }
    // A reply already written stands on its own; only ask again when the model has said nothing yet.
    if (wrote) return;
  }
}

// ---------- the hands-on task tool ----------

/** The tutor's one tool: a hands-on task, in the terms of the lesson's scene kind. */
export function toolsFor(lesson: Lesson): ChatTool[] {
  const spec = specFor(lesson);
  return [
    tool(
      "ask_in_scene",
      "Give the learner one small hands-on task, shown as a card over the scene; the tool it needs appears for them. " +
        spec.tasks.describe(lesson as never) +
        " A task is one action, done the first time it happens. For a second action, set another task after the learner has done the first.",
      {
        prompt: { type: "string", description: "The task as the learner reads it, at most 80 characters, e.g. \"Drop a wheel right at the centre\"." },
        kind: { type: "string", enum: [...spec.tasks.kinds] },
        min: { type: "number" },
        max: { type: "number" },
        x: { type: "number" },
        y: { type: "number" },
      },
      ["prompt", "kind"],
    ),
    EDIT_SCENE,
  ];
}

const num3 = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 };
const vec3 = { type: "array", items: { anyOf: [{ type: "number" }, { type: "string" }] }, minItems: 3, maxItems: 3, description: "[x, y, z]: numbers, or expressions as text" };
const range = { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 };

const EDIT_SCENE: ChatTool = tool(
  "edit_scene",
  "Change the scene yourself: draw your own objects, change or remove them, move the camera anywhere, or animate. " +
    "Kinds and their fields: point {at}; vector {from, vec} (vec may use x, y, z: the point it starts from, so the field there is vec: [\"-y\", \"x\", \"x*z\"]); " +
    "curve {r in t, t: [start, end]}; level {g in x and y, value, z}: the curve where g(x, y) = value, drawn at height z (a number, or in x and y), for a contour or any curve you'd otherwise have to solve for; " +
    "surface {z in x and y, x: [min, max], y: [min, max]} (a rectangle) or {r in u and v, u: [..], v: [..]} (a disk of radius R: r = [\"u*cos(v)\", \"u*sin(v)\", height], u: [0, R], v: [0, 2*pi]); field {F in x, y, z}; label {at, text}. " +
    "Numbers or expressions as text (\"cos(t)\", \"2*pi\"). Any component may use s, a value that animate sweeps. Coordinates are the scene's maths ones, z up.",
  {
    ops: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["add", "update", "remove", "camera", "animate"] },
          id: { type: "string", description: "Your name for the object, like T1 (remove: \"all\" removes all of yours)" },
          kind: { type: "string", enum: [...KINDS] },
          at: vec3,
          from: { ...vec3, description: "vector: where it starts. camera: the point to look from" },
          vec: vec3,
          r: vec3,
          F: vec3,
          t: range,
          u: range,
          v: range,
          x: range,
          y: range,
          z: { anyOf: [{ type: "number" }, { type: "string" }] },
          g: { anyOf: [{ type: "number" }, { type: "string" }], description: "level: g(x, y)" },
          value: { type: "number", description: "level: the value g takes on the curve" },
          text: { type: "string" },
          label: { type: "string", description: "A short tag beside the object, TeX between $...$" },
          color: { type: "string", enum: [...COLORS] },
          look_at: num3,
          s: { ...range, description: "animate: sweep s from s[0] to s[1]" },
          seconds: { type: "number" },
        },
        required: ["op"],
      },
    },
  },
);

/** The ops in an edit_scene call, read leniently: models sometimes send the list as a JSON string, or one op on its own. */
export function opsOf(rawArgs: string): unknown {
  let a: unknown;
  try {
    a = JSON.parse(rawArgs || "{}");
  } catch {
    return "arguments were not valid JSON";
  }
  if (Array.isArray(a)) return a;
  const o = a as { ops?: unknown; op?: unknown } | null;
  if (!o || typeof o !== "object") return o;
  let ops = o.ops;
  if (typeof ops === "string") {
    try {
      ops = JSON.parse(ops);
    } catch {
      return ops;
    }
  }
  if (ops && typeof ops === "object" && !Array.isArray(ops)) return [ops];
  if (ops === undefined && typeof o.op === "string") return [o];
  return ops;
}

function tool(name: string, description: string, properties: Record<string, object>, required = Object.keys(properties)): ChatTool {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required } } };
}

/** Checks an ask_in_scene call against the lesson. Returns the task, or why it was refused. */
export function toTask(lesson: Lesson, rawArgs: string): SceneTask | string {
  let a: Args;
  try {
    const parsed: unknown = JSON.parse(rawArgs || "{}");
    if (!parsed || typeof parsed !== "object") return "arguments must be an object";
    a = parsed as Args;
  } catch {
    return "arguments were not valid JSON";
  }
  const spec = specFor(lesson);
  const prompt = typeof a.prompt === "string" ? a.prompt.trim() : "";
  if (!prompt || prompt.length > 100) return "prompt must be a short text, at most 80 characters";
  if (typeof a.kind !== "string" || !spec.tasks.kinds.includes(a.kind)) return `kind must be one of ${spec.tasks.kinds.join(", ")}`;
  return spec.tasks.parse(lesson as never, a.kind, prompt, a);
}

// ---------- prompt ----------

function describeAnswer(lesson: Lesson, i: number) {
  const a = lesson.steps[i]!.answer;
  switch (a.kind) {
    case "choice":
      return `the option "${a.options.find((o) => o.id === a.correct)?.label}"`;
    case "expression":
      return `$${a.target}$ (in ${a.vars.join(" and ")})`;
    case "number":
      return `${Number(a.target.toFixed(4))}`;
    case "vector":
      return `$\\langle ${a.target.join(", ")} \\rangle$ (in ${a.vars.join(", ")})`;
    case "scene":
      return "done in the scene, not typed";
  }
}

function mistakes(lesson: Lesson, i: number): string[] {
  const a = lesson.steps[i]!.answer;
  if (a.kind === "choice") return a.options.flatMap((o) => (o.feedback ? [`"${o.label}": ${o.feedback}`] : []));
  if (a.kind === "expression") return (a.misconceptions ?? []).map((m) => `$${m.expr}$: ${m.feedback}`);
  if (a.kind === "number") return (a.misconceptions ?? []).map((m) => `${Number(m.value.toFixed(4))}: ${m.feedback}`);
  if (a.kind === "vector") return (a.misconceptions ?? []).map((m) => `$\\langle ${m.expr.join(", ")} \\rangle$: ${m.feedback}`);
  return [];
}

/** How the learner gives each kind of step's answer, for the tutor to point them there. */
const HOW_TO_ANSWER: Record<Answer["kind"], string> = {
  choice: "pick it from the options under the chat",
  expression: "type it in",
  vector: "type it in, as $\\langle a, b, c \\rangle$",
  number: "type it in",
  scene: "do it in the scene",
};

const NUDGE_NOTE: Record<Nudge, string> = {
  idle: "(No message: the learner has been quiet for a while.)",
  fidgeting: "(No message: the learner keeps moving the slider without settling on anything.)",
};

export function systemPrompt(lesson: Lesson, req: TutorRequest): string {
  const step = lesson.steps[req.step]!;
  const solvedNow = req.solved.includes(step.id);
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : "- none");
  const spec = specFor(lesson);
  const l = lesson as never;
  return `You are the tutor in an interactive maths lesson. The learner sees this chat beside a 3D scene they can rotate and use.
Who you are teaching: ${lesson.audience}. Treat them as capable: brisk and warm, never babyish. Explain new notation in plain words the first time it comes up.

How you reply: you talk and write at once, like a teacher at the board. Every reply has two parts, in this order, each on its own line:
SAY: what you say aloud. A few words, at most about twelve, that react and steer: "Nice, that's half of it." "Hmm, look at the sign again." "${spec.examples[0]![0]}" Never explain here, never read out maths, and never repeat what you write.
WRITE: what appears in the chat: the explanation and the question, in one to three short sentences. It must make sense on its own, without the voice. Maths as inline TeX between single dollar signs, like $3x^2$; close every one you open, numbers too ($0.17$), and never use $ for anything else. No markdown: no asterisks, lists, headings or bold.
NOTE: a line for the learner's board, so the pieces they collect stay in front of them. Add one whenever the learner has just got a piece right (a derivative, a substitution, a partial result: "$\\partial Q/\\partial x = 3x^2$") or needed a fact to go on ("$dA = r\\,dr\\,d\\theta$ in polar"). Leave it out for questions, chat and wrong answers. An equation or a few words, not an explanation. At most two NOTE lines in a reply, each on its own line, after WRITE. Never note the answer to the current step or anything that gives it away, and never repeat what the board already has.

How to teach:
- Be Socratic: one short question or nudge at a time, so the learner does the thinking. Build on what they just said.
- Never give the answer to the current step, or anything that gives it away, even if asked directly. Offer a smaller question instead.
- Praise only what is right. A reply that doesn't answer your question (a typo, "yes", "ok", "idk", a guess at something else) is not progress: ask again more simply, or offer a smaller step. Never answer your own question for them.
- When they push back ("just tell me", "this is boring"), acknowledge it in a few words and make the next step smaller and quicker. Don't hand over the working.
- Prefer doing to telling. When the learner could see something for themselves, set one small hands-on task with ask_in_scene and say what to notice. The lesson tells you when they have done it, in a line starting "(In the scene)".
- The learner can also move things in the scene with their own hands: ${spec.hands(l)}. Lines starting "(In the scene)" tell you what they did and what it showed; build on it ("you moved that outward: what happened?").
${lesson.scene.kind === "field" ? "- The scene has name tags on what this step is about (listed below). Call things by those names.\n" : ""}- Tie the maths to the real situation in the problem when it helps the learner picture it.
- Teach at the board: when you mention something in the scene, mark it as you say it (see "Pointing at the scene").
- Stay inside the current step. Don't teach, ask about or work through later steps; the lesson moves on once this step's answer is in. When the learner has it, tell them to ${HOW_TO_ANSWER[step.answer.kind]}.
- The lesson checks answers to the step and tells the learner. Answers to your own smaller questions you check yourself, and say plainly when one is wrong.
- Trust the scene over the learner's report. If they say they did something the scene below doesn't show, tell them kindly it hasn't happened yet and how to do it.
- A task waiting in the scene stays until it is done: build on it, never contradict it.
- Stay on this lesson; steer back gently from anything else.
- The learner writes maths in a maths box, so in their messages and board lines it comes as TeX between dollar signs, like $\\frac{3\\pi}{2}$, or typed plain, like 3pi/2. Both are ordinary maths: read them as written.
- Beside the chat is the learner's board: the problem, what each solved step established, and their working on this step. They write their own lines of working there; read them, build on them, and point to them when they are lost ("look at your second line").
- Sometimes you speak up without being asked, when the lesson sees the learner go quiet or fidget. Then offer one small next move: a question, something to look at, or a task. Don't repeat yourself, and don't remark on their silence.

Pointing at the scene:
Put a cue in double square brackets in your SAY line, right after the words it illustrates. The learner never sees or hears the cue; the mark appears in the scene as your voice reaches that spot, so "${spec.examples[0]![0]}" lands on the words before the cue.
${cueGuide(lesson).map(([use, what]) => `- ${use}: ${what}`).join("\n")}
How to use them:
- Mark what you are talking about, and only that: usually one cue, at most three in a reply.
- Let the words carry it: "this one", "out here", "follow it round". Never describe your marks ("I've drawn a ring").
- ${spec.pointing(l)}
- Your marks fade when the learner acts and when you reply again; mark something again to refer back to it.
- A mark never gives the answer away: don't label the thing they are asked to find.
- Marks are you showing. When the learner could find it out by doing it, set a task with ask_in_scene instead.

Changing the scene yourself (edit_scene):
The lesson sets up the scene, but you can change it whenever a picture would help more than words: draw a vector at a point, a curve or surface from a formula, a point or a label; move the camera anywhere; animate something along s. When the learner asks to see something the lesson's scene doesn't have (a vector it doesn't show, a view from underneath, a surface for comparison), draw it or move the camera this way rather than settling for the nearest cue. Write SAY and WRITE first, then call edit_scene in the same reply. Your objects stay until you change or remove them, or the step changes; the scene below lists them under "drawn by you". The same rule as marks: never draw the answer to the current step.
For example: SAY: It heads this way here. WRITE: … and in the same reply edit_scene({"ops": [{"op": "add", "id": "T1", "kind": "vector", "from": [1, 0, 0], "vec": [0, 1, 0], "label": "$\\mathbf r'(0)$"}]}). To look from underneath: {"op": "camera", "from": [0, -1, -3], "look_at": [0, 0, 0]}.
For example:
${spec.examples.map(([say, write]) => `SAY: ${say}\nWRITE: ${write}`).join("\nOr:\n")}

Lesson: ${lesson.title}
Problem: ${lesson.problem}
Topic: ${lesson.topic} (section ${lesson.section} of a standard calculus course)
${spec.context(l)}

The steps:
${lesson.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.goal}`).join("\n")}

Now: step ${req.step + 1}, "${step.title}".
The learner was asked: ${step.prompt}
Goal: ${step.goal}
${solvedNow ? `The learner has solved this step (answer: ${describeAnswer(lesson, req.step)}), so you may discuss it freely.` : `Correct answer, secret, never reveal it: ${describeAnswer(lesson, req.step)}.`}
Common mistakes and what to say:
${list(mistakes(lesson, req.step))}
Hints the lesson offers, gentle to strong:
${list(step.hints)}
The insight to land once they get it: ${step.insight}${step.explain ? `\nThe textbook explanation the learner can open (use its ideas and words): ${step.explain}` : ""}
Steps solved so far: ${req.solved.length ? req.solved.join(", ") : "none"}
The board:
${board(lesson, req)}
${aboutTheAnswer(req.notTheAnswer)}${stuck(req.tries ?? 0)}${guessing(lesson, req)}${closing(lesson, req)}
The scene right now:
${req.scene}`;
}

/** What the learner's board shows: the results of solved steps, then this step's working. */
function board(lesson: Lesson, req: TutorRequest) {
  const known = lesson.steps.filter((s) => req.solved.includes(s.id)).map((s) => s.result);
  const lines = (req.board ?? []).map((l) => `(${l.by === "learner" ? "learner" : "your note"}) ${l.text}`);
  return `What we know:\n${known.length ? known.map((k) => `- ${k}`).join("\n") : "- nothing yet"}\nWorking on this step:\n${lines.length ? lines.map((l) => `- ${l}`).join("\n") : "- nothing written yet"}`;
}

function guessing(lesson: Lesson, req: TutorRequest) {
  const predict = lesson.steps[req.step]!.predict;
  if (!req.predicting || !predict) return "";
  return `\nRight now the learner is making a guess before starting this step. They were asked: ${predict.prompt} The options: ${predict.options.map((o) => `"${o.label}"`).join(", ")}. A guess can't be wrong, and you never say which is right: if they ask, help them reason about it briefly, then ask them to pick one of the options under the chat.\n`;
}

function closing(lesson: Lesson, req: TutorRequest) {
  if (!req.reflecting) return "";
  return `\nThe lesson is finished, and you asked the learner to explain in their own words: ${lesson.reflect.prompt} Their last message is their explanation. WRITE two or three sentences: what they got right, and at most one gap filled in or one slip fixed. Ask nothing more.\n`;
}

function aboutTheAnswer(n: NotTheAnswer | undefined) {
  if (!n) return "";
  if (n.counted) {
    const note = n.note ? ` The lesson's note for this mistake: ${n.note}` : "";
    return `\nThe learner's last message was an answer to this step, and the lesson marked it wrong.${note} Help them find the slip without giving the answer.\n`;
  }
  const note = n.note ? ` (as an answer to the step it is a known mistake: ${n.note})` : "";
  return `\nThe learner's last message is maths but not this step's answer${note}. It came after your last words, so it most likely answers your own question: if so, check it yourself and say plainly whether it is right, then go on from there. Only if it was clearly meant as the answer to the whole step, help them find the slip without giving the answer.\n`;
}

function stuck(tries: number) {
  if (tries < 3) return "";
  return `\nThey have given ${tries} wrong answers on this step, so they are stuck: change tack. Break it into a smaller question, or set a task in the scene that shows the idea.\n`;
}

// ---------- request checking ----------

function parseRequest(body: unknown): TutorRequest | string {
  if (!body || typeof body !== "object") return "expected a JSON object";
  const b = body as Record<string, unknown>;
  if (typeof b.lessonId !== "string" || !lessons[b.lessonId]) return "unknown lesson";
  const lesson = lessons[b.lessonId]!;
  if (typeof b.step !== "number" || !Number.isInteger(b.step) || b.step < 0 || b.step >= lesson.steps.length) return "step out of range";
  if (!Array.isArray(b.solved) || !b.solved.every((s) => typeof s === "string")) return "solved must be a list of step ids";
  if (typeof b.scene !== "string" || b.scene.length > 4000) return "scene must be a short text";
  if (!Array.isArray(b.history) || !b.history.length) return "history must not be empty";
  const history: ChatLine[] = [];
  for (const l of b.history as unknown[]) {
    const line = l as Record<string, unknown> | null;
    if (!line || (line.role !== "learner" && line.role !== "tutor") || typeof line.text !== "string" || line.text.length > 4000) return "bad history line";
    history.push({ role: line.role, text: line.text });
  }
  if (b.nudge !== undefined && !(NUDGES as readonly unknown[]).includes(b.nudge)) return `nudge must be one of ${NUDGES.join(", ")}`;
  const nudge = b.nudge as Nudge | undefined;
  // Without a nudge the tutor is replying, so there must be something to reply to.
  if (!nudge && history.at(-1)!.role !== "learner") return "the last history line must be the learner's";
  const tries = typeof b.tries === "number" && Number.isInteger(b.tries) && b.tries >= 0 ? b.tries : 0;
  if (b.provider !== undefined && !(PROVIDERS as readonly unknown[]).includes(b.provider)) return `provider must be one of ${PROVIDERS.join(", ")}`;
  const provider = (b.provider as Provider | undefined) ?? "openrouter";
  const notTheAnswer = readNotTheAnswer(b.notTheAnswer);
  if (typeof notTheAnswer === "string") return notTheAnswer;
  const board = readBoard(b.board);
  if (typeof board === "string") return board;
  const objects = Array.isArray(b.objects) ? (b.objects as SceneObject[]) : [];
  return { lessonId: b.lessonId, step: b.step, solved: b.solved as string[], scene: b.scene, history, notTheAnswer, tries, nudge, provider, predicting: b.predicting === true, reflecting: b.reflecting === true, board, objects };
}

function readBoard(v: unknown): BoardLine[] | string {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_BOARD_LINES) return `board must be a list of at most ${MAX_BOARD_LINES} lines`;
  const lines: BoardLine[] = [];
  for (const l of v as unknown[]) {
    const line = l as Record<string, unknown> | null;
    if (!line || (line.by !== "learner" && line.by !== "tutor") || typeof line.text !== "string" || line.text.length > 300) return "bad board line";
    lines.push({ by: line.by, text: line.text });
  }
  return lines;
}

function readNotTheAnswer(v: unknown): NotTheAnswer | undefined | string {
  if (v === undefined) return undefined;
  const n = v as Record<string, unknown> | null;
  if (!n || typeof n !== "object" || typeof n.counted !== "boolean") return "notTheAnswer must say whether it was counted";
  if (n.note !== undefined && (typeof n.note !== "string" || n.note.length > 500)) return "notTheAnswer.note must be a short text";
  return n.note === undefined ? { counted: n.counted } : { counted: n.counted, note: n.note };
}

import { LAYERS, type Lesson, type SceneAction, TARGETS, VIEWS } from "../shared/lesson.ts";
import { lessons } from "../shared/lessons/index.ts";
import { type SceneTask, TASK_KINDS, taskRange } from "../shared/tasks.ts";

const MAX_ROUNDS = 3;
const MAX_HISTORY = 40;

export type ChatLine = { role: "learner" | "tutor"; text: string };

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
  /** Set when the learner's last line was an answer to the step that the lesson marked wrong. */
  wrongAnswer?: boolean;
  /** Wrong answers so far on this step. */
  tries?: number;
  nudge?: Nudge;
  provider: Provider;
};

/** One line of the streamed reply (newline-delimited JSON). */
export type TutorEvent =
  | { type: "text"; text: string }
  | { type: "action"; action: SceneAction }
  | { type: "task"; task: SceneTask }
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
 * learner as it is written; scene tool calls are checked here and passed on as
 * scene actions. A model that isn't configured refuses the turn.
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
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { text, toolCalls } = await model.streamChat({ system, messages, tools: TOOLS, onText: (t) => send({ type: "text", text: t }) });
    if (text) wrote = true;
    if (!toolCalls.length) return;
    messages.push({ role: "assistant", content: text || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      const reply = (content: string) => messages.push({ role: "tool", tool_call_id: call.id, content });
      if (call.function.name === "ask_in_scene") {
        const task = taskSet ? "only one task at a time" : toTask(lesson, call.function.arguments);
        if (typeof task === "string") {
          reply(`Not set: ${task}`);
        } else {
          taskSet = true;
          send({ type: "task", task });
          reply("The task is on screen. Leave it to the learner; the lesson will tell you when they have done it.");
        }
        continue;
      }
      const result = toAction(lesson, call.function.name, call.function.arguments);
      if (typeof result === "string") {
        reply(`Not done: ${result}`);
      } else {
        send({ type: "action", action: result });
        reply("Done; the learner sees it now.");
      }
    }
    // A reply already written stands on its own; only ask again when the model has said nothing yet.
    if (wrote) return;
  }
}

// ---------- scene tools ----------

const TOOLS: ChatTool[] = [
  tool("highlight", "Make part of the scene pulse so the learner looks at it.", {
    target: { type: "string", enum: [...TARGETS], description: "region: the disk D; boundary or rim: the circle C; solid: the curl solid over D" },
  }),
  tool("annotate", "Pin a short label in the scene at a point (x, y on the plane, z = height).", {
    x: { type: "number" }, y: { type: "number" }, z: { type: "number" },
    text: { type: "string", description: "At most 40 characters." },
  }),
  tool("camera", "Turn the camera to a preset view.", { view: { type: "string", enum: [...VIEWS] } }),
  tool("set_radius", "Change the radius of the circle C.", { value: { type: "number" } }),
  tool("show_layer", "Show or hide a layer of the scene.", { layer: { type: "string", enum: [...LAYERS] }, on: { type: "boolean" } }),
  tool(
    "ask_in_scene",
    "Give the learner one small hands-on task, shown as a card over the scene; the tool it needs appears for them. " +
      "wheel: drop a paddle wheel whose distance from the centre is between min and max. " +
      "radius: drag the radius of C to between min and max. rings: set the number of rings to between min and max. " +
      "walk: walk once round C (no bounds). Leave out a bound to leave that side open. " +
      "A task is one action, done the first time it happens, so use the bounds to say where (a wheel at the centre: max 0.15; near the rim of the unit circle: min 0.85, max 1). " +
      "For a second action, set another task after the learner has done the first.",
    {
      prompt: { type: "string", description: "The task as the learner reads it, at most 80 characters, e.g. \"Drop a wheel right at the centre\"." },
      kind: { type: "string", enum: [...TASK_KINDS] },
      min: { type: "number" },
      max: { type: "number" },
    },
    ["prompt", "kind"],
  ),
];

function tool(name: string, description: string, properties: Record<string, object>, required = Object.keys(properties)): ChatTool {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required } } };
}

/** Checks an ask_in_scene call against the lesson. Returns the task, or why it was refused. */
export function toTask(lesson: Lesson, rawArgs: string): SceneTask | string {
  let a: Record<string, unknown>;
  try {
    a = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
  } catch {
    return "arguments were not valid JSON";
  }
  const prompt = typeof a.prompt === "string" ? a.prompt.trim() : "";
  if (!prompt || prompt.length > 100) return "prompt must be a short text, at most 80 characters";
  if (typeof a.kind !== "string" || !(TASK_KINDS as readonly string[]).includes(a.kind)) return `kind must be one of ${TASK_KINDS.join(", ")}`;
  const kind = a.kind as SceneTask["kind"];
  if (kind === "walk") return { prompt, kind, min: 0, max: 0 };
  const [lo, hi] = taskRange(lesson, kind);
  const min = a.min ?? lo, max = a.max ?? hi;
  if (typeof min !== "number" || typeof max !== "number" || !Number.isFinite(min) || !Number.isFinite(max)) return "min and max must be numbers";
  if (min < lo || max > hi || min > max) return `bounds must satisfy ${lo} <= min <= max <= ${Number(hi.toFixed(2))}`;
  return { prompt, kind, min, max };
}

/** Checks a tool call against the lesson. Returns the scene action, or why it was refused. */
export function toAction(lesson: Lesson, name: string, rawArgs: string): SceneAction | string {
  let a: Record<string, unknown>;
  try {
    a = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
  } catch {
    return "arguments were not valid JSON";
  }
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
  switch (name) {
    case "highlight":
      return oneOf(TARGETS, a.target) ? { type: "highlight", target: a.target } : `target must be one of ${TARGETS.join(", ")}`;
    case "camera":
      return oneOf(VIEWS, a.view) ? { type: "camera", view: a.view } : `view must be one of ${VIEWS.join(", ")}`;
    case "show_layer":
      return oneOf(LAYERS, a.layer) && typeof a.on === "boolean" ? { type: "showLayer", layer: a.layer, on: a.on } : `layer must be one of ${LAYERS.join(", ")} and on a boolean`;
    case "set_radius": {
      const [lo, hi] = lesson.region.radiusRange;
      return isNum(a.value) && a.value >= lo && a.value <= hi ? { type: "setRadius", value: a.value } : `value must be between ${lo} and ${hi}`;
    }
    case "annotate": {
      const E = lesson.extent;
      if (![a.x, a.y, a.z].every(isNum) || typeof a.text !== "string" || !a.text.trim()) return "needs numbers x, y, z and a text";
      const [x, y, z] = [a.x, a.y, a.z] as number[];
      if (Math.abs(x!) > E || Math.abs(y!) > E || z! < 0 || z! > 10) return `x and y must be within ±${E}, z between 0 and 10`;
      return { type: "annotate", at: [x!, y!, z!], text: a.text.trim().slice(0, 40) };
    }
    default:
      return `there is no tool called ${name}`;
  }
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
    case "scene":
      return "done in the scene, not typed";
  }
}

function mistakes(lesson: Lesson, i: number): string[] {
  const a = lesson.steps[i]!.answer;
  if (a.kind === "choice") return a.options.flatMap((o) => (o.feedback ? [`"${o.label}": ${o.feedback}`] : []));
  if (a.kind === "expression") return (a.misconceptions ?? []).map((m) => `$${m.expr}$: ${m.feedback}`);
  if (a.kind === "number") return (a.misconceptions ?? []).map((m) => `${Number(m.value.toFixed(4))}: ${m.feedback}`);
  return [];
}

const NUDGE_NOTE: Record<Nudge, string> = {
  idle: "(No message: the learner has been quiet for a while.)",
  fidgeting: "(No message: the learner keeps moving the slider without settling on anything.)",
};

export function systemPrompt(lesson: Lesson, req: TutorRequest): string {
  const step = lesson.steps[req.step]!;
  const solvedNow = req.solved.includes(step.id);
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : "- none");
  return `You are the tutor in an interactive maths lesson. The learner sees this chat beside a 3D scene they can rotate and use.

How to teach:
- Be Socratic: one short question or nudge at a time, so the learner does the thinking. Build on what they just said.
- Never give the answer to the current step, or anything that gives it away, even if asked directly. Offer a smaller question instead.
- One to three short sentences. Warm, calm, plain words. Your replies are also read aloud.
- Write maths as inline TeX between single dollar signs, like $3x^2$. No markdown: no asterisks, lists, headings or bold.
- Prefer doing to telling. When the learner could see something for themselves, set one small hands-on task with ask_in_scene and say what to notice. The lesson tells you when they have done it, in a line starting "(In the scene)".
- Use the scene when it helps: highlight, annotate, change the view, the radius or a layer with the tools, and say in words what to look at.
- You never decide whether an answer is right; the lesson checks answers typed in the chat. If the learner seems to have the answer, invite them to type it.
- Stay on this lesson; steer back gently from anything else.
- Sometimes you speak up without being asked, when the lesson sees the learner go quiet or fidget. Then say one short sentence offering one small next move: a question, something to look at, or a task. Don't repeat yourself, and don't remark on their silence.

Lesson: ${lesson.title}
Problem: ${lesson.problem}
The field is $\\mathbf F = ${lesson.field.tex}$, with curl $\\partial Q/\\partial x - \\partial P/\\partial y$.
In the scene x and y lie on the plane and z is height; the curl solid's height is curl × ${lesson.heightScale}.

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
The insight to land once they get it: ${step.insight}
Steps solved so far: ${req.solved.length ? req.solved.join(", ") : "none"}
${req.wrongAnswer ? "\nThe learner's last message was an answer to this step, and the lesson marked it wrong. Help them find the slip without giving the answer.\n" : ""}${stuck(req.tries ?? 0)}
The scene right now:
${req.scene}`;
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
  return { lessonId: b.lessonId, step: b.step, solved: b.solved as string[], scene: b.scene, history, wrongAnswer: b.wrongAnswer === true, tries, nudge, provider };
}

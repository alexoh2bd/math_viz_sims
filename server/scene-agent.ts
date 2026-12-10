// PROTOTYPE (docs/scene-agent.md): the tutor turn with one general scene tool,
// edit_scene, beside the spoken and written reply. It is the same small loop as
// server/tutor.ts (a streamed completion, tool calls checked here, their results
// fed back), with one addition: a call that fails, or a [[show id]] cue with no
// object behind it, gets one quiet round to repair it. The learner hears the
// first words at the speed of the first round; repairs never hold the voice up.

import { type CuePiece, CueStream, parseCue } from "../shared/cues.ts";
import type { Lesson } from "../shared/lesson.ts";
import { lessons } from "../shared/lessons/index.ts";
import { type Channel, ReplyStream } from "../shared/reply.ts";
import { contextFor } from "../shared/scene-agent/context.ts";
import { SceneGraph } from "../shared/scene-agent/graph.ts";
import { COLORS, KINDS, LIMITS, type Op } from "../shared/scene-agent/ops.ts";
import { specFor } from "../shared/scenes/index.ts";
import type { SceneTask } from "../shared/scenes/spec.ts";
import { type ChatMessage, type ChatTool, parseRequest, type Provider, systemPrompt, type TutorEvent, type TutorModel, type TutorRequest, toolsFor, toTask } from "./tutor.ts";

const MAX_ROUNDS = 3;
const MAX_HISTORY = 40;

type Spoken = Exclude<Channel, "note">;

export type AgentEvent =
  | Exclude<TutorEvent, { type: "done" }>
  /** Ops that passed the checks, to apply in order. Objects they add wait for their [[show id]] cue, or the end of the reply. */
  | { type: "edit"; ops: Op[] }
  /** The voice has reached [[show id]]: the object appears now. */
  | { type: "reveal"; id: string; channel: Spoken }
  | { type: "done" };

/**
 * When the model draws, relative to speaking: "same" writes SAY and WRITE and
 * calls edit_scene in the same reply (one round); "first" calls edit_scene, sees
 * the result, then speaks (two rounds).
 */
export type AgentMode = "same" | "first";

/** What a turn did, for logs and the live experiment. */
export type TurnStats = {
  rounds: number;
  /** ms from the start of the turn to the first spoken words. */
  firstSayMs: number | null;
  editCalls: number;
  opsApplied: number;
  opsRefused: number;
  errors: string[];
  /** Cues to objects that never got added. */
  danglingCues: string[];
  otherTools: string[];
  /** The raw arguments of each edit_scene call, as the model wrote them. */
  calls: string[];
  ops: Op[];
  said: string;
  wrote: string;
};

// ---------- the tool ----------

const num3 = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 };
const vec3 = { type: "array", items: { anyOf: [{ type: "number" }, { type: "string" }] }, minItems: 3, maxItems: 3, description: "[x, y, z]: numbers, or expressions as text" };
const range = { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 };

export const EDIT_SCENE: ChatTool = {
  type: "function",
  function: {
    name: "edit_scene",
    description:
      "Draw your own objects in the 3D scene, change or remove them, move the camera, or animate. " +
      "Kinds and their fields: point {at}; vector {from, vec} (vec may use x, y, z: the point it starts from, so the field there is vec: [\"-y\", \"x\", \"x*z\"]); " +
      "curve {r in t, t: [start, end]}; surface {z in x and y, x: [min, max], y: [min, max]} or {r in u and v, u: [..], v: [..]}; field {F in x, y, z}; label {at, text}. " +
      "Any component may use s, a value that animate sweeps. Coordinates are the scene's maths ones (z up).",
    parameters: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          maxItems: LIMITS.opsPerCall,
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
      required: ["ops"],
    },
  },
};

/** What the model is told about drawing, on top of the tutor's own instructions. */
export function drawingGuide(mode: AgentMode): string {
  const order =
    mode === "same"
      ? "Write SAY and WRITE first, then call edit_scene once, in the same reply, with all your ops."
      : "Call edit_scene first, with all your ops; once it answers, write SAY and WRITE.";
  return `
Drawing in the scene (edit_scene):
Besides pointing with cues, you can draw your own objects with the edit_scene tool: a vector at a point, a curve or surface from a formula, a point, a label; you can also move the camera anywhere and animate. Draw when a picture would answer better than words; most replies need nothing, or one or two objects.
${order}
Give each object a short id (like T1). Put [[show T1]] in your SAY line right after the words it goes with: it appears as your voice gets there. An object you never cue appears when you finish speaking.
Numbers or expressions as text: "cos(t)", "x*z", "2*pi". Use s for a value you animate (then call animate on that object).
Your objects stay until you remove them (op remove, id "all" clears them) or the step changes; the scene below lists them under "your objects". Use update to change one.
Rules: at most ${LIMITS.opsPerCall} ops in a call and ${LIMITS.objects} objects of yours. Stay inside the scene's box. Never draw or label the answer to the current step, or anything that gives it away. If a call is refused, you'll be told why: fix just that op.
For example: SAY: The hoop runs this way here [[show T1]]. then edit_scene({"ops": [{"op": "add", "id": "T1", "kind": "vector", "from": [1, 0, 0], "vec": [0, 1, 0], "label": "$\\mathbf r'(0)$"}]})`;
}

/** The ops in a call, read leniently: models sometimes send the list as a JSON string, or one op without the list. */
export function opsOf(args: unknown): unknown {
  const a = args as { ops?: unknown; op?: unknown } | null;
  if (Array.isArray(a)) return a;
  if (!a || typeof a !== "object") return a;
  let ops = a.ops;
  if (typeof ops === "string") {
    try {
      ops = JSON.parse(ops);
    } catch {
      return ops;
    }
  }
  if (ops && typeof ops === "object" && !Array.isArray(ops)) return [ops];
  if (ops === undefined && typeof a.op === "string") return [a];
  return ops;
}

// ---------- the turn ----------

export function createSceneAgentTutor(opts: { models: Partial<Record<Provider, TutorModel>>; mode?: AgentMode }) {
  return async function respond(body: unknown): Promise<Response> {
    const req = parseRequest(body);
    if (typeof req === "string") return Response.json({ error: req }, { status: 400 });
    const model = opts.models[req.provider];
    if (!model) return Response.json({ error: `the ${req.provider} model is not configured` }, { status: 503 });
    const objects = (body as { objects?: unknown }).objects;
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (e: AgentEvent) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(e)}\n`));
        try {
          await runAgentTurn(lessons[req.lessonId]!, req, objects, model, send, opts.mode ?? "same");
        } catch (err) {
          console.error("tutor (scene agent) failed", err);
          send({ type: "error", message: "The tutor couldn't answer just now." });
        }
        send({ type: "done" });
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  };
}

export async function runAgentTurn(
  lesson: Lesson,
  req: TutorRequest,
  objects: unknown,
  model: TutorModel,
  send: (e: AgentEvent) => void,
  mode: AgentMode = "same",
  now: () => number = () => performance.now(),
): Promise<TurnStats> {
  const t0 = now();
  const stats: TurnStats = { rounds: 0, firstSayMs: null, editCalls: 0, opsApplied: 0, opsRefused: 0, errors: [], danglingCues: [], otherTools: [], calls: [], ops: [], said: "", wrote: "" };
  const graph = new SceneGraph(contextFor(lesson, req.step, req.solved));
  graph.restore(objects);
  const layers = new Set((specFor(lesson).layers as readonly string[]).map((l) => l.toLowerCase()));
  const system = systemPrompt(lesson, req) + "\n" + drawingGuide(mode);
  const messages: ChatMessage[] = req.history
    .slice(-MAX_HISTORY)
    .map((l): ChatMessage => ({ role: l.role === "learner" ? "user" : "assistant", content: l.text }));
  if (req.nudge) messages.push({ role: "user", content: req.nudge === "idle" ? "(No message: the learner has been quiet for a while.)" : "(No message: the learner keeps moving the slider without settling on anything.)" });
  const tools = [...toolsFor(lesson), EDIT_SCENE];
  const cued = new Set<string>();
  let wrote = false;
  let taskSet = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    stats.rounds++;
    // Once the learner has the reply, later rounds only repair the drawing: their words are dropped.
    const quiet = wrote;
    const reply = new ReplyStream();
    const cues: Record<Spoken, CueStream> = { say: new CueStream(), write: new CueStream() };
    let channel: Channel = "write";
    let noteLine = "";
    const pass = (from: Spoken, pieces: CuePiece[]) => {
      for (const piece of pieces) {
        // A repair round's words and cues are dropped: the learner already has the reply.
        if (quiet) continue;
        if ("text" in piece) {
          if (from === "say" && stats.firstSayMs === null && piece.text.trim()) stats.firstSayMs = now() - t0;
          wrote = true;
          if (from === "say") stats.said += piece.text;
          else stats.wrote += piece.text;
          send({ type: from === "say" ? "say" : "text", text: piece.text });
          continue;
        }
        // [[show T1]] for one of the tutor's objects; [[show layer]] is still the lesson's layer.
        const m = /^(?:show|draw)\s+([A-Za-z][A-Za-z0-9_]*)$/.exec(piece.cue);
        if (m && !layers.has(m[1]!.toLowerCase())) {
          cued.add(m[1]!);
          send({ type: "reveal", id: m[1]!, channel: from });
          continue;
        }
        const action = parseCue(lesson, piece.cue);
        if (typeof action === "string") console.warn(`tutor cue [[${piece.cue}]] refused: ${action}`);
        else send({ type: "action", action, cue: piece.cue, channel: from });
      }
    };
    const finish = (part: Channel) => {
      if (part === "note") {
        const text = noteLine.replace(/\[\[[^\]]*\]\]/g, "").trim();
        noteLine = "";
        if (text && !quiet && text.length <= 160) send({ type: "note", text });
      } else pass(part, cues[part].flush());
    };
    const take = (parts: { channel: Channel; text: string }[]) => {
      for (const part of parts) {
        if (part.channel !== channel) finish(channel);
        channel = part.channel;
        if (channel === "note") {
          const lines = (noteLine + part.text).split("\n");
          noteLine = lines.pop()!;
          for (const line of lines) {
            noteLine = line;
            finish("note");
          }
        } else pass(channel, cues[channel].push(part.text));
      }
    };
    const { text, toolCalls } = await model.streamChat({ system, messages, tools, onText: (t) => take(reply.push(t)) });
    take(reply.flush());
    finish(channel);

    let trouble = false;
    const errorsBefore = stats.errors.length;
    if (toolCalls.length) messages.push({ role: "assistant", content: text || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      const answer = (content: string) => messages.push({ role: "tool", tool_call_id: call.id, content });
      if (call.function.name === "edit_scene") {
        stats.editCalls++;
        stats.calls.push(call.function.arguments);
        let args: unknown;
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          stats.errors.push("arguments were not valid JSON");
          answer("Refused: the arguments were not valid JSON. Call edit_scene again with {\"ops\": [...]}.");
          trouble = true;
          continue;
        }
        const { applied, errors } = graph.apply(opsOf(args));
        stats.opsApplied += applied.length;
        stats.opsRefused += errors.length;
        stats.errors.push(...errors);
        stats.ops.push(...applied);
        if (applied.length) send({ type: "edit", ops: applied });
        if (errors.length) trouble = true;
        answer(
          `${applied.length ? `Done: ${applied.map((o) => `${o.op}${"id" in o && o.id ? ` ${o.id}` : ""}`).join(", ")}.` : "Nothing was changed."}` +
            `${errors.length ? ` Refused: ${errors.join("; ")}. Fix just those with another edit_scene call, or leave them out.` : ""}` +
            `\nYour objects now:\n${graph.describe("tutor")}`,
        );
        continue;
      }
      if (call.function.name === "ask_in_scene") {
        const task: SceneTask | string = taskSet ? "only one task at a time" : toTask(lesson, call.function.arguments);
        if (typeof task === "string") answer(`Not set: ${task}`);
        else {
          taskSet = true;
          send({ type: "task", task });
          answer("The task is on screen. Leave it to the learner; the lesson will tell you when they have done it.");
        }
        continue;
      }
      stats.otherTools.push(call.function.name);
      answer(`There is no tool called ${call.function.name}.`);
    }
    // Cues to objects that never came: worth one repair round, once the model has finished drawing.
    // (One whose add was just refused is already explained in the tool's answer.)
    const roundErrors = stats.errors.slice(errorsBefore).join(" ");
    const dangling = [...cued].filter((id) => !graph.objects.has(id) && !roundErrors.includes(` ${id})`));
    if (dangling.length && (wrote || mode === "same")) {
      if (!toolCalls.length) messages.push({ role: "assistant", content: text });
      messages.push({ role: "user", content: `(System) You cued ${dangling.map((d) => `[[show ${d}]]`).join(", ")} but never added ${dangling.join(", ")}. Add ${dangling.length > 1 ? "them" : "it"} with edit_scene now; don't write anything else.` });
      trouble = true;
    }
    if (!trouble && wrote) break;
    if (!toolCalls.length && !trouble) break;
  }
  stats.danglingCues = [...cued].filter((id) => !graph.objects.has(id));
  return stats;
}

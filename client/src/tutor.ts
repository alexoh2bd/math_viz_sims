import type { NotTheAnswer, SceneAction } from "../../shared/lesson.ts";
import type { Op } from "../../shared/scene-agent/ops.ts";
import type { SceneTask } from "../../shared/scenes/spec.ts";

export type ChatLine = { role: "learner" | "tutor"; text: string };
/** A line of working on the learner's board: theirs, or a note of the tutor's. */
export type BoardLine = { by: "learner" | "tutor"; text: string };
/** The parts of a reply that can carry scene cues. */
export type Spoken = "say" | "write";

export type TutorTurn = {
  lessonId: string;
  step: number;
  solved: string[];
  scene: string;
  history: ChatLine[];
  /** Set when the learner's last line read as maths but wasn't the step's answer. */
  notTheAnswer?: NotTheAnswer;
  /** Wrong answers so far on this step. */
  tries?: number;
  /** Set when the tutor speaks up unprompted instead of replying. */
  nudge?: "idle" | "fidgeting";
  /** The learner is making the step's guess before starting it. */
  predicting?: boolean;
  /** The lesson is over and the learner has just explained it in their own words. */
  reflecting?: boolean;
  /** The working on the board for the current step, in order. */
  board?: BoardLine[];
  provider: "openrouter" | "chatgpt";
  /** PROTOTYPE: the tutor's own objects in the scene, for /api/tutor-agent to check edits against. */
  objects?: unknown[];
};

/**
 * Asks the tutor for one reply: what it says aloud (`say`), what it writes in
 * the chat (`text`), and any lines it puts on the board (`note`, one whole line
 * each). Said and written words arrive in pieces as they are written, with each
 * scene action in its place (`cue` is how the tutor wrote it, `channel` which
 * part it was in); a task arrives once the tutor has set one.
 */
export async function askTutor(
  turn: TutorTurn,
  on: {
    say: (t: string) => void;
    text: (t: string) => void;
    note: (t: string) => void;
    action: (a: SceneAction, cue: string, channel: Spoken) => void;
    task: (t: SceneTask) => void;
    /** PROTOTYPE (docs/scene-agent.md): edit_scene ops, and the [[show id]] cues that reveal what they add. */
    edit?: (ops: Op[]) => void;
    reveal?: (id: string) => void;
  },
  signal?: AbortSignal,
  url = "/api/tutor",
): Promise<{ ok: boolean }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(turn), signal });
  } catch {
    return { ok: false };
  }
  if (!res.ok || !res.body) return { ok: false };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let ok = true;
  for (;;) {
    const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (!line.trim()) continue;
      const e = JSON.parse(line) as { type: string; text?: string; action?: SceneAction; cue?: string; channel?: Spoken; task?: SceneTask; ops?: Op[]; id?: string };
      if (e.type === "text" && e.text) on.text(e.text);
      else if (e.type === "say" && e.text) on.say(e.text);
      else if (e.type === "note" && e.text) on.note(e.text);
      else if (e.type === "action" && e.action) on.action(e.action, e.cue ?? "", e.channel ?? "say");
      else if (e.type === "task" && e.task) on.task(e.task);
      else if (e.type === "edit" && e.ops) on.edit?.(e.ops);
      else if (e.type === "reveal" && e.id) on.reveal?.(e.id);
      else if (e.type === "error") ok = false;
    }
  }
  return { ok };
}

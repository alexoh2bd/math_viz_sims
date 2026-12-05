import type { SceneAction } from "../../shared/lesson.ts";

export type ChatLine = { role: "learner" | "tutor"; text: string };

export type TutorTurn = {
  lessonId: string;
  step: number;
  solved: string[];
  scene: string;
  history: ChatLine[];
  wrongAnswer?: boolean;
};

/**
 * Asks the tutor for one reply. Text arrives in pieces as it is written;
 * scene actions arrive whenever the tutor uses the scene.
 */
export async function askTutor(
  turn: TutorTurn,
  on: { text: (t: string) => void; action: (a: SceneAction) => void },
  signal?: AbortSignal,
): Promise<{ ok: boolean }> {
  let res: Response;
  try {
    res = await fetch("/api/tutor", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(turn), signal });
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
      const e = JSON.parse(line) as { type: string; text?: string; action?: SceneAction };
      if (e.type === "text" && e.text) on.text(e.text);
      else if (e.type === "action" && e.action) on.action(e.action);
      else if (e.type === "error") ok = false;
    }
  }
  return { ok };
}

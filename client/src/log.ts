// Sends what happens in a lesson to the server's session log. Logging never
// blocks or breaks the lesson: if the server is down, events are dropped.
//
// When the learner is signed in, the server attaches the session to them (via
// the sign-in cookie), which is what their teacher's dashboard reads.

function learnerId(): string {
  try {
    let id = localStorage.getItem("learnerId");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("learnerId", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

type Pending = { kind: string; payload: Record<string, unknown>; at: number; coalesce?: string };

/** How long events wait to go out together. */
const BATCH_MS = 250;

export function startSession(lessonId: string) {
  const session: Promise<string | null> = fetch("/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ learnerId: learnerId(), lessonId }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((b: { id: string } | null) => b?.id ?? null)
    .catch(() => null);

  // Events go out in batches, a batch at a time, so the server stores them in
  // the order they happened (an answer before the step it solved), which the
  // teacher report relies on. Each carries how long ago it happened, so its
  // time is right however long it waited.
  let queue: Promise<unknown> = session;
  let pending: Pending[] = [];
  let timer: number | null = null;

  function flush() {
    timer = null;
    const batch = pending;
    pending = [];
    if (!batch.length) return;
    queue = queue.then(async () => {
      const id = await session;
      if (!id) return;
      const now = performance.now();
      await fetch(`/api/sessions/${id}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: batch.map((e) => ({ kind: e.kind, payload: e.payload, ago: Math.round(now - e.at) })) }),
        keepalive: true,
      }).catch(() => {});
    });
  }
  addEventListener("pagehide", flush);

  /**
   * Log an event. Events with the same `coalesce` key in a row keep only the
   * last: a slider dragged through sixty values is one event, where it stopped.
   */
  return function log(kind: string, payload: Record<string, unknown> = {}, coalesce?: string) {
    const last = pending.at(-1);
    const e = { kind, payload, at: performance.now(), coalesce };
    if (coalesce && last?.coalesce === coalesce) pending[pending.length - 1] = e;
    else pending.push(e);
    timer ??= window.setTimeout(flush, BATCH_MS);
  };
}

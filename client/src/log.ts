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

export function startSession(lessonId: string) {
  const session: Promise<string | null> = fetch("/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ learnerId: learnerId(), lessonId }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((b: { id: string } | null) => b?.id ?? null)
    .catch(() => null);

  // Events are sent one at a time so the server stores them in the order they
  // happened (an answer before the step it solved), which the teacher report relies on.
  let queue: Promise<unknown> = session;

  return function log(kind: string, payload: Record<string, unknown> = {}) {
    queue = queue.then(async () => {
      const id = await session;
      if (!id) return;
      await fetch(`/api/sessions/${id}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, payload }),
      }).catch(() => {});
    });
  };
}

// Sends what happens in a lesson to the server's session log. Logging never
// blocks or breaks the lesson: if the server is down, events are dropped.

let browserLearnerId: string | undefined;

export function learnerId(): string {
  if (browserLearnerId) return browserLearnerId;
  try {
    let id = localStorage.getItem("learnerId");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("learnerId", id);
    }
    browserLearnerId = id;
  } catch {
    browserLearnerId = crypto.randomUUID();
  }
  return browserLearnerId;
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

  return function log(kind: string, payload: Record<string, unknown> = {}) {
    void session.then((id) => {
      if (!id) return;
      void fetch(`/api/sessions/${id}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, payload }),
      }).catch(() => {});
    });
  };
}

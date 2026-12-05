/** ElevenLabs speech-to-text: short spoken turns from the learner. */
export const STT_MODEL = "scribe_v2";
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

/** Turns one recorded utterance (any audio format the browser records) into text. */
export function createStt(opts: { apiKey: string | undefined; fetch?: typeof fetch }) {
  const doFetch = opts.fetch ?? fetch;

  return async function transcribe(audio: ArrayBuffer, contentType: string): Promise<Response> {
    if (!audio.byteLength) return Response.json({ error: "no audio" }, { status: 400 });
    if (audio.byteLength > MAX_AUDIO_BYTES) return Response.json({ error: "recording too long" }, { status: 413 });
    if (!opts.apiKey) return Response.json({ error: "voice input is not configured" }, { status: 503 });

    const form = new FormData();
    form.append("model_id", STT_MODEL);
    form.append("language_code", "en");
    form.append("tag_audio_events", "false");
    form.append("file", new Blob([audio], { type: contentType || "application/octet-stream" }), "speech");
    const res = await doFetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": opts.apiKey },
      body: form,
    }).catch(() => null);
    if (!res?.ok) {
      const detail = res ? `${res.status} ${await res.text().catch(() => "")}` : "unreachable";
      console.error(`stt failed: ${detail.slice(0, 300)}`);
      return Response.json({ error: "couldn't transcribe" }, { status: 502 });
    }
    const body = (await res.json().catch(() => ({}))) as { text?: unknown };
    return Response.json({ text: typeof body.text === "string" ? body.text.trim() : "" });
  };
}

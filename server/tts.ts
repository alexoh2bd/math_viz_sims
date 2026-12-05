import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { toSpeech } from "../shared/speech.ts";

/** One voice for the tutor: ElevenLabs' "Sarah", warm and reassuring, a touch slower and steadier than default. */
export const VOICE_ID = "EXAVITQu4vr4xnSDxMaL";
export const MODEL_ID = "eleven_v4_turbo";
const VOICE_SETTINGS = { stability: 0.6, similarity_boost: 0.75, speed: 0.95 };
export const MAX_TEXT = 2000;

/**
 * Speaks tutor text (prose with $TeX$) as MP3. Audio streams straight through to
 * the caller and is kept on disk, so a line the tutor has said before costs nothing.
 */
export function createTts(opts: { apiKey: string | undefined; cacheDir: string; fetch?: typeof fetch }) {
  const doFetch = opts.fetch ?? fetch;
  mkdirSync(opts.cacheDir, { recursive: true });

  return async function speak(text: string): Promise<Response> {
    const spoken = toSpeech(text);
    if (!spoken) return new Response("nothing to say", { status: 400 });
    if (spoken.length > MAX_TEXT) return new Response("text too long", { status: 413 });

    const key = createHash("sha256").update(JSON.stringify([MODEL_ID, VOICE_ID, VOICE_SETTINGS, spoken])).digest("hex");
    const file = join(opts.cacheDir, `${key}.mp3`);
    const cached = await readFile(file).catch(() => null);
    if (cached) return audio(cached);

    if (!opts.apiKey) return new Response("voice is not configured", { status: 503 });
    const upstream = await doFetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}/stream?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": opts.apiKey, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({ text: spoken, model_id: MODEL_ID, voice_settings: VOICE_SETTINGS }),
    }).catch(() => null);
    if (!upstream?.ok || !upstream.body) {
      const detail = upstream ? `${upstream.status} ${await upstream.text().catch(() => "")}` : "unreachable";
      console.error(`tts failed: ${detail.slice(0, 300)}`);
      return new Response("voice unavailable", { status: 502 });
    }

    // One copy streams to the listener; the other is saved once complete, even if the listener leaves early.
    const [toClient, toCache] = upstream.body.tee();
    void save(toCache, file);
    return audio(toClient);
  };
}

function audio(body: BodyInit) {
  return new Response(body, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
}

async function save(stream: ReadableStream<Uint8Array>, file: string) {
  try {
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    if (!bytes.length) return;
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, bytes);
    await rename(tmp, file); // never leave a half-written file where a reader could find it
  } catch (err) {
    console.error("tts cache write failed", err);
  }
}

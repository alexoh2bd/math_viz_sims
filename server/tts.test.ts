import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { createTts } from "./tts.ts";

/** A stand-in for ElevenLabs that echoes the text it was asked to say as the "audio". */
const fakeEleven: typeof fetch = async (_url, init) => {
  const { text } = JSON.parse(String(init?.body)) as { text: string };
  return new Response(`MP3:${text}`, { headers: { "content-type": "audio/mpeg" } });
};
const cacheDir = () => mkdtempSync(join(tmpdir(), "tts-"));
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("tts", () => {
  test("speaks the maths as words", async () => {
    const speak = createTts({ apiKey: "k", cacheDir: cacheDir(), fetch: fakeEleven });
    const res = await speak("The curl is $3x^2 + 3y^2$.");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("MP3:The curl is 3 x squared plus 3 y squared.");
  });

  test("a line said once is served from disk afterwards, even without a key", async () => {
    const dir = cacheDir();
    await (await createTts({ apiKey: "k", cacheDir: dir, fetch: fakeEleven })("Hello there.")).text();
    await settle();
    const offline = createTts({ apiKey: undefined, cacheDir: dir, fetch: fakeEleven });
    const res = await offline("Hello there.");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("MP3:Hello there.");
  });

  test("the cache is kept even when the listener stops early", async () => {
    const dir = cacheDir();
    const res = await createTts({ apiKey: "k", cacheDir: dir, fetch: fakeEleven })("Stop me.");
    await res.body?.cancel();
    await settle();
    expect(await (await createTts({ apiKey: undefined, cacheDir: dir })("Stop me.")).text()).toBe("MP3:Stop me.");
  });

  test("refuses empty or overlong text, and reports a missing key or failing provider", async () => {
    const speak = createTts({ apiKey: "k", cacheDir: cacheDir(), fetch: fakeEleven });
    expect((await speak("   ")).status).toBe(400);
    expect((await speak("a ".repeat(1500))).status).toBe(413);
    expect((await createTts({ apiKey: undefined, cacheDir: cacheDir() })("Hi.")).status).toBe(503);
    const failing = createTts({ apiKey: "k", cacheDir: cacheDir(), fetch: async () => new Response("quota", { status: 429 }) });
    expect((await failing("Hi.")).status).toBe(502);
  });
});

import { describe, expect, test } from "vitest";
import { createStt } from "./stt.ts";

/** An ElevenLabs stand-in that "hears" whatever bytes it was sent, read as text. */
const fakeEleven: typeof fetch = async (_url, init) => {
  const form = init?.body as FormData;
  const file = form.get("file") as Blob;
  return Response.json({ text: ` ${await file.text()} `, model: form.get("model_id") });
};
const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("stt", () => {
  test("returns the transcript of a recording", async () => {
    const res = await createStt({ apiKey: "k", fetch: fakeEleven })(bytes("three pi over two"), "audio/webm");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "three pi over two" });
  });

  test("refuses empty or oversized audio and reports a missing key or failing provider", async () => {
    const stt = createStt({ apiKey: "k", fetch: fakeEleven });
    expect((await stt(new ArrayBuffer(0), "audio/webm")).status).toBe(400);
    expect((await stt(new ArrayBuffer(11 * 1024 * 1024), "audio/webm")).status).toBe(413);
    expect((await createStt({ apiKey: undefined })(bytes("hi"), "audio/webm")).status).toBe(503);
    const failing = createStt({ apiKey: "k", fetch: async () => new Response("nope", { status: 401 }) });
    expect((await failing(bytes("hi"), "audio/webm")).status).toBe(502);
  });
});

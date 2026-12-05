export type MicState = "idle" | "listening" | "transcribing";

/** Quieter than this (RMS of the signal, 0..1) counts as silence. */
const SPEECH_LEVEL = 0.02;
/** After the learner has spoken, this much silence ends the turn. */
const END_SILENCE_MS = 1300;
/** Give up if nothing is said for this long. */
const NO_SPEECH_MS = 8000;
const MAX_MS = 30000;

/**
 * Voice input: listen for one utterance, end it on a pause (or when stop() is
 * called), and hand back the transcript.
 */
export class Mic {
  state: MicState = "idle";
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private cancelled = false;

  constructor(
    private readonly on: {
      state: (s: MicState) => void;
      /** 0..1 loudness while listening, for a level indicator. */
      level: (v: number) => void;
      /** 0..1 through the pause that will end the turn (0 while speaking). */
      ending: (p: number) => void;
      text: (t: string) => void;
      error: (message: string) => void;
    },
  ) {}

  async start() {
    if (this.state !== "idle") return;
    this.cancelled = false;
    this.set("listening");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      this.set("idle");
      this.on.error("Microphone blocked");
      return;
    }
    if (this.cancelled) return this.release();

    const chunks: Blob[] = [];
    let heard = false;
    const recorder = new MediaRecorder(this.stream);
    this.recorder = recorder;
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const type = recorder.mimeType || "audio/webm";
      this.release();
      if (this.cancelled || !heard) return this.set("idle");
      void this.transcribe(new Blob(chunks, { type }));
    };
    recorder.start();

    // Watch the loudness to end the turn on a pause, like a person would.
    this.audio = new AudioContext();
    const analyser = this.audio.createAnalyser();
    analyser.fftSize = 1024;
    this.audio.createMediaStreamSource(this.stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let lastLoud = started;
    const watch = () => {
      if (this.recorder !== recorder || recorder.state !== "recording") return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const rms = Math.sqrt(sum / samples.length);
      this.on.level(Math.min(1, rms / 0.15));
      const now = performance.now();
      if (rms > SPEECH_LEVEL) {
        heard = true;
        lastLoud = now;
      }
      this.on.ending(heard ? Math.min(1, (now - lastLoud) / END_SILENCE_MS) : 0);
      if ((heard && now - lastLoud > END_SILENCE_MS) || (!heard && now - started > NO_SPEECH_MS) || now - started > MAX_MS) {
        recorder.stop();
        return;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }

  /** Ends the turn now and transcribes what was said. */
  stop() {
    if (this.recorder?.state === "recording") this.recorder.stop();
  }

  /** Ends the turn and throws the recording away. */
  cancel() {
    this.cancelled = true;
    if (this.recorder?.state === "recording") this.recorder.stop();
    else if (this.state === "listening") this.release();
    if (this.state === "listening") this.set("idle");
  }

  private async transcribe(blob: Blob) {
    this.set("transcribing");
    const res = await fetch("/api/transcribe", { method: "POST", headers: { "content-type": blob.type }, body: blob }).catch(() => null);
    const body = res?.ok ? ((await res.json().catch(() => ({}))) as { text?: string }) : null;
    this.set("idle");
    if (!body) this.on.error("Couldn't hear that");
    else if (body.text) this.on.text(body.text);
    else this.on.error("Didn't catch that");
  }

  private release() {
    this.on.level(0);
    this.on.ending(0);
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    void this.audio?.close();
    this.stream = null;
    this.audio = null;
    this.recorder = null;
  }

  private set(s: MicState) {
    this.state = s;
    this.on.state(s);
  }
}

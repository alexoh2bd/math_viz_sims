const MUTED_KEY = "voice-muted";

/** Something to do partway through a spoken line: `at` is how far through it, 0 to 1. */
export type VoiceCue = { at: number; run: () => void };

/** A line to speak, or (with no audio) just cues to run when the voice gets there. */
type Line = { audio: HTMLAudioElement | null; text: string; cues: VoiceCue[]; metered?: boolean };

/** Speech runs at about this many characters a second, for timing cues before the audio's length is known. */
const CHARS_PER_SECOND = 15;

/**
 * The tutor's voice. Lines are spoken in order as they arrive; anything the
 * learner does stops the current line. Audio starts loading as soon as a line
 * is queued, so it is usually ready by its turn.
 *
 * A line can carry cues, which run as the voice reaches them, so the scene
 * moves in step with the words. A cue is never lost to a line that fails or
 * ends early: it runs then. Muted, cues run at once. Only stop() drops them,
 * because the learner has moved on.
 */
export class Voice {
  muted = localStorage.getItem(MUTED_KEY) === "1";
  private queue: Line[] = [];
  private current: Line | null = null;
  /** The browser refused to play before the learner interacted with the page. */
  private waitingForGesture = false;
  private readonly listeners: (() => void)[] = [];
  /** For measuring how loud the voice is. Made on the learner's first gesture, since browsers start audio only then. */
  private meter: { ctx: AudioContext; analyser: AnalyserNode; samples: Float32Array<ArrayBuffer> } | null = null;

  constructor() {
    const resume = () => {
      this.startMeter();
      if (!this.waitingForGesture) return;
      this.waitingForGesture = false;
      this.next();
    };
    document.addEventListener("pointerdown", resume, true);
    document.addEventListener("keydown", resume, true);
  }

  /**
   * Whether a line is playing now, and how loud (0..1). The loudness is null when
   * it can't be measured, for instance before the learner's first click or key.
   */
  get speech(): { speaking: boolean; level: number | null } {
    const line = this.current;
    const speaking = Boolean(line?.audio && !line.audio.paused);
    if (!speaking || !this.meter || !line?.metered) return { speaking, level: null };
    const { analyser, samples } = this.meter;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const v of samples) sum += v * v;
    // Speech sits around 0.05 to 0.2 RMS; map that onto most of 0..1.
    return { speaking, level: Math.min(1, Math.sqrt(sum / samples.length) * 5) };
  }

  /** Speaking, or with lines still to say. */
  get busy() {
    return Boolean(this.current) || this.queue.length > 0 || this.waitingForGesture;
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  /** Queue a line of tutor text ($TeX$ allowed); `cues` run as it gets to them. */
  say(text: string, cues: VoiceCue[] = []) {
    if (this.muted) {
      runAll(cues);
      return;
    }
    const audio = text.trim() ? new Audio(`/api/speech?text=${encodeURIComponent(text)}`) : null;
    if (audio) audio.preload = "auto";
    this.queue.push({ audio, text, cues: [...cues].sort((a, b) => a.at - b.at) });
    if (!this.current && !this.waitingForGesture) this.next();
  }

  stop() {
    for (const line of [this.current, ...this.queue]) if (line) this.release(line);
    this.current = null;
    this.queue = [];
    this.waitingForGesture = false;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    if (muted) {
      // Going quiet isn't moving on: what the lines were about to show still shows.
      for (const line of [this.current, ...this.queue]) if (line) runAll(line.cues.splice(0));
      this.stop();
    }
    for (const fn of this.listeners) fn();
  }

  private next() {
    const line = this.queue.shift();
    this.current = line ?? null;
    if (!line) return;
    if (!line.audio) {
      runAll(line.cues.splice(0));
      this.current = null;
      this.next();
      return;
    }
    const audio = line.audio;
    this.meterLine(line);
    const done = () => {
      if (this.current !== line) return;
      runAll(line.cues.splice(0));
      this.release(line);
      this.current = null;
      this.next();
    };
    audio.addEventListener("ended", done);
    audio.addEventListener("error", done);
    audio.addEventListener("playing", () => this.follow(line), { once: true });
    audio.play().catch((err: unknown) => {
      if (this.current !== line) return;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.queue.unshift(line);
        this.current = null;
        this.waitingForGesture = true;
      } else {
        done();
      }
    });
  }

  /** Runs the line's cues as playback passes them. */
  private follow(line: Line) {
    const audio = line.audio!;
    const estimate = Math.max(0.6, line.text.length / CHARS_PER_SECOND);
    const tick = () => {
      if (this.current !== line || !line.cues.length) return;
      // Streamed audio has no length until it has all arrived; until then, estimate from the text.
      const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : estimate;
      const through = audio.currentTime / length;
      while (line.cues.length && line.cues[0]!.at <= through) line.cues.shift()!.run();
      requestAnimationFrame(tick);
    };
    tick();
  }

  private startMeter() {
    if (this.meter) {
      if (this.meter.ctx.state === "suspended") void this.meter.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.connect(ctx.destination);
    this.meter = { ctx, analyser, samples: new Float32Array(analyser.fftSize) };
  }

  /**
   * Plays the line through the meter. Only while the meter is running: audio
   * routed into a suspended context would be silent, so otherwise it plays as is.
   */
  private meterLine(line: Line) {
    if (!line.audio || line.metered || this.meter?.ctx.state !== "running") return;
    this.meter.ctx.createMediaElementSource(line.audio).connect(this.meter.analyser);
    line.metered = true;
  }

  private release(line: Line) {
    line.cues = [];
    if (!line.audio) return;
    line.audio.pause();
    line.audio.removeAttribute("src");
    line.audio.load(); // drops the download; the server still finishes caching it
  }
}

function runAll(cues: VoiceCue[]) {
  for (const c of cues) c.run();
}

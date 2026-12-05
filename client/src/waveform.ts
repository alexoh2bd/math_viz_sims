export type WaveMode = "idle" | "listening" | "transcribing";

const BAR = 3;
const GAP = 3;
/** How often a new bar scrolls in while listening. */
const STEP_MS = 55;

/**
 * A live waveform for voice input: bars scroll in from the right with the
 * learner's loudness, fade as a pause nears its end, and settle into a calm
 * travelling wave while the words are being transcribed.
 */
export class Waveform {
  private mode: WaveMode = "idle";
  private level = 0;
  /** 0..1: how far into the pause that will end the turn. */
  private ending = 0;
  private bars: number[] = [];
  private shown: number[] = [];
  private lastStep = 0;
  private frame = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  setMode(mode: WaveMode) {
    if (mode === this.mode) return;
    if (mode === "listening") {
      this.fit();
      this.bars = this.bars.map(() => 0);
      this.shown = this.shown.map(() => 0);
      this.ending = 0;
    }
    this.mode = mode;
    cancelAnimationFrame(this.frame);
    if (mode !== "idle") this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  push(level: number) {
    this.level = level;
  }

  setEnding(p: number) {
    this.ending = p;
  }

  private fit() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.max(1, Math.floor((w + GAP) / (BAR + GAP)));
    this.bars = Array.from({ length: n }, () => 0);
    this.shown = Array.from({ length: n }, () => 0);
  }

  private draw(t: number) {
    const { ctx, canvas } = this;
    const w = canvas.clientWidth, h = canvas.clientHeight, n = this.bars.length;
    const still = this.reduceMotion.matches;

    if (this.mode === "listening" && t - this.lastStep > STEP_MS) {
      this.lastStep = t;
      this.bars.shift();
      // A little shaping so quiet speech still reads, and loud speech doesn't clip.
      this.bars.push(Math.sqrt(this.level));
    }
    for (let i = 0; i < n; i++) {
      const target =
        this.mode === "transcribing" ? (still ? 0.15 : 0.12 + 0.1 * (1 + Math.sin(t / 180 - i * 0.45)) / 2) : this.bars[i]!;
      // Ease toward the target: rises quickly, falls gently, like a meter with a little weight.
      const k = target > this.shown[i]! ? 0.45 : 0.18;
      this.shown[i] = still ? target : this.shown[i]! + (target - this.shown[i]!) * k;
    }

    ctx.clearRect(0, 0, w, h);
    const fade = this.mode === "listening" ? 1 - 0.65 * this.ending : 0.55;
    const ink = getComputedStyle(canvas).color;
    ctx.fillStyle = ink;
    const offset = w - n * (BAR + GAP) + GAP;
    for (let i = 0; i < n; i++) {
      const bh = Math.max(BAR, this.shown[i]! * (h - 2));
      // Older bars on the left fade out, so the eye follows the newest sound.
      ctx.globalAlpha = fade * (0.25 + 0.75 * (i / Math.max(1, n - 1)));
      const x = offset + i * (BAR + GAP);
      ctx.beginPath();
      ctx.roundRect(x, (h - bh) / 2, BAR, bh, BAR / 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    this.frame = requestAnimationFrame((tt) => this.draw(tt));
  }
}

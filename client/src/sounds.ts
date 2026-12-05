/**
 * Small sounds for moments in the lesson, made in code so there is nothing to
 * load: a soft wooden two-note rise when an answer is right, a muted low knock
 * when it isn't, and a tick when a guess or a task is done. They sit well below
 * the voice, vary a little so they don't wear thin, and stay silent while the
 * sound is muted.
 */
export class Sounds {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private rights = 0;

  constructor(private readonly muted: () => boolean) {}

  /** A right answer: two notes a fifth apart, from one of a few roots in turn. */
  right() {
    const root = RIGHT_ROOTS[this.rights++ % RIGHT_ROOTS.length]!;
    this.mallet(root, 0, 0.9);
    this.mallet(root * 1.5, 0.09, 1);
  }

  /** A wrong answer: one low, soft knock that falls a little. Never a buzzer. */
  wrong() {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(185, t + 0.18);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 700;
    osc.connect(filter).connect(this.envelope(ctx, t, 0.7, 0.22));
    osc.start(t);
    osc.stop(t + 0.3);
  }

  /** Something done: a guess picked, a task finished. */
  tick() {
    this.mallet(1568, 0, 0.35, 0.07);
  }

  /** A struck wooden bar: a fundamental and a quicker, quieter overtone near four times it. */
  private mallet(freq: number, delay: number, level: number, decay = 0.5) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    for (const [ratio, amp, d] of [[1, 1, decay], [3.93, 0.22, decay * 0.25]] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq * ratio;
      osc.connect(this.envelope(ctx, t, level * amp, d));
      osc.start(t);
      osc.stop(t + d + 0.05);
    }
  }

  /** A gain that strikes at `t` and dies away over `decay` seconds, into the output. */
  private envelope(ctx: AudioContext, t: number, peak: number, decay: number) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(this.out!);
    return g;
  }

  /** The audio context, made on first use (by then the learner has clicked), or null while muted. */
  private ready() {
    if (this.muted()) return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = VOLUME;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }
}

/** Kept low: the voice is the main sound. */
const VOLUME = 0.14;
/** G5, A5, F5: the right-answer sound starts from each in turn. */
const RIGHT_ROOTS = [784, 880, 698];

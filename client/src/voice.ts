const MUTED_KEY = "voice-muted";

type Line = { audio: HTMLAudioElement; speaker: HTMLElement };

/**
 * The tutor's voice. Lines are spoken in order as they arrive; anything the
 * learner does stops the current line. Audio starts loading as soon as a line
 * is queued, so it is usually ready by its turn.
 */
export class Voice {
  muted = localStorage.getItem(MUTED_KEY) === "1";
  private queue: Line[] = [];
  private current: Line | null = null;
  /** The browser refused to play before the learner interacted with the page. */
  private waitingForGesture = false;
  private readonly listeners: (() => void)[] = [];

  constructor() {
    const resume = () => {
      if (!this.waitingForGesture) return;
      this.waitingForGesture = false;
      this.next();
    };
    document.addEventListener("pointerdown", resume, true);
    document.addEventListener("keydown", resume, true);
  }

  /** Speaking, or with lines still to say. */
  get busy() {
    return Boolean(this.current) || this.queue.length > 0 || this.waitingForGesture;
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  /** Queue a line of tutor text ($TeX$ allowed). `speaker` shows that it is talking. */
  say(text: string, speaker: HTMLElement) {
    if (this.muted) return;
    const audio = new Audio(`/api/speech?text=${encodeURIComponent(text)}`);
    audio.preload = "auto";
    this.queue.push({ audio, speaker });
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
    if (muted) this.stop();
    for (const fn of this.listeners) fn();
  }

  private next() {
    const line = this.queue.shift();
    this.current = line ?? null;
    if (!line) return;
    const done = () => {
      if (this.current !== line) return;
      this.release(line);
      this.current = null;
      this.next();
    };
    line.audio.addEventListener("ended", done);
    line.audio.addEventListener("error", done);
    line.speaker.dataset.speaking = "";
    line.audio.play().catch((err: unknown) => {
      if (this.current !== line) return;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        delete line.speaker.dataset.speaking;
        this.queue.unshift(line);
        this.current = null;
        this.waitingForGesture = true;
      } else {
        done();
      }
    });
  }

  private release(line: Line) {
    delete line.speaker.dataset.speaking;
    line.audio.pause();
    line.audio.removeAttribute("src");
    line.audio.load(); // drops the download; the server still finishes caching it
  }
}

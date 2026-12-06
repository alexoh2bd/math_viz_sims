import { createElement, type IconNode, PanelLeftOpen, PanelRightOpen } from "lucide";

/** The columns beside the scene: the chat on the left, the board on the right. */
export type Side = "chat" | "board";

type Pane = { width: number; hidden: boolean };

const LIMITS: Record<Side, { min: number; max: number; initial: number }> = {
  chat: { min: 300, max: 560, initial: 380 },
  board: { min: 240, max: 460, initial: 300 },
};
/** The scene keeps at least this much room; the columns give way first. */
const SCENE_MIN = 380;
/** Dragging a column this far past its narrowest hides it. */
const SNAP = 80;
/** One arrow-key press moves a divider this far. */
const KEY_STEP = 24;
const STORE_KEY = "panes";
const LABEL: Record<Side, string> = { chat: "chat", board: "board" };
/** Below this width the scene sits above the chat (see styles.css), and the board opens over the chat instead of beside it. */
const NARROW = "(max-width: 860px)";

const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });

/**
 * Makes the chat and the board resizable by dragging the divider between each
 * and the scene, or hidden entirely: dragged closed, double-clicked, or with the
 * board's own button. A hidden column comes back from a tab at the scene's edge.
 * Widths are remembered between visits. Dividers work from the keyboard too:
 * arrows resize, Enter hides or shows.
 *
 * On a narrow screen there are no columns: the board opens over the chat, and
 * the widths saved for a wide one are left alone.
 */
export class Panes {
  private readonly narrow = matchMedia(NARROW);
  private readonly panes: Record<Side, Pane>;
  private readonly dividers = {} as Record<Side, HTMLElement>;
  private readonly tabs = {} as Record<Side, HTMLButtonElement>;

  constructor(
    private readonly app: HTMLElement,
    private readonly panels: Record<Side, HTMLElement>,
    stage: HTMLElement,
    private readonly on: { changed?: (side: Side, hidden: boolean) => void } = {},
  ) {
    this.panes = this.load();
    for (const side of ["chat", "board"] as const) {
      const panel = panels[side];
      panel.id ||= `pane-${side}`;
      const divider = document.createElement("div");
      divider.className = "divider-handle";
      divider.dataset.side = side;
      divider.tabIndex = 0;
      divider.setAttribute("role", "separator");
      divider.setAttribute("aria-orientation", "vertical");
      divider.setAttribute("aria-controls", panel.id);
      divider.setAttribute("aria-label", `Resize the ${LABEL[side]}`);
      divider.setAttribute("aria-valuemin", "0");
      divider.setAttribute("aria-valuemax", String(LIMITS[side].max));
      this.drag(side, divider);
      divider.addEventListener("dblclick", () => this.toggle(side));
      divider.addEventListener("keydown", (e) => this.key(side, e));
      app.append(divider);
      this.dividers[side] = divider;

      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "reopen float";
      tab.dataset.side = side;
      tab.append(icon(side === "chat" ? PanelLeftOpen : PanelRightOpen));
      tab.setAttribute("aria-label", `Show the ${LABEL[side]}`);
      tab.dataset.tip = `Show the ${LABEL[side]}`;
      tab.addEventListener("click", () => this.show(side));
      stage.append(tab);
      this.tabs[side] = tab;
    }
    // The saved layout appears at once, rather than sliding in from the default.
    app.dataset.settling = "";
    this.apply();
    requestAnimationFrame(() => requestAnimationFrame(() => delete app.dataset.settling));
    window.addEventListener("resize", () => this.apply());
    this.narrow.addEventListener("change", () => this.apply());
  }

  hide(side: Side) {
    if (this.narrow.matches) {
      if (side === "board") this.openOver(false);
      return;
    }
    this.set(side, { hidden: true });
  }

  show(side: Side) {
    if (this.narrow.matches) {
      if (side === "board") this.openOver(true);
      return;
    }
    this.set(side, { hidden: false });
    // No room for both beside the scene: the other one steps aside.
    if (this.layout(side)[side].hidden) this.set(other(side), { hidden: true });
    // Coming back from the tab, focus goes to the divider it reopened.
    this.dividers[side].focus({ preventScroll: true });
  }

  toggle(side: Side) {
    if (this.layout()[side].hidden) this.show(side);
    else this.hide(side);
  }

  /** On a narrow screen: the board over the chat, or not. */
  private openOver(open: boolean) {
    if (open) this.app.dataset.boardOpen = "";
    else delete this.app.dataset.boardOpen;
    this.panels.chat.inert = open;
    this.panels.board.inert = !open;
  }

  private set(side: Side, change: Partial<Pane>) {
    const was = this.layout()[side].hidden;
    this.panes[side] = { ...this.panes[side], ...change };
    this.apply(side);
    this.save();
    const now = this.layout(side)[side].hidden;
    if (now !== was) this.on.changed?.(side, now);
  }

  /** The widest a column may be now, leaving the scene its room. */
  private maxWidth(side: Side) {
    const o = this.layout(side)[other(side)];
    return Math.max(LIMITS[side].min, Math.min(LIMITS[side].max, window.innerWidth - (o.hidden ? 0 : o.width) - SCENE_MIN));
  }

  /**
   * The columns as the window allows, from the widths and choices the learner
   * made (which are kept as they are): on a small window the columns shrink to
   * their narrowest, then the board and then the chat step aside, so the scene
   * keeps its room. `keep`, the column just changed, gives way last.
   */
  private layout(keep?: Side): Record<Side, Pane> {
    const out = {
      chat: { ...this.panes.chat, width: clamp(this.panes.chat.width, LIMITS.chat) },
      board: { ...this.panes.board, width: clamp(this.panes.board.width, LIMITS.board) },
    };
    const order: Side[] = keep === "board" ? ["chat", "board"] : ["board", "chat"];
    const room = () => window.innerWidth - order.reduce((n, s) => n + (out[s].hidden ? 0 : out[s].width), 0);
    for (const side of order) {
      if (room() < SCENE_MIN && !out[side].hidden) out[side].width = Math.max(LIMITS[side].min, out[side].width - (SCENE_MIN - room()));
    }
    for (const side of order) {
      if (room() < SCENE_MIN) out[side].hidden = true;
    }
    return out;
  }

  private apply(keep?: Side) {
    if (this.narrow.matches) {
      for (const side of ["chat", "board"] as const) this.tabs[side].hidden = true;
      this.openOver(this.app.dataset.boardOpen !== undefined);
      return;
    }
    delete this.app.dataset.boardOpen;
    const shown = this.layout(keep);
    for (const side of ["chat", "board"] as const) {
      const { width, hidden } = shown[side];
      this.app.style.setProperty(`--${side}-w`, hidden ? "0px" : `${width}px`);
      if (hidden) this.app.dataset[`${side}Hidden`] = "";
      else delete this.app.dataset[`${side}Hidden`];
      this.panels[side].inert = hidden;
      this.tabs[side].hidden = !hidden;
      const divider = this.dividers[side];
      divider.setAttribute("aria-valuenow", String(hidden ? 0 : width));
      divider.setAttribute("aria-valuetext", hidden ? "Hidden" : `${width} pixels wide`);
    }
  }

  private drag(side: Side, divider: HTMLElement) {
    divider.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      divider.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const shown = this.layout(side)[side];
      const start = shown.hidden ? 0 : shown.width;
      // The chat grows to the right, the board to the left.
      const sign = side === "chat" ? 1 : -1;
      this.app.dataset.resizing = "";
      // One layout per frame, however fast the pointer reports.
      let x = startX;
      let frame = 0;
      const update = () => {
        frame = 0;
        const want = start + sign * (x - startX);
        const { min } = LIMITS[side];
        this.panes[side] = want < min - SNAP ? { ...this.panes[side], hidden: true } : { width: Math.min(Math.max(want, min), this.maxWidth(side)), hidden: false };
        this.apply(side);
      };
      const move = (m: PointerEvent) => {
        x = m.clientX;
        frame ||= requestAnimationFrame(update);
      };
      const up = () => {
        if (frame) {
          cancelAnimationFrame(frame);
          update();
        }
        divider.removeEventListener("pointermove", move);
        divider.removeEventListener("pointerup", up);
        divider.removeEventListener("pointercancel", up);
        delete this.app.dataset.resizing;
        this.save();
        if (this.panes[side].hidden !== (start === 0)) this.on.changed?.(side, this.panes[side].hidden);
      };
      divider.addEventListener("pointermove", move);
      divider.addEventListener("pointerup", up);
      divider.addEventListener("pointercancel", up);
    });
  }

  private key(side: Side, e: KeyboardEvent) {
    const grow = side === "chat" ? "ArrowRight" : "ArrowLeft";
    const shrink = side === "chat" ? "ArrowLeft" : "ArrowRight";
    const p = this.layout(side)[side];
    if (e.key === "Enter" || e.key === " ") this.toggle(side);
    else if (e.key === grow) this.set(side, { hidden: false, width: p.hidden ? LIMITS[side].min : Math.min(p.width + KEY_STEP, this.maxWidth(side)) });
    else if (e.key === shrink && !p.hidden) this.set(side, p.width <= LIMITS[side].min ? { hidden: true } : { width: p.width - KEY_STEP });
    else if (e.key === "Home") this.set(side, { hidden: false, width: LIMITS[side].min });
    else if (e.key === "End") this.set(side, { hidden: false, width: this.maxWidth(side) });
    else return;
    e.preventDefault();
  }

  private load(): Record<Side, Pane> {
    const fallback = (side: Side): Pane => ({ width: LIMITS[side].initial, hidden: false });
    try {
      const stored = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as Partial<Record<Side, Partial<Pane>>>;
      const read = (side: Side): Pane => {
        const s = stored[side];
        return typeof s?.width === "number" && typeof s.hidden === "boolean" ? { width: s.width, hidden: s.hidden } : fallback(side);
      };
      return { chat: read("chat"), board: read("board") };
    } catch {
      return { chat: fallback("chat"), board: fallback("board") };
    }
  }

  private save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.panes));
    } catch {
      // Private browsing: widths just aren't remembered.
    }
  }
}

const other = (side: Side): Side => (side === "chat" ? "board" : "chat");
const clamp = (width: number, { min, max }: { min: number; max: number }) => Math.min(Math.max(width, min), max);

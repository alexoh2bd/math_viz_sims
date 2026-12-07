import type { IconNode } from "lucide";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { SceneAction, SceneChange, View } from "../../../shared/lesson.ts";
import { setTex } from "../tex.ts";

/** Maths coordinates (x, y, height z) to three.js (x right, y up, -z away). */
export const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, z, -y);

/** Warm neutrals with one coral accent, matching the page. */
export const C = {
  grid: 0xe6e2dc,
  axis: 0xb4ada4,
  ink: 0x1c1c1c,
  pos: 0xfa7046,
  neu: 0xfdeee6,
  glow: 0xf2b705,
  muted: 0x8a847b,
};

/** The page's toolbar controls, so every scene's tools look and behave alike. */
export type ToolUI = {
  button(label: string, icon: IconNode, onClick: () => void, opts?: { iconOnly?: boolean; cls?: string; pressed?: boolean }): HTMLButtonElement;
  slider(label: string, icon: IconNode, range: { min: number; max: number; step: number; value: number }, set: (v: number) => void, fmt: (v: number) => string): HTMLElement;
};

/** What the lesson page needs from a scene, whatever its kind. */
export interface LessonScene {
  readonly state: unknown;
  onChange(fn: (c: SceneChange) => void): void;
  setLayers(layers: readonly string[]): void;
  /** The tools live in this step, for tools used by clicking the scene. */
  setTools(tools: ReadonlySet<string>): void;
  setView(view: View): void;
  apply(action: SceneAction): void;
  clearMarks(): void;
  /** The scene in a few lines of text, for the tutor's prompt. */
  describe(): string;
  /** The numbers to show for the readouts that are on, as label and value; labels may hold TeX. */
  readouts(on: ReadonlySet<string>, tools: ReadonlySet<string>): [string, string][];
  /** Toolbar controls for the tools that are live. */
  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[];
  /** Whether a change alters the toolbar (a label, say), so it should be drawn again. */
  redrawsTools(c: SceneChange): boolean;
  /** Counts frames drawn: it changes only when something on screen did, so readouts needn't be recomputed otherwise. */
  readonly revision: number;
}

type Tween = { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; t: number };

/**
 * The parts every scene shares: renderer and labels, an orbiting camera with
 * preset views, named layer groups that steps switch on and off, pinned notes,
 * and highlights that pulse for a moment.
 */
export abstract class BaseScene<L extends string, T extends string> {
  protected readonly host: HTMLElement;
  protected readonly renderer: THREE.WebGLRenderer;
  protected readonly labels: CSS2DRenderer;
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  protected readonly controls: OrbitControls;
  protected readonly canvas: HTMLCanvasElement;
  protected readonly groups = {} as Record<L | "ground" | "marks", THREE.Group>;
  protected readonly visible = new Set<L>();
  private readonly listeners: ((c: SceneChange) => void)[] = [];
  private camTween: Tween | null = null;
  protected pulses: { target: T; t: number }[] = [];
  /** Something changed since the last frame drawn. Frames are drawn only then, or while something moves. */
  private dirty = true;
  revision = 0;

  constructor(host: HTMLElement, layers: readonly L[]) {
    this.host = host;
    this.canvas = document.createElement("canvas");
    host.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "labels";
    host.append(this.labels.domElement);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.addEventListener("change", () => this.invalidate());

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xf3ebe4, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(4, 9, 5);
    this.scene.add(sun);

    for (const name of ["ground", "marks", ...layers] as (L | "ground" | "marks")[]) {
      this.groups[name] = new THREE.Group();
      this.scene.add(this.groups[name]);
    }
  }

  /** Call at the end of a subclass constructor, once everything is built. */
  protected start() {
    this.controls.target.copy(this.viewTarget());
    this.camera.position.copy(this.viewPosition("default"));
    new ResizeObserver(() => this.resize()).observe(this.host);
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      this.frame(Math.min(0.05, (now - last) / 1000));
      last = now;
    });
  }

  // ---------- what subclasses provide ----------

  protected abstract viewTarget(): THREE.Vector3;
  protected abstract viewPosition(view: View): THREE.Vector3;
  /** A kind's own actions. */
  protected abstract applyOwn(action: SceneAction): void;
  /**
   * Per frame: animation, and how strongly each pulsing target glows (0 to 1).
   * Returns true while something is moving, so the frame must be drawn.
   */
  protected abstract tick(dt: number, glow: Map<T, number>): boolean;
  /** After layers change. */
  protected onLayers(): void {}

  // ---------- the common API ----------

  onChange(fn: (c: SceneChange) => void) {
    this.listeners.push(fn);
  }

  /** Draw the next frame: call after changing anything on screen outside of tick. */
  protected invalidate() {
    this.dirty = true;
  }

  protected emit(c: SceneChange) {
    this.invalidate();
    for (const fn of this.listeners) fn(c);
  }

  setLayers(layers: readonly string[]) {
    this.visible.clear();
    for (const l of layers) this.visible.add(l as L);
    this.applyVisibility();
  }

  setView(view: View) {
    this.apply({ type: "camera", view });
  }

  apply(action: SceneAction) {
    this.invalidate();
    switch (action.type) {
      case "showLayer":
        if (action.on) this.visible.add(action.layer as L);
        else this.visible.delete(action.layer as L);
        this.applyVisibility();
        break;
      case "highlight":
        this.pulses.push({ target: action.target as T, t: 0 });
        break;
      case "annotate":
        this.note(V(...action.at), action.text);
        break;
      case "camera":
        this.moveCamera(this.viewPosition(action.view), this.viewTarget());
        break;
      case "readout":
        break; // readouts are page UI, handled by the step runner
      default:
        this.applyOwn(action);
    }
  }

  clearMarks() {
    this.invalidate();
    for (const c of [...this.groups.marks.children]) {
      c.removeFromParent();
      if (c instanceof CSS2DObject) c.element.remove();
    }
  }

  // ---------- helpers ----------

  protected applyVisibility() {
    this.invalidate();
    for (const [name, g] of Object.entries(this.groups) as [string, THREE.Group][]) {
      if (name !== "ground" && name !== "marks") g.visible = this.visible.has(name as L);
    }
    this.onLayers();
  }

  /** Pins a note (TeX allowed) at a point. */
  protected note(at: THREE.Vector3, text: string, group: THREE.Group = this.groups.marks, cls = "note") {
    const el = document.createElement("div");
    el.className = cls;
    setTex(el, text);
    const o = new CSS2DObject(el);
    o.position.copy(at);
    o.center.set(0, 1);
    group.add(o);
    return o;
  }

  /** A small label for an axis or a tick, centred on its point. */
  protected label(at: THREE.Vector3, text: string, group: THREE.Group, cls = "axis-label") {
    const el = document.createElement("div");
    el.className = cls;
    setTex(el, text);
    const o = new CSS2DObject(el);
    o.position.copy(at);
    group.add(o);
    return o;
  }

  static clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      c.removeFromParent();
      c.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Line) o.geometry.dispose();
        if (o instanceof CSS2DObject) o.element.remove();
      });
    }
  }

  /** A grid of points over [0, 1]² as an indexed mesh: `at(a, b)` gives the point in maths coordinates. */
  static grid(at: (a: number, b: number) => THREE.Vector3, na: number, nb: number, color?: (a: number, b: number) => THREE.Color) {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const p = at(i / na, j / nb);
      pos.push(p.x, p.y, p.z);
      if (color) {
        const c = color(i / na, j / nb);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      const a = j * (na + 1) + i, b = a + na + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    if (color) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** A tube through points, in three.js coordinates. */
  static tube(points: THREE.Vector3[], radius: number, mat: THREE.Material, closed = false) {
    if (points.length < 2) return new THREE.Group();
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), Math.max(8, points.length * 2), radius, 8, closed), mat);
  }

  /** An arrow from `from` along `dir` (three.js coordinates), drawn as a shaft and a cone. */
  static arrow(from: THREE.Vector3, dir: THREE.Vector3, mat: THREE.Material, width = 0.03) {
    const g = new THREE.Group();
    const len = dir.length();
    if (len < 1e-6) return g;
    const head = Math.min(0.22, len * 0.4);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len - head, 10), mat);
    shaft.position.y = (len - head) / 2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(width * 3, head, 14), mat);
    cone.position.y = len - head / 2;
    g.add(shaft, cone);
    g.position.copy(from);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return g;
  }

  protected orbit(target: THREE.Vector3, az: number, el: number, dist: number) {
    return new THREE.Vector3(target.x + dist * Math.cos(el) * Math.sin(az), target.y + dist * Math.sin(el), target.z + dist * Math.cos(el) * Math.cos(az));
  }

  protected moveCamera(to: THREE.Vector3, toTarget: THREE.Vector3) {
    this.camTween = { from: this.camera.position.clone(), to, fromTarget: this.controls.target.clone(), toTarget, t: 0 };
  }

  /** Clicks on the canvas that aren't the end of a drag, as a ray. */
  protected onClick(fn: (ray: THREE.Ray) => void) {
    const caster = new THREE.Raycaster();
    let down: [number, number] | null = null;
    this.canvas.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    this.canvas.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = this.canvas.getBoundingClientRect();
      caster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      fn(caster.ray);
    });
  }

  /** Whether the page shows a pointer for picking in the scene. */
  protected setPicking(on: boolean) {
    if (on) this.host.dataset.probe = "";
    else delete this.host.dataset.probe;
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.renderer.setSize(w, h, false);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private frame(dt: number) {
    let moving = this.dirty || this.pulses.length > 0; // the frame after a pulse ends restores its colour
    this.dirty = false;
    if (this.camTween) {
      moving = true;
      const tw = this.camTween;
      tw.t = Math.min(1, tw.t + dt / 0.8);
      const k = 1 - (1 - tw.t) ** 3;
      this.camera.position.lerpVectors(tw.from, tw.to, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (tw.t >= 1) this.camTween = null;
    }
    this.pulses = this.pulses.filter((p) => (p.t += dt) < 2.4);
    const glow = new Map<T, number>();
    for (const p of this.pulses) glow.set(p.target, Math.max(glow.get(p.target) ?? 0, Math.sin((Math.PI * p.t) / 1.2) ** 2));
    if (this.tick(dt, glow)) moving = true;
    if (this.controls.update()) moving = true; // still gliding after a drag (damping)
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.revision++;
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }
}

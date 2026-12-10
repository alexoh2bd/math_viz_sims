import type { IconNode } from "lucide";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { SceneAction, SceneChange, View } from "../../../shared/lesson.ts";
import { setTex } from "../tex.ts";

/** Maths coordinates (x, y, height z) to three.js (x right, y up, -z away). */
export const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, z, -y);

/** Warm neutrals with one coral accent, matching the page. */
export const C = {
  // The page's neutrals.
  ink: 0x21201c,
  muted: 0x63635e,
  faint: 0xa3a29d,
  grid: 0xcfcac2,
  axis: 0x9c978f,
  // Coral is the one accent: what the learner moves.
  pos: 0xfa7046,
  posInk: 0xc94a22,
  neu: 0xfdeee6,
  /** The walker, and other things that move along a path. */
  glow: 0xf0a92c,
  /** The tutor's pen: everything the tutor draws or lights up, so its marks never read as the lesson's own. */
  pen: 0x2f66e0,
  paper: 0xfffdf9,
  // Directions, by role, always the same colours: a first direction (x, east, r_u),
  // a second (y, north, r_v), and a normal or a gradient. Muted, like the page.
  x: 0xd4623a,
  y: 0x3f8f63,
  z: 0x3d6fb0,
  /** A vector field's arrows: the backdrop, not the subject. */
  field: 0x8d96a3,
  water: 0x9cc4e4,
};

/** Tints for surfaces and solids: soft, so lines and arrows on them read. */
export const TINT = {
  sand: 0xeadfca,
  sage: 0xcfdcc6,
  sky: 0xc9dced,
  blush: 0xf2d6c6,
  lilac: 0xdcd5ea,
  stone: 0xe4e1dc,
};

/** Line weights in CSS pixels: every scene draws with the same few pens. */
export const PEN = { hair: 1, fine: 1.4, line: 2, bold: 3.2 };

/** A lit, slightly soft material: every surface and solid uses it, so they share one light. */
export const matte = (p: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, ...p });

/** The page's toolbar controls, so every scene's tools look and behave alike. */
export type ToolUI = {
  button(label: string, icon: IconNode, onClick: () => void, opts?: { iconOnly?: boolean; cls?: string; pressed?: boolean }): HTMLButtonElement;
  slider(label: string, icon: IconNode, range: { min: number; max: number; step: number; value: number }, set: (v: number) => void, fmt: (v: number) => string): HTMLElement;
};

/** What the lesson page needs from a scene, whatever its kind. */
export interface LessonScene {
  readonly state: unknown;
  /** Hears every change to the scene. `driven`: the lesson or the tutor made it (through apply()), not the learner. */
  onChange(fn: (c: SceneChange, driven: boolean) => void): void;
  setLayers(layers: readonly string[]): void;
  /** The tools live in this step, for tools used by clicking the scene. */
  setTools(tools: ReadonlySet<string>): void;
  setView(view: View): void;
  apply(action: SceneAction): void;
  clearMarks(): void;
  /** Fades the tutor's marks away: the learner has moved on, or the tutor is about to say something new. */
  fadeInk(): void;
  /** On the page (client pixels): where the tutor's newest mark is while it draws, or null. */
  focus(): { x: number; y: number } | null;
  /** The step's name tags, for a scene with tags. */
  setLabels?(labels: Readonly<Record<string, string | undefined>>): void;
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
  /** The World ↔ Math dial for the toolbar, for a kind that has one, or null. */
  worldControl(): HTMLElement | null;
  /** Where the dial is (1 the real place, 0 the maths), or where it is gliding to. */
  readonly world: number;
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
  private readonly listeners: ((c: SceneChange, driven: boolean) => void)[] = [];
  private camTween: Tween | null = null;
  protected pulses: { target: T; t: number }[] = [];
  /** Something changed since the last frame drawn. Frames are drawn only then, or while something moves. */
  private dirty = true;
  revision = 0;
  /** Line materials, which need the canvas size to draw lines in pixels. */
  /** Shared by every fat line's material, so a resize updates them all and rebuilt lines leave nothing behind. */
  private readonly lineResolution = new THREE.Vector2(1, 1);
  /** How far down the toolbar reaches into the canvas: the view is centred on what's left. */
  protected bottomInset = 84;
  /** The World ↔ Math dial: 1 the real place, 0 the bare maths. */
  protected worldT = 0;
  private worldGlide: { from: number; to: number; t: number } | null = null;
  private worldInput: HTMLInputElement | null = null;
  /** Seconds since the scene started, for water and other things that move on their own. */
  protected time = 0;
  /** The key light; in a scene with a real place, it casts soft shadows that deepen towards the World end. */
  protected sun!: THREE.DirectionalLight;
  private shadows = false;

  /**
   * Soft sun shadows over a square of half-width `extent`. Only things marked
   * castShadow / receiveShadow take part; the shadows' strength follows the dial,
   * so the maths stays clean and the real place gets the weight of daylight.
   */
  protected enableShadows(extent: number) {
    this.shadows = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.radius = 4;
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = 0.02;
    const cam = s.shadow.camera;
    cam.left = cam.bottom = -extent;
    cam.right = cam.top = extent;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    s.shadow.intensity = 0;
  }

  constructor(host: HTMLElement, layers: readonly L[]) {
    this.host = host;
    this.canvas = document.createElement("canvas");
    host.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    // Colours as set, without the default curve's washed-out highlights.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "labels";
    host.append(this.labels.domElement);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.addEventListener("change", () => this.invalidate());

    // Soft light from all round (a studio room), a key light from the upper left, and a little sky.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e1d6, 0.35));
    const sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(-6, 8, 3);
    this.sun = sun;
    // A weak fill from the front right, so undersides are shaded, not dark.
    const fill = new THREE.DirectionalLight(0xfff6ee, 0.7);
    fill.position.set(5, 1, 6);
    this.scene.add(sun, fill);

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
  /** Whether this kind has a World ↔ Math dial. */
  protected supportsWorld() {
    return false;
  }
  /** After the dial moves: blend the real place and the maths by t (1 the place, 0 the maths). */
  protected onWorld(_t: number): void {}

  // ---------- the common API ----------

  onChange(fn: (c: SceneChange, driven: boolean) => void) {
    this.listeners.push(fn);
  }

  /** Draw the next frame: call after changing anything on screen outside of tick. */
  protected invalidate() {
    this.dirty = true;
  }

  /** Inside apply(): the lesson or the tutor is changing the scene, not the learner. */
  protected driving = 0;

  /** Tells the listeners; `driven` when the lesson or the tutor made the change rather than the learner. */
  protected emit(c: SceneChange, driven = this.driving > 0) {
    this.invalidate();
    for (const fn of this.listeners) fn(c, driven);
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
    this.driving += 1;
    try {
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
          this.note(V(...action.at), action.text, this.groups.marks, "note ink");
          break;
        case "camera":
          this.moveCamera(this.viewPosition(action.view), this.viewTarget());
          break;
        case "readout":
          break; // readouts are page UI, handled by the step runner
        case "world":
          if (this.supportsWorld()) this.worldGlide = { from: this.worldT, to: Math.min(1, Math.max(0, action.value)), t: 0 };
          break;
        default:
          this.applyOwn(action);
      }
    } finally {
      this.driving -= 1;
    }
  }

  clearMarks() {
    this.invalidate();
    for (const c of [...this.groups.marks.children]) {
      c.removeFromParent();
      if (c instanceof CSS2DObject) c.element.remove();
    }
  }

  fadeInk() {
    for (const c of this.groups.marks.children) {
      if (!(c instanceof CSS2DObject) || c.element.dataset.fading) continue;
      c.element.dataset.fading = "yes";
      window.setTimeout(() => {
        c.removeFromParent();
        c.element.remove();
        this.invalidate();
      }, 400);
    }
  }

  focus(): { x: number; y: number } | null {
    return null;
  }

  get world() {
    return this.worldGlide?.to ?? this.worldT;
  }

  /** Sets the dial at once (the learner's hand on it). */
  setWorld(t: number) {
    this.worldGlide = null;
    this.applyWorld(t);
  }

  /** Call once from a subclass constructor, after building, to set where the dial starts. */
  protected startWorld(t: number) {
    this.applyWorld(t);
  }

  private applyWorld(t: number) {
    this.worldT = Math.min(1, Math.max(0, t));
    // Labels read the dial too: a name tag shows the place's words over the maths, by this much.
    this.host.style.setProperty("--world", this.worldT.toFixed(3));
    this.host.toggleAttribute("data-world", this.supportsWorld());
    if (this.shadows) this.sun.shadow.intensity = 0.75 * this.worldT;
    this.onWorld(this.worldT);
    if (this.worldInput && document.activeElement !== this.worldInput) this.worldInput.value = String(1 - this.worldT);
    this.invalidate();
  }

  /**
   * The dial in the toolbar: the real place at the left end, the maths at the
   * right. Dragging it blends one into the other; lessons and the tutor turn it too.
   */
  worldControl(): HTMLElement | null {
    if (!this.supportsWorld()) return null;
    const input = document.createElement("input");
    Object.assign(input, { type: "range", min: "0", max: "1", step: "0.01", value: String(1 - this.world) });
    input.setAttribute("aria-label", "World or maths");
    input.addEventListener("input", () => this.setWorld(1 - Number(input.value)));
    this.worldInput = input;
    const box = document.createElement("label");
    box.className = "dial";
    const end = (text: string, cls: string) => {
      const s = document.createElement("span");
      s.className = cls;
      s.textContent = text;
      return s;
    };
    box.dataset.tip = "Turn the real place into its maths";
    box.append(end("World", "end world"), input, end("Math", "end math"));
    return box;
  }

  /** Where a point (three.js coordinates) is on the page, in client pixels, or null behind the camera. */
  protected onPage(p: THREE.Vector3) {
    const q = p.clone().project(this.camera);
    if (q.z > 1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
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

  /**
   * A name tag that says what a thing is in both worlds: the place's words
   * ("steepest way up") over its maths name ($\\nabla f$), the words showing
   * as the dial turns towards the World end.
   */
  protected dualTag(el: HTMLElement, world: string | undefined, math: string) {
    el.classList.add("dual");
    el.replaceChildren();
    if (world) {
      const w = document.createElement("span");
      w.className = "w";
      w.textContent = world;
      el.append(w);
    }
    const m = document.createElement("span");
    m.className = "m";
    setTex(m, math);
    el.append(m);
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
        if (o instanceof LineSegments2) o.material.dispose();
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

  /** An arrow from `from` along `dir` (three.js coordinates): the one arrow every scene draws. */
  static arrow(from: THREE.Vector3, dir: THREE.Vector3, mat: THREE.Material, width = 0.02) {
    const g = new THREE.Group();
    const len = dir.length();
    if (len < 1e-6) return g;
    const [head, radius] = arrowHead(len, width);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len - head, 12), mat);
    shaft.position.y = (len - head) / 2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, head, 18), mat);
    cone.position.y = len - head / 2;
    g.add(shaft, cone);
    g.position.copy(from);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return g;
  }

  /** Many arrows in two draw calls, coloured one by one; the same shape as `arrow`. */
  static arrows(list: { from: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color }[], mat: THREE.Material, width: number): THREE.Object3D[] {
    if (!list.length) return [];
    const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), mat, list.length);
    const heads = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 14).translate(0, 0.5, 0), mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3();
    list.forEach(({ from, dir, color }, i) => {
      const len = dir.length();
      shafts.setColorAt(i, color);
      heads.setColorAt(i, color);
      if (len < 1e-6) {
        m.makeScale(0, 0, 0);
        shafts.setMatrixAt(i, m);
        heads.setMatrixAt(i, m);
        return;
      }
      const [head, radius] = arrowHead(len, width);
      q.setFromUnitVectors(up, dir.clone().normalize());
      shafts.setMatrixAt(i, m.compose(from, q, sc.set(width, len - head, width)));
      heads.setMatrixAt(i, m.compose(from.clone().addScaledVector(dir, (len - head) / len), q, sc.set(radius, head, radius)));
    });
    return [shafts, heads];
  }

  /** Crisp lines of a set width in pixels, as pairs of points (three.js coordinates). */
  protected segments(points: THREE.Vector3[], opts: { color: number; width?: number; opacity?: number; dashed?: boolean; onTop?: boolean }) {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    const mat = new LineMaterial({
      color: opts.color,
      linewidth: opts.width ?? PEN.line,
      transparent: (opts.opacity ?? 1) < 1 || opts.onTop === true,
      opacity: opts.opacity ?? 1,
      dashed: opts.dashed ?? false,
      dashSize: 0.08,
      gapSize: 0.06,
      depthTest: !opts.onTop,
    });
    mat.uniforms.resolution!.value = this.lineResolution;
    const line = new LineSegments2(geo, mat);
    if (opts.dashed) line.computeLineDistances();
    return line;
  }

  /** A polyline through points, as crisp line segments. */
  protected polyline(points: THREE.Vector3[], opts: Parameters<BaseScene<L, T>["segments"]>[1] & { closed?: boolean }) {
    const pairs: THREE.Vector3[] = [];
    for (let i = 0; i + 1 < points.length; i++) pairs.push(points[i]!, points[i + 1]!);
    if (opts.closed && points.length > 2) pairs.push(points.at(-1)!, points[0]!);
    return this.segments(pairs, opts);
  }

  /**
   * The floor every scene stands on: a grid that fades out instead of ending at
   * an edge, the axes, and their labels. `z` is the floor's height.
   */
  protected drawFloor(opts: { extent: number; extentY?: number; z?: number; step?: number; grid?: boolean; axes?: { x?: string; y?: string; z?: [number, number] } }) {
    const g = this.groups.ground;
    const z = opts.z ?? 0, E = opts.extent, EY = opts.extentY ?? E;
    const size = E * 2.6;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uStep: { value: opts.step ?? 0.5 }, uColor: { value: new THREE.Color(C.grid) }, uFade: { value: E * 1.25 } },
      vertexShader: "varying vec2 vXY; void main() { vXY = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform float uStep; uniform vec3 uColor; uniform float uFade; varying vec2 vXY;
        void main() {
          vec2 p = vXY / uStep;
          vec2 w = fwidth(p);
          vec2 d = abs(fract(p - 0.5) - 0.5) / w;
          float line = 1.0 - min(min(d.x, d.y), 1.0);
          float fade = 1.0 - smoothstep(uFade * 0.45, uFade, length(vXY));
          // A faint paper-white floor under the lines, fading with them.
          vec3 col = mix(vec3(1.0), uColor, line);
          gl_FragColor = vec4(col, max(line * 0.85, 0.35) * fade);
          #include <colorspace_fragment>
        }`,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = z - 0.002;
    plane.renderOrder = -2;
    if (opts.grid !== false) g.add(plane);
    const ax = opts.axes ?? {};
    const pts = [V(-E, 0, z), V(E + 0.35, 0, z), V(0, -EY, z), V(0, EY + 0.35, z)];
    if (ax.z) pts.push(V(0, 0, ax.z[0]), V(0, 0, ax.z[1] + 0.3));
    g.add(this.segments(pts, { color: C.axis, width: PEN.fine }));
    this.label(V(E + 0.6, 0, z), ax.x ?? "$x$", g);
    this.label(V(0, EY + 0.6, z), ax.y ?? "$y$", g);
    if (ax.z) this.label(V(0, 0, ax.z[1] + 0.55), "$z$", g);
  }

  /** A soft shadow on the floor under an object, so it stands on the floor rather than floating. */
  protected contactShadow(cx: number, cy: number, rx: number, ry: number, z = 0, strength = 0.16, group = this.groups.ground) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * rx, 2 * ry), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity: strength, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.copy(V(cx, cy, z + 0.001));
    m.renderOrder = -1;
    m.userData.noGlow = true;
    group.add(m);
    return m;
  }

  /**
   * Pulses everything in a group towards the glow colour, by k from 0 to 1;
   * each material remembers its own colour, so groups may mix colours.
   */
  protected glowGroup(g: THREE.Object3D, k: number) {
    if (k === 0 && !g.userData.glowing) return;
    g.userData.glowing = k > 0;
    const seen = new Set<THREE.Material>();
    g.traverse((o) => {
      const m = (o as THREE.Mesh).material as (THREE.Material & { color?: THREE.Color }) | undefined;
      if (!m || Array.isArray(m) || !m.color || seen.has(m) || o.userData.noGlow) return;
      seen.add(m);
      m.userData.base ??= m.color.getHex();
      m.color.set(m.userData.base as number).lerp(GLOW, k);
    });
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
    // Centre the picture on the canvas above the toolbar, not on the whole canvas.
    this.camera.setViewOffset(w, h, 0, this.bottomInset / 2, w, h);
    this.camera.updateProjectionMatrix();
    this.lineResolution.set(w, h);
    this.invalidate();
  }

  private frame(dt: number) {
    let moving = this.dirty || this.pulses.length > 0; // the frame after a pulse ends restores its colour
    this.dirty = false;
    this.time += dt;
    if (this.worldGlide) {
      const g = this.worldGlide;
      g.t = Math.min(1, g.t + dt / 1.4);
      const k = g.t < 0.5 ? 4 * g.t ** 3 : 1 - (-2 * g.t + 2) ** 3 / 2;
      this.applyWorld(g.from + (g.to - g.from) * k);
      if (g.t >= 1) this.worldGlide = null;
      moving = true;
    }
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

/** An arrowhead's length and radius for an arrow of length `len` and shaft radius `width`: slim, and never more than a third of the arrow. */
export function arrowHead(len: number, width: number): [number, number] {
  const head = Math.min(len * 0.32, width * 9);
  return [head, width * 2.7];
}

/** Highlights pulse in the tutor's pen colour: they are the tutor pointing. */
const GLOW = new THREE.Color(C.pen);

/** A round fade, opaque in the middle to clear at the edge from `inner` (0 to 1) outward: an alpha map for things that shouldn't end at a hard edge. */
export function fadeTexture(inner = 0.7) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "#fff");
  g.addColorStop(inner, "#fff");
  g.addColorStop(1, "#000");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

let shadowTex: THREE.Texture | null = null;
/** A soft round shadow, dark in the middle and fading to nothing at the edge. */
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(33,32,28,1)");
  g.addColorStop(0.45, "rgba(33,32,28,0.55)");
  g.addColorStop(1, "rgba(33,32,28,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}

/**
 * Water: a colour with slow glints drifting over it. `fade` (inner, outer
 * radius) thins it to nothing round a centre, for a pond with no hard edge;
 * leave it out for water that fills its shape. Set uTime every frame, and
 * uOpacity to fade it in and out.
 */
export function waterMaterial(color: number, opts: { fade?: [number, number]; opacity?: number } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opts.opacity ?? 0.7 },
      uGlint: { value: 1 },
      uFade: { value: new THREE.Vector2(...(opts.fade ?? [0, 0])) },
    },
    vertexShader: "varying vec2 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform float uGlint; uniform vec2 uFade; varying vec2 vW;
      void main() {
        float w = sin(vW.x * 5.0 + uTime * 0.9) * sin(vW.y * 6.5 - uTime * 0.7) + 0.6 * sin((vW.x + vW.y) * 9.0 + uTime * 1.3);
        float glint = smoothstep(1.05, 1.5, w) * uGlint;
        float fade = uFade.y > 0.0 ? 1.0 - smoothstep(uFade.x, uFade.y, length(vW)) : 1.0;
        vec3 col = mix(uColor, vec3(1.0), 0.1 + 0.4 * glint);
        gl_FragColor = vec4(col, (uOpacity + 0.2 * glint) * fade);
        #include <colorspace_fragment>
      }`,
  });
}

/** Smooth 0 to 1 between a and b. */
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth value noise in [0, 1] over the plane, for natural variation (grass, forest patches): no texture files needed. */
export function noise2(x: number, y: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Noise summed over a few octaves: lumpier, more like ground. */
export const fbm = (x: number, y: number) => 0.55 * noise2(x, y) + 0.3 * noise2(2.1 * x + 5.3, 2.1 * y - 1.7) + 0.15 * noise2(4.3 * x - 2.9, 4.3 * y + 7.1);

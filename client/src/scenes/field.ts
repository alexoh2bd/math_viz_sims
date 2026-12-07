import { Disc3, Eraser, Fan, Footprints, Ruler } from "lucide";
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { circulationAlongCircle, curl, curlVolumeOverDisk } from "../../../shared/fieldmath.ts";
import type { LessonOfKind, SceneAction, SceneChange, View } from "../../../shared/lesson.ts";
import { fixed } from "../../../shared/numbers.ts";
import {
  FIELD_LAYERS,
  type FieldLayer,
  type FieldScene,
  type FieldState,
  type FieldTarget,
  type FieldTool,
  LABELLED,
  type Labelled,
  type Labels,
  type Mark,
} from "../../../shared/scenes/field.ts";
import { setTex } from "../tex.ts";
import { arrowHead, BaseScene, C as BASE, type LessonScene, matte, TINT, type ToolUI, V } from "./base.ts";

const C = {
  arrowIn: 0x4a4843,
  arrowOut: 0xc4c0b9,
  region: TINT.stone,
  ink: BASE.ink,
  pos: BASE.pos,
  /** Negative curl (clockwise twist): a cool counterpart to the coral. */
  neg: 0x2f9e8f,
  neu: BASE.neu,
  walk: BASE.glow,
  ringA: BASE.pos,
  ringB: 0xf6bba5,
  ringNegA: 0x2f9e8f,
  ringNegB: 0x9fd6cd,
  pen: BASE.pen,
  paper: BASE.paper,
  axis: BASE.axis,
};

const VIEWS: Record<View, { az: number; el: number; dist: number }> = {
  default: { az: -0.6, el: 0.62, dist: 10.2 },
  top: { az: 0, el: 1.5, dist: 10.5 },
  side: { az: -0.35, el: 0.28, dist: 9.5 },
};

/** The rings leave out a wedge facing the default camera, so their cross-sections show. */
const RING_CUT = { width: Math.PI / 3, start: VIEWS.default.az + Math.PI / 6 };

const WALK_SECONDS = 6;
const MAX_PROBES = 8;
/** How long the tutor takes to glide the radius somewhere new. */
const GLIDE_SECONDS = 0.9;
const FADE_SECONDS = 0.45;

/**
 * A wheel's drawn spin, radians per second, for a curl: it turns at half the curl
 * (sped up a little to read well), capped so a very fast wheel still looks fast
 * instead of strobing at the frame rate.
 */
const MAX_SPIN = 14;
const spinRate = (curl: number) => Math.sign(curl) * Math.min(MAX_SPIN, Math.abs(curl / 2) * 1.2);

/** Where the radius knob sits on C, and where C's name tag sits: both to the side in the default view, clear of each other and of the walker's start. */
const KNOB_ANGLE = (-40 * Math.PI) / 180;
const C_TAG_ANGLE = (150 * Math.PI) / 180;
/** How close (in pixels) a press has to be to a handle to grab it: a finger needs more room than a mouse. */
const GRAB_PX = { mouse: 18, touch: 30 };
/** A handle that has just appeared breathes twice, to say it can be dragged. */
const BREATHE_SECONDS = 2.2;
/** How long after a mark is drawn the tutor keeps looking at it. */
const LOOK_SECONDS = 2.5;

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** The tutor's marks over the scene, as the tutor writes them, for describing back to it. */
function describeMark(m: Mark): string {
  const p = (x: number, y: number) => `(${x.toFixed(2)}, ${y.toFixed(2)})`;
  switch (m.kind) {
    case "point": return `point at ${p(...m.at)}`;
    case "vector": return `the field's arrow at ${p(...m.at)}`;
    case "wheel": return `demonstration wheel at ${p(...m.at)}`;
    case "arrow": return `arrow from ${p(...m.from)} to ${p(...m.to)}`;
    case "trace": return `trace along C from ${m.from}° to ${m.to}°`;
    case "label": return `label "${m.text}" at ${p(m.at[0], m.at[1])}`;
  }
}

/** What each name tag is on, for the tutor. */
const LABELLED_THING: Record<Labelled, string> = { boundary: "the curve C", region: "the region inside C", arrows: "the field's arrows", solid: "the curl surface" };

/** A name tag on a thing in the scene. */
type Tag = { text: string; el: HTMLElement; obj: CSS2DObject };

/** Something the learner can drag in the scene. */
type Grab = { kind: "radius" } | { kind: "walker" } | { kind: "wheel"; index: number };

/**
 * One mark of the tutor's ink. It waits for its turn (marks draw one after
 * another), draws itself in, and fades away when told to.
 */
type Ink = {
  mark: Mark;
  obj: THREE.Object3D;
  /** Materials to fade, with the opacity each has when fully shown. */
  mats: { mat: THREE.Material; base: number }[];
  label?: HTMLElement;
  /** Scene-clock time it starts drawing, and how long the drawing takes. */
  start: number;
  draw: number;
  /** How long after its start it keeps changing (Infinity for one that never stops). */
  still: number;
  /** Poses the mark `t` seconds into its life (t >= 0); returns the opacity it should have. */
  pose: (t: number, dt: number) => number;
  /** Where the eye goes on this mark: the drawing tip while it draws, then the spot it marks. */
  at: () => THREE.Vector3;
  fadeFrom?: number;
};

type InkParts = { draw: number; still: number; pose: Ink["pose"]; at: Ink["at"] };
type PenMat = (color?: number, opacity?: number) => THREE.Material;

/** Green's theorem: a planar field over a disk, its curl as a solid, and a walk round the rim. */
export class FieldScene3D extends BaseScene<FieldLayer | "tags" | "handles" | "ink", FieldTarget> implements LessonScene {
  readonly state: FieldState;
  /** Full-loop line integral and curl volume for the current radius. */
  circulation = 0;
  volume = 0;
  /** Line integral collected so far by the walker. */
  walked = 0;

  private readonly lesson: FieldScene;
  private readonly cmax: number;
  private cum: Float64Array = new Float64Array(1);
  private fmax = 1;
  private probeTool = false;
  private probesOn = true;
  /** Each paddle wheel, with its spin written under it. */
  private wheels: { obj: THREE.Object3D; omega: number; tag: CSS2DObject }[] = [];
  private walker: THREE.Mesh;
  private walking = false;
  /** Seconds since the scene started; ink and handles are timed against it. */
  private clock = 0;
  private glide: { from: number; to: number; t: number } | null = null;

  /** The tools whose handles are out in the scene. */
  private readonly handlesOn = new Set<FieldTool>();
  /** When each handle came out, for its breath. */
  private readonly handleSince = new Map<FieldTool, number>();
  private readonly knob = new THREE.Group();
  private readonly knobArm = new THREE.Group();
  private readonly knobHalo: THREE.Mesh;
  private readonly walkerHalo: THREE.Mesh;
  private readonly knobTag = document.createElement("div");
  private hover: Grab | null = null;
  private drag: (Grab & { angle: number; height: number; from: [number, number]; moved: boolean }) | null = null;
  private dragFit = { scale: 1 };
  /** The Radius slider under the scene, kept in step when the knob or the tutor moves the radius. */
  private radiusSlider: HTMLElement | null = null;

  private readonly tags = new Map<Labelled, Tag>();
  /** Where the curl surface stands furthest from the floor, for its name tag. */
  private peak = { x: 0, y: 0, z: 0 };

  private inks: Ink[] = [];
  /** When the ink being drawn now will be finished, so the next mark waits its turn. */
  private inkFree = 0;
  /** The opacity the ink being posed right now has, for parts that set their own. */
  private inkAlpha = 1;

  private readonly mat = {
    arrowIn: new THREE.MeshBasicMaterial({ color: C.arrowIn, side: THREE.DoubleSide }),
    arrowOut: new THREE.MeshBasicMaterial({ color: C.arrowOut, side: THREE.DoubleSide }),
    region: new THREE.MeshBasicMaterial({ color: C.region, side: THREE.DoubleSide, transparent: true, opacity: 0.75, depthWrite: false }),
    edge: matte({ color: C.ink }),
    solid: matte({ vertexColors: true, side: THREE.DoubleSide }),
    wall: matte({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.16, depthWrite: false }),
    ringA: matte({ color: C.ringA, side: THREE.DoubleSide }),
    ringB: matte({ color: C.ringB, side: THREE.DoubleSide }),
    ringNegA: matte({ color: C.ringNegA, side: THREE.DoubleSide }),
    ringNegB: matte({ color: C.ringNegB, side: THREE.DoubleSide }),
    wheel: matte({ color: C.ink, roughness: 0.6 }),
    wheelHi: matte({ color: C.walk, roughness: 0.5 }),
  };

  constructor(host: HTMLElement, lesson: LessonOfKind<"field">) {
    super(host, [...FIELD_LAYERS, "tags", "handles", "ink"]);
    this.lesson = lesson.scene;
    this.state = { radius: this.lesson.region.radius, probes: [], rings: 6, walk: { progress: 0, laps: 0 } };
    this.cmax = this.maxCurl();

    this.controls.minDistance = 4;
    this.controls.maxDistance = 20;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.walker = new THREE.Mesh(new THREE.SphereGeometry(0.08, 28, 18), matte({ color: C.walk, roughness: 0.45 }));
    this.groups.walker.add(this.walker);
    this.walkerHalo = this.halo(C.walk);
    this.walker.add(this.walkerHalo);
    this.knobHalo = this.halo(C.ink);
    this.buildKnob();

    this.buildGround();
    this.rebuildForRadius();
    this.listenForPointer();
    this.start();
  }

  // ---------- the lesson page's API ----------

  setTools(tools: ReadonlySet<string>) {
    this.probeTool = tools.has("probe");
    this.probesOn = true;
    this.setPicking(this.probeTool);
    this.setHandles(tools as ReadonlySet<FieldTool>);
  }

  /** Brings out the handles for these tools; the others go away. */
  private setHandles(tools: ReadonlySet<FieldTool>) {
    for (const t of tools) if (!this.handlesOn.has(t)) this.handleSince.set(t, this.clock);
    this.handlesOn.clear();
    for (const t of tools) this.handlesOn.add(t);
    if (this.drag && !this.dragAllowed(this.drag)) this.endDrag();
    this.invalidate();
  }

  /** The step's name tags: new ones fade in, ones it doesn't have fade out. */
  setLabels(labels: Labels) {
    for (const on of [...this.tags.keys()]) if (!labels[on]) this.dropTag(on);
    for (const on of LABELLED) {
      const text = labels[on];
      if (text) this.tag(on, text);
    }
    this.invalidate();
  }

  protected applyOwn(action: SceneAction) {
    if (action.type === "setRadius") {
      const [lo, hi] = this.lesson.region.radiusRange;
      this.glide = { from: this.state.radius, to: Math.min(hi, Math.max(lo, action.value)), t: 0 };
    } else if (action.type === "label") {
      this.tag(action.on, action.text);
    } else if (action.type === "mark") {
      this.ink(action.mark);
    }
  }

  /** Clears the tutor's ink at once, for a new step. */
  clearMarks() {
    super.clearMarks();
    for (const ink of this.inks) this.dropInk(ink);
    this.inks = [];
    this.inkFree = 0;
  }

  fadeInk() {
    super.fadeInk();
    for (const ink of this.inks) {
      if (ink.fadeFrom !== undefined) continue;
      // A mark still waiting its turn just never appears.
      ink.fadeFrom = this.clock < ink.start ? -Infinity : this.clock;
    }
    this.inkFree = Math.min(this.inkFree, this.clock);
    this.invalidate();
  }

  /** On the page (client pixels): the tutor's newest mark while it draws and for a moment after, or null. */
  focus(): { x: number; y: number } | null {
    const ink = this.inks.findLast((i) => i.fadeFrom === undefined && this.clock >= i.start);
    if (!ink || this.clock > ink.start + ink.draw + LOOK_SECONDS) return null;
    return this.onPage(ink.obj.localToWorld(ink.at().clone()));
  }

  redrawsTools(c: SceneChange) {
    return c.kind === "walk_done";
  }

  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[] {
    const out: HTMLElement[] = [];
    this.radiusSlider = null;
    if (tools.has("probe")) {
      const wheels = ui.button("Paddle wheels", Fan, () => {
        this.probesOn = !this.probesOn;
        wheels.setAttribute("aria-pressed", String(this.probesOn));
        this.setPicking(this.probesOn);
      }, { pressed: this.probesOn });
      wheels.dataset.tip = "Click the plane to drop one, drag one to move it";
      out.push(wheels, ui.button("Clear wheels", Eraser, () => this.clearProbes(), { iconOnly: true }));
    }
    if (tools.has("rings")) out.push(ui.slider("Rings", Disc3, { min: 2, max: 24, step: 1, value: this.state.rings }, (v) => this.setRings(v), String));
    if (tools.has("radius")) {
      const [lo, hi] = this.lesson.region.radiusRange;
      this.radiusSlider = ui.slider("Radius", Ruler, { min: lo, max: hi, step: 0.05, value: this.state.radius }, (v) => this.setRadius(v), (v) => v.toFixed(2));
      out.push(this.radiusSlider);
    }
    if (tools.has("walk")) out.push(ui.button(this.state.walk.laps ? "Walk again" : "Walk round C", Footprints, () => this.startWalk(), { cls: "go" }));
    return out;
  }

  readouts(on: ReadonlySet<string>, tools: ReadonlySet<string>): [string, string][] {
    const s = this.state;
    const walking = s.walk.progress > 0 && s.walk.progress < 1;
    const items: [string, string][] = [];
    if (on.has("circulation")) {
      const v = walking || !s.walk.laps ? this.walked : this.circulation;
      items.push([walking ? "Walked so far" : "Circulation round C", v.toFixed(3)]);
    }
    if (on.has("volume")) items.push([`Volume under ${this.lesson.surface}`, this.volume.toFixed(3)]);
    if (items.length && tools.has("radius")) items.push(["Radius", s.radius.toFixed(2)]);
    return items;
  }

  /** The learner setting the radius (the slider, or the knob with `refit` off until they let go). */
  setRadius(value: number, opts: { refit?: boolean } = {}) {
    this.glide = null;
    this.radiusTo(value, opts.refit ?? true);
    this.emit({ kind: "radius", value: this.state.radius });
  }

  clearProbes() {
    this.state.probes = [];
    this.placeWheels();
    this.invalidate();
  }

  setRings(n: number) {
    this.state.rings = n;
    this.buildRings();
    this.emit({ kind: "rings", value: n });
  }

  startWalk() {
    if (this.drag?.kind === "walker") this.endDrag();
    this.state.walk.progress = 0;
    this.walked = 0;
    this.walking = true;
    this.emit({ kind: "walk_start" });
  }

  /** The scene in a few lines of text, for the tutor's prompt. */
  describe(): string {
    const s = this.state;
    const probes = s.probes.length
      ? s.probes.map((p) => `(${fixed(p.x, 2)}, ${fixed(p.y, 2)}) spin ${fixed(p.curl, 2)}`).join("; ")
      : "none";
    const labels = [...this.tags].filter(([on]) => this.visible.has(on)).map(([on, t]) => `${LABELLED_THING[on]} "${t.text}"`);
    const handles = [
      this.handlesOn.has("radius") && "the knob on C (the radius)",
      this.handlesOn.has("walk") && this.visible.has("walker") && "the walker along C",
      this.handlesOn.has("probe") && s.probes.length > 0 && "the paddle wheels",
    ].filter(Boolean);
    return [
      `radius of C: ${fixed(s.radius, 2)}`,
      `visible: ${[...this.visible].filter((l) => (FIELD_LAYERS as readonly string[]).includes(l)).join(", ")}`,
      `name tags: ${labels.join("; ") || "none"}`,
      `the learner can drag: ${handles.join(", ") || "nothing"}`,
      `paddle wheels: ${probes}`,
      `rings: ${s.rings}`,
      `walker: ${(s.walk.progress * 100).toFixed(0)}% round (running total ${fixed(this.walked, 3)}), ${s.walk.laps} laps done`,
      `your marks on screen: ${this.inks.filter((i) => i.fadeFrom === undefined).map((i) => describeMark(i.mark)).join("; ") || "none"}`,
    ].join("\n");
  }

  // ---------- building ----------

  private radiusTo(value: number, refit = true) {
    const [lo, hi] = this.lesson.region.radiusRange;
    const before = this.fit();
    this.state.radius = Math.min(hi, Math.max(lo, value));
    this.rebuildForRadius();
    if (refit) this.refit(before);
    this.syncRadiusSlider();
    this.invalidate();
  }

  /** Keeps the whole surface in frame after the radius changed from where `before` was fitted: same viewing direction, zoomed by how much it grew. */
  private refit(before: { scale: number }) {
    const after = this.fit();
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(after.scale / before.scale);
    this.moveCamera(after.target.clone().add(offset), after.target);
  }

  /** Moves the Radius slider to the radius, unless the learner is holding it. */
  private syncRadiusSlider() {
    const input = this.radiusSlider?.querySelector("input");
    if (!input || document.activeElement === input) return;
    input.value = String(this.state.radius);
    const out = this.radiusSlider!.querySelector("output");
    if (out) out.textContent = this.state.radius.toFixed(2);
  }

  private curlAt(x: number, y: number) {
    return curl(this.lesson.field, x, y);
  }

  private height(x: number, y: number) {
    return this.lesson.heightScale * this.curlAt(x, y);
  }

  private maxCurl() {
    const R = this.lesson.region.radiusRange[1];
    let m = 1e-9;
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
      const x = -R + (2 * R * i) / 40;
      const y = -R + (2 * R * j) / 40;
      if (x * x + y * y <= R * R) m = Math.max(m, Math.abs(this.curlAt(x, y)));
    }
    return m;
  }

  /** Coral for counterclockwise twist, teal for clockwise, paler the weaker it is. */
  private tint(c: number) {
    const t = Math.min(1, Math.abs(c) / this.cmax);
    return new THREE.Color(C.neu).lerp(new THREE.Color(c < 0 ? C.neg : C.pos), Math.pow(t, 0.6));
  }

  private buildGround() {
    this.drawFloor({ extent: this.lesson.extent });
  }

  private rebuildForRadius() {
    const f = this.lesson.field;
    const R = this.state.radius;
    this.cum = circulationAlongCircle(f, R);
    this.circulation = this.cum[this.cum.length - 1]!;
    this.volume = curlVolumeOverDisk(f, R);
    this.state.walk.progress = 0;
    this.walked = 0;
    this.walking = false;
    this.buildArrows();
    this.buildRegion();
    this.buildBoundary();
    this.buildSolid();
    this.buildRings();
    this.placeWheels();
  }

  private buildArrows() {
    const g = this.groups.arrows;
    BaseScene.clear(g);
    const E = this.lesson.extent - 0.2;
    // Sparse, and slim: the field is the backdrop.
    const n = 13;
    const step = (2 * E) / (n - 1);
    let fmax = 1e-9;
    const pts: { x: number; y: number; F: [number, number] }[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -E + i * step;
      const y = -E + j * step;
      const F: [number, number] = [this.lesson.field.P(x, y), this.lesson.field.Q(x, y)];
      fmax = Math.max(fmax, Math.hypot(...F));
      pts.push({ x, y, F });
    }
    this.fmax = fmax;
    const inside: number[] = [];
    const outside: number[] = [];
    const R2 = this.state.radius ** 2;
    for (const { x, y, F } of pts) {
      const m = Math.hypot(...F);
      // Cube-root scaling keeps the slow middle visible next to the fast rim.
      const L = 0.42 * Math.cbrt(m / fmax);
      if (L < 0.035) continue;
      const ux = F[0] / m, uy = F[1] / m, nx = -uy, ny = ux;
      const hl = Math.min(0.11, L * 0.42), sw = 0.011, hw = 0.042;
      const x0 = x - (ux * L) / 2, y0 = y - (uy * L) / 2;
      const x1 = x + ux * (L / 2 - hl), y1 = y + uy * (L / 2 - hl);
      const x2 = x + (ux * L) / 2, y2 = y + (uy * L) / 2;
      const tri = [
        [x0 + nx * sw, y0 + ny * sw], [x0 - nx * sw, y0 - ny * sw], [x1 - nx * sw, y1 - ny * sw],
        [x0 + nx * sw, y0 + ny * sw], [x1 - nx * sw, y1 - ny * sw], [x1 + nx * sw, y1 + ny * sw],
        [x1 + nx * hw, y1 + ny * hw], [x1 - nx * hw, y1 - ny * hw], [x2, y2],
      ];
      const out = x * x + y * y <= R2 ? inside : outside;
      for (const [px, py] of tri) out.push(px!, 0.012, -py!);
    }
    for (const [p, m] of [[inside, this.mat.arrowIn], [outside, this.mat.arrowOut]] as const) {
      if (!p.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      g.add(new THREE.Mesh(geo, m));
    }
  }

  private buildRegion() {
    const g = this.groups.region;
    BaseScene.clear(g);
    const disk = new THREE.Mesh(new THREE.CircleGeometry(this.state.radius, 96), this.mat.region);
    disk.rotation.x = -Math.PI / 2;
    disk.position.y = 0.004;
    g.add(disk);
  }

  private buildBoundary() {
    const g = this.groups.boundary;
    BaseScene.clear(g);
    const R = this.state.radius;
    const pts = Array.from({ length: 200 }, (_, i) => {
      const t = (2 * Math.PI * i) / 200;
      return V(R * Math.cos(t), R * Math.sin(t), 0.02);
    });
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 300, 0.016, 10, true), this.mat.edge));
    const up = new THREE.Vector3(0, 1, 0);
    const [head, radius] = arrowHead(1, 0.024);
    for (let i = 0; i < 5; i++) {
      const t = (2 * Math.PI * i) / 5 + 0.3;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, head, 18), this.mat.edge);
      cone.position.copy(V(R * Math.cos(t), R * Math.sin(t), 0.02));
      cone.quaternion.setFromUnitVectors(up, V(-Math.sin(t), Math.cos(t)).normalize());
      g.add(cone);
    }
  }

  private buildSolid() {
    const g = this.groups.solid;
    BaseScene.clear(g);
    const R = this.state.radius;
    const ns = 40, nt = 160;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nt; j++) for (let i = 0; i <= ns; i++) {
      const t = (2 * Math.PI * j) / nt, r = (R * i) / ns;
      const x = r * Math.cos(t), y = r * Math.sin(t), c = this.curlAt(x, y), cl = this.tint(c);
      pos.push(x, this.lesson.heightScale * c, -y);
      col.push(cl.r, cl.g, cl.b);
    }
    for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
      const a = j * (ns + 1) + i, b = a + ns + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const top = new THREE.BufferGeometry();
    top.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    top.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    top.setIndex(idx);
    top.computeVertexNormals();
    g.add(new THREE.Mesh(top, this.mat.solid));

    const wp: number[] = [], wc: number[] = [], wi: number[] = [];
    for (let j = 0; j <= nt; j++) {
      const t = (2 * Math.PI * j) / nt, x = R * Math.cos(t), y = R * Math.sin(t);
      const c = this.curlAt(x, y), cl = this.tint(c);
      wp.push(x, 0, -y, x, this.lesson.heightScale * c, -y);
      wc.push(cl.r, cl.g, cl.b, cl.r, cl.g, cl.b);
      if (j < nt) wi.push(2 * j, 2 * j + 2, 2 * j + 1, 2 * j + 1, 2 * j + 2, 2 * j + 3);
    }
    const wall = new THREE.BufferGeometry();
    wall.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3));
    wall.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3));
    wall.setIndex(wi);
    wall.computeVertexNormals();
    g.add(new THREE.Mesh(wall, this.mat.wall));

    // Where the surface stands furthest from the floor: its name tag goes there. Ties go to the first spot, out at the rim to the front right.
    this.peak = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < 12; k++) for (const f of [1, 0.75, 0.5, 0.25, 0]) {
      const t = ((-35 + 30 * k) * Math.PI) / 180, x = f * R * Math.cos(t), y = f * R * Math.sin(t), z = this.height(x, y);
      if (Math.abs(z) > Math.abs(this.peak.z) + 1e-9) this.peak = { x, y, z };
    }
    // The height axis, so heights read as heights.
    const zTop = Math.max(0.5, Math.abs(this.peak.z)) + 0.45;
    g.add(this.segments([V(0, 0, 0), V(0, 0, zTop)], { color: C.axis, width: 1.4 }));
    this.label(V(0, 0, zTop + 0.25), "$z$", g);
  }

  /** Concentric shells whose heights are the mean curl round each ring; a ring with negative mean curl hangs below the plane. */
  private buildRings() {
    const g = this.groups.rings;
    BaseScene.clear(g);
    const n = this.state.rings, R = this.state.radius, gap = Math.min(0.02, R / n / 6);
    for (let i = 0; i < n; i++) {
      const r0 = (R * i) / n + (i ? gap : 0), r1 = (R * (i + 1)) / n - gap, rm = (r0 + r1) / 2;
      let mean = 0;
      for (let k = 0; k < 32; k++) mean += this.height(rm * Math.cos((k * Math.PI) / 16), rm * Math.sin((k * Math.PI) / 16)) / 32;
      // Never quite flat, so a ring with no net twist still shows as a thin disc.
      const h = Math.abs(mean) < 0.004 ? 0.004 : mean;
      const profile = [new THREE.Vector2(r0, 0), new THREE.Vector2(r1, 0), new THREE.Vector2(r1, h), new THREE.Vector2(r0, h), new THREE.Vector2(r0, 0)];
      const mat = h < 0 ? (i % 2 ? this.mat.ringNegB : this.mat.ringNegA) : i % 2 ? this.mat.ringB : this.mat.ringA;
      g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64, RING_CUT.start, Math.PI * 2 - RING_CUT.width), mat));
      // Cap both cut faces so the wedge shows each ring's cross-section: a staircase under the bowl.
      for (const phi of [RING_CUT.start, RING_CUT.start + Math.PI * 2 - RING_CUT.width]) {
        const at = (r: number, y: number) => [r * Math.sin(phi), y, r * Math.cos(phi)];
        const cap = new THREE.BufferGeometry();
        cap.setAttribute("position", new THREE.Float32BufferAttribute([...at(r0, 0), ...at(r1, 0), ...at(r1, h), ...at(r0, h)], 3));
        cap.setIndex([0, 1, 2, 0, 2, 3]);
        cap.computeVertexNormals();
        g.add(new THREE.Mesh(cap, mat));
      }
    }
  }

  private placeWheels() {
    const g = this.groups.wheels;
    BaseScene.clear(g);
    this.wheels = [];
    const blade = new THREE.BoxGeometry(0.34, 0.07, 0.014);
    const hub = new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10);
    for (const _ of this.state.probes) {
      const w = new THREE.Group();
      const hi = new THREE.Mesh(blade, this.mat.wheelHi);
      hi.scale.x = 0.5;
      hi.position.x = 0.085;
      const cross = new THREE.Mesh(blade, this.mat.wheel);
      cross.rotation.y = Math.PI / 2;
      const back = new THREE.Mesh(blade, this.mat.wheel);
      back.scale.x = 0.5;
      back.position.x = -0.085;
      w.add(hi, cross, back, new THREE.Mesh(hub, this.mat.wheel));
      const el = document.createElement("div");
      el.className = "name-tag handle-tag";
      const tag = new CSS2DObject(el);
      tag.center.set(0.5, -1.2);
      // The tag is the group's own child, not the wheel's, so it leaves the page when the group is cleared.
      g.add(w, tag);
      this.wheels.push({ obj: w, omega: 0, tag });
      this.poseWheel(this.wheels.length - 1);
    }
  }

  /** Moves wheel i to its probe and writes its spin under it. */
  private poseWheel(i: number) {
    const p = this.state.probes[i]!, w = this.wheels[i]!;
    const onSolid = this.visible.has("solid") && p.x * p.x + p.y * p.y <= this.state.radius ** 2;
    w.obj.position.copy(V(p.x, p.y, (onSolid ? this.height(p.x, p.y) : 0) + 0.05));
    w.omega = spinRate(p.curl);
    w.tag.position.copy(w.obj.position);
    w.tag.element.textContent = `spin ${fixed(p.curl, 2)}`;
  }

  protected onLayers() {
    // With rings shown, fade the smooth bowl so the shells read as its slices.
    const ringsOn = this.visible.has("rings");
    this.mat.solid.transparent = ringsOn;
    this.mat.solid.opacity = ringsOn ? 0.18 : 1;
    this.mat.wall.opacity = ringsOn ? 0.06 : 0.16;
    this.mat.solid.depthWrite = !ringsOn;
    this.mat.solid.needsUpdate = true;
    // Tags, handles and ink are always drawn; what they sit on decides whether each shows.
    for (const g of ["tags", "handles", "ink"] as const) this.groups[g].visible = true;
    this.placeWheels();
  }

  // ---------- name tags ----------

  private tag(on: Labelled, text: string) {
    if (this.tags.get(on)?.text === text) return;
    if (this.tags.has(on)) this.dropTag(on);
    const el = document.createElement("div");
    el.className = `name-tag tag-${on}`;
    setTex(el, text);
    const obj = new CSS2DObject(el);
    this.groups.tags.add(obj);
    this.tags.set(on, { text, el, obj });
    this.placeTag(on, obj);
    this.invalidate();
  }

  private dropTag(on: Labelled) {
    const tag = this.tags.get(on);
    if (!tag) return;
    this.tags.delete(on);
    tag.el.dataset.leaving = "";
    window.setTimeout(() => {
      tag.obj.removeFromParent();
      tag.el.remove();
      this.invalidate();
    }, 400);
  }

  /** Puts a tag by its thing, which may have moved (C grows with the radius). */
  private placeTag(on: Labelled, obj: CSS2DObject) {
    const R = this.state.radius, E = this.lesson.extent;
    obj.visible = this.visible.has(on);
    switch (on) {
      case "boundary":
        obj.position.copy(V((R + 0.24) * Math.cos(C_TAG_ANGLE), (R + 0.24) * Math.sin(C_TAG_ANGLE), 0.05));
        break;
      case "region": {
        const t = (-150 * Math.PI) / 180;
        obj.position.copy(V(0.55 * R * Math.cos(t), 0.55 * R * Math.sin(t), 0.05));
        break;
      }
      case "arrows":
        obj.position.copy(V(-0.6 * E, 0.9 * E, 0.05));
        break;
      case "solid": {
        // Above a peak, below a dip.
        const up = this.peak.z >= 0;
        obj.position.copy(V(this.peak.x, this.peak.y, this.peak.z + (up ? 0.12 : -0.12)));
        obj.center.set(0.5, up ? 1 : 0);
        break;
      }
    }
  }

  // ---------- handles: what the learner drags in the scene ----------

  /**
   * A flat ring under a handle: it breathes when the handle comes out and swells when the pointer is on it.
   * It is drawn over everything, so a handle behind the surface still shows where it is.
   */
  private halo(color: number) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.13, 0.19, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 15;
    m.userData.noGlow = true;
    return m;
  }

  /** The knob on C that sets its radius, on a dashed arm from the centre, with the radius beside it. */
  private buildKnob() {
    const arm = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(1, 0.02, 0)]),
      new THREE.LineDashedMaterial({ color: C.ink, dashSize: 0.07, gapSize: 0.06, transparent: true, opacity: 0.55, depthTest: false }),
    );
    arm.computeLineDistances();
    arm.renderOrder = 14;
    this.knobArm.add(arm);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 16), new THREE.MeshBasicMaterial({ color: C.ink, depthTest: false, transparent: true }));
    ball.renderOrder = 16;
    this.knob.add(ball, this.knobHalo);
    this.knobTag.className = "name-tag handle-tag";
    const tag = new CSS2DObject(this.knobTag);
    tag.center.set(-0.25, -0.2);
    this.knob.add(tag);
    this.knobTag.dataset.value = "";
    this.groups.handles.add(this.knobArm, this.knob);
  }

  private dragAllowed(g: Grab) {
    if (g.kind === "radius") return this.handlesOn.has("radius");
    if (g.kind === "walker") return this.handlesOn.has("walk") && this.visible.has("walker");
    return this.handlesOn.has("probe") && this.visible.has("wheels") && g.index < this.state.probes.length;
  }

  /** The handle under a pointer, if one is close enough to grab. */
  private grabAt(e: PointerEvent): Grab | null {
    const reach = e.pointerType === "touch" ? GRAB_PX.touch : GRAB_PX.mouse;
    const candidates: [Grab, THREE.Object3D][] = [
      [{ kind: "radius" }, this.knob],
      [{ kind: "walker" }, this.walker],
      ...this.wheels.map((w, index): [Grab, THREE.Object3D] => [{ kind: "wheel", index }, w.obj]),
    ];
    let best: Grab | null = null;
    let bestD = reach;
    for (const [g, obj] of candidates) {
      if (!this.dragAllowed(g)) continue;
      const p = this.onPage(obj.getWorldPosition(new THREE.Vector3()));
      if (!p) continue;
      const d = Math.hypot(p.x - e.clientX, p.y - e.clientY);
      if (d < bestD) (best = g), (bestD = d);
    }
    return best;
  }

  /** Where a pointer meets the level plane at three.js height h, in maths coordinates. */
  private onPlane(e: PointerEvent, h: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), new THREE.Vector3());
    return hit ? { x: hit.x, y: -hit.z } : null;
  }

  private startDrag(g: Grab) {
    const height = g.kind === "radius" ? 0 : g.kind === "walker" ? this.walker.position.y : this.wheels[g.index]!.obj.position.y;
    const at = g.kind === "wheel" ? this.state.probes[g.index]! : { x: 0, y: 0 };
    this.drag = { ...g, angle: 0, height, from: [at.x, at.y], moved: false };
    this.controls.enabled = false;
    if (g.kind === "radius") this.dragFit = this.fit();
    if (g.kind === "walker") {
      // Taking hold of the walker stops its walk; from the finish it sets off on a new lap.
      this.walking = false;
      if (this.state.walk.progress >= 1) {
        this.state.walk.progress = 0;
        this.walked = 0;
      }
      const t = 2 * Math.PI * this.state.walk.progress;
      this.drag.angle = Math.atan2(Math.sin(t), Math.cos(t));
    }
    this.invalidate();
  }

  private moveDrag(at: { x: number; y: number }) {
    const d = this.drag!;
    d.moved = true;
    this.invalidate();
    if (d.kind === "radius") {
      this.setRadius(Math.hypot(at.x, at.y), { refit: false });
    } else if (d.kind === "walker") {
      // Follow the pointer round C, forwards or back, from the start to one whole lap.
      const angle = Math.atan2(at.y, at.x);
      const turn = Math.atan2(Math.sin(angle - d.angle), Math.cos(angle - d.angle));
      d.angle = angle;
      const w = this.state.walk;
      w.progress = clamp01(w.progress + turn / (2 * Math.PI));
      const n = this.cum.length - 1;
      if (w.progress >= 1) {
        w.laps += 1;
        this.walked = this.circulation;
        this.endDrag();
        this.emit({ kind: "walk_done", circulation: this.circulation });
        return;
      }
      this.walked = this.cum[Math.min(n, Math.floor(w.progress * n))]!;
      this.emit({ kind: "walk_to", progress: w.progress, total: this.walked });
    } else {
      const E = this.lesson.extent;
      const x = Math.max(-E, Math.min(E, at.x)), y = Math.max(-E, Math.min(E, at.y));
      this.state.probes[d.index] = { x, y, curl: this.curlAt(x, y) };
      this.poseWheel(d.index);
    }
  }

  private endDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.controls.enabled = true;
    this.invalidate();
    if (d.kind === "radius" && d.moved) this.refit(this.dragFit);
    if (d.kind === "wheel" && d.moved) {
      const p = this.state.probes[d.index];
      if (p) this.emit({ kind: "probe", ...p, from: d.from });
    }
  }

  /**
   * Pointer input on the scene: pressing on a handle drags it (and keeps the
   * camera still); a click on the plane with the wheel tool drops a wheel;
   * anything else turns the camera.
   */
  private listenForPointer() {
    const canvas = this.canvas;
    let down: [number, number] | null = null;
    // In the capture phase, so a press on a handle never reaches the camera controls.
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        down = [e.clientX, e.clientY];
        const g = this.grabAt(e);
        if (!g) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        this.startDrag(g);
        canvas.style.cursor = "grabbing";
      },
      { capture: true },
    );
    canvas.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const at = this.onPlane(e, this.drag.height);
        if (at) this.moveDrag(at);
        return;
      }
      if (e.buttons) return;
      const hover = this.grabAt(e);
      if (JSON.stringify(hover) !== JSON.stringify(this.hover)) this.invalidate();
      this.hover = hover;
      canvas.style.cursor = this.hover ? "grab" : "";
    });
    const release = (e: PointerEvent) => {
      if (this.drag) {
        this.endDrag();
        canvas.style.cursor = "grab";
        down = null;
        return;
      }
      if (e.type !== "pointerup" || !this.probeTool || !this.probesOn || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const at = this.onPlane(e, 0);
      const E = this.lesson.extent;
      if (!at || Math.abs(at.x) > E || Math.abs(at.y) > E) return;
      const probe = { x: at.x, y: at.y, curl: this.curlAt(at.x, at.y) };
      this.state.probes.push(probe);
      if (this.state.probes.length > MAX_PROBES) this.state.probes.shift();
      this.placeWheels();
      this.emit({ kind: "probe", ...probe });
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("pointerleave", () => {
      if (!this.drag && this.hover) {
        this.hover = null;
        this.invalidate();
      }
    });
  }

  /** Poses the handles for this frame: where they are, what they read, and how they breathe. Returns true while one is breathing. */
  private poseHandles(): boolean {
    const R = this.state.radius;
    const radiusOn = this.handlesOn.has("radius");
    this.knob.visible = this.knobArm.visible = radiusOn;
    this.knobArm.rotation.y = KNOB_ANGLE;
    this.knobArm.scale.x = R;
    this.knob.position.copy(V(R * Math.cos(KNOB_ANGLE), R * Math.sin(KNOB_ANGLE), 0.02));
    const value = fixed(R, 2);
    if (this.knobTag.dataset.value !== value) {
      this.knobTag.dataset.value = value;
      setTex(this.knobTag, `$R = ${value}$`);
    }
    this.walkerHalo.visible = this.handlesOn.has("walk");

    let breathing = false;
    const breath = (tool: FieldTool) => {
      const t = this.clock - (this.handleSince.get(tool) ?? -Infinity);
      if (t >= BREATHE_SECONDS || !this.handlesOn.has(tool)) return 0;
      breathing = true;
      return Math.sin((Math.PI * t) / (BREATHE_SECONDS / 2)) ** 2;
    };
    const held = (kind: Grab["kind"]) => this.drag?.kind === kind || (!this.drag && this.hover?.kind === kind);
    for (const [halo, tool, kind] of [[this.knobHalo, "radius", "radius"], [this.walkerHalo, "walk", "walker"]] as const) {
      const b = breath(tool);
      const on = held(kind) ? 1 : 0;
      halo.scale.setScalar(1 + 0.45 * b + 0.25 * on);
      (halo.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.25 * b + 0.2 * on;
    }
    this.wheels.forEach((w, i) => {
      const big = (this.drag?.kind === "wheel" && this.drag.index === i) || (!this.drag && this.hover?.kind === "wheel" && this.hover.index === i);
      w.obj.scale.setScalar(big ? 1.18 : 1);
      w.tag.visible = this.visible.has("wheels");
    });
    return breathing;
  }

  // ---------- the tutor's ink ----------

  /** Height of whatever is drawn at (x, y): the bowl where it shows, else the plane. Ink rests on it. */
  private surface(x: number, y: number) {
    return this.visible.has("solid") && x * x + y * y <= this.state.radius ** 2 ? this.height(x, y) : 0;
  }

  private penMaterial(color = C.pen, opacity = 1) {
    // Drawn over everything, like ink on the screen: a mark is never hidden behind the bowl.
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  }

  private ink(mark: Mark) {
    const obj = new THREE.Group();
    obj.renderOrder = 20;
    const mats: Ink["mats"] = [];
    const mat: PenMat = (color = C.pen, opacity = 1) => {
      const m = this.penMaterial(color, opacity);
      mats.push({ mat: m, base: opacity });
      return m;
    };
    let parts: InkParts;
    let label: HTMLElement | undefined;

    switch (mark.kind) {
      case "point": {
        const [x, y] = mark.at;
        const spot = V(x, y, this.surface(x, y) + 0.03);
        parts = { ...this.inkPoint(obj, mat, spot), at: () => spot };
        break;
      }
      case "vector": {
        const [x, y] = mark.at;
        const F = new THREE.Vector2(this.lesson.field.P(x, y), this.lesson.field.Q(x, y));
        const m = F.length();
        // The field lives on the plane, so its arrow is drawn there, under any bowl.
        const base = V(x, y, 0.03);
        if (m < this.fmax * 1e-3) {
          // No arrow to draw where the field vanishes: mark the spot instead.
          parts = { ...this.inkPoint(obj, mat, base), at: () => base };
          break;
        }
        // Same cube-root scale as the field's arrows, but longer, so it stands out among them.
        const L = 0.28 + 0.6 * Math.cbrt(m / this.fmax);
        const tip = V(x + (F.x / m) * L, y + (F.y / m) * L, 0.03);
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), mat());
        dot.rotation.x = -Math.PI / 2;
        dot.position.copy(base);
        obj.add(dot);
        parts = this.inkStroke(obj, mat, [base, tip]);
        break;
      }
      case "arrow":
        // Arrows are sketched on the plane, where x and y live, even under the bowl.
        parts = this.inkStroke(obj, mat, [V(...mark.from, 0.03), V(...mark.to, 0.03)]);
        break;
      case "trace": {
        const R = this.state.radius, a = (mark.from * Math.PI) / 180, b = (mark.to * Math.PI) / 180;
        const n = Math.max(8, Math.ceil(Math.abs(b - a) / 0.05));
        const pts = Array.from({ length: n + 1 }, (_, i) => {
          const t = a + ((b - a) * i) / n;
          return V(R * Math.cos(t), R * Math.sin(t), 0.03);
        });
        parts = this.inkStroke(obj, mat, pts);
        break;
      }
      case "label": {
        const [x, y, z] = mark.at;
        const el = document.createElement("div");
        el.className = "note ink";
        setTex(el, mark.text);
        el.hidden = true;
        const o = new CSS2DObject(el);
        o.position.copy(V(x, y, z ?? this.surface(x, y) + 0.05));
        o.center.set(0, 1);
        obj.add(o);
        label = el;
        parts = { draw: 0.3, still: 0.3, pose: () => 1, at: () => o.position };
        break;
      }
      case "wheel":
        parts = this.inkWheel(obj, mat, ...mark.at);
        break;
    }

    obj.traverse((o) => (o.renderOrder = Math.max(o.renderOrder, 20)));
    obj.visible = false;
    this.groups.ink.add(obj);
    const start = Math.max(this.clock, this.inkFree);
    this.inkFree = start + parts.draw;
    this.inks.push({ mark, obj, mats, label, start, ...parts });
    this.invalidate();
  }

  /** A ring that lands on the spot, then sends out a few slow ripples: "here". */
  private inkPoint(obj: THREE.Group, mat: PenMat, at: THREE.Vector3): Omit<InkParts, "at"> {
    const flat = (m: THREE.Mesh) => {
      m.rotation.x = -Math.PI / 2;
      m.position.copy(at);
      obj.add(m);
      return m;
    };
    const halo = flat(new THREE.Mesh(new THREE.RingGeometry(0.1, 0.175, 64), mat(C.paper, 0.85)));
    halo.renderOrder = 20;
    const ring = flat(new THREE.Mesh(new THREE.RingGeometry(0.118, 0.156, 64), mat()));
    ring.renderOrder = 21;
    const dot = flat(new THREE.Mesh(new THREE.CircleGeometry(0.032, 24), mat()));
    dot.renderOrder = 21;
    const rippleMat = this.penMaterial(C.pen, 0);
    const ripple = flat(new THREE.Mesh(new THREE.RingGeometry(0.13, 0.145, 64), rippleMat));
    ripple.renderOrder = 21;
    const land = 0.45;
    return {
      draw: land,
      // Three ripples after landing, then still: it should catch the eye, not hold it.
      still: land + 3 * 1.3,
      pose: (t: number) => {
        const k = easeOut(clamp01(t / land));
        const s = 1 + 1.3 * (1 - k);
        halo.scale.setScalar(s);
        ring.scale.setScalar(s);
        dot.scale.setScalar(k);
        const r = (t - land) / 1.3;
        const alive = r > 0 && r < 3;
        const f = alive ? r % 1 : 0;
        ripple.scale.setScalar(1 + 1.6 * easeOut(f));
        rippleMat.opacity = alive ? 0.55 * (1 - f) * this.inkAlpha : 0;
        return k;
      },
    };
  }

  /** A pen stroke along the points that draws itself in, tip first, and ends in an arrowhead. */
  private inkStroke(obj: THREE.Group, mat: PenMat, pts: THREE.Vector3[]): InkParts {
    const path = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const length = path.getLength();
    const head = Math.min(0.2, length * 0.4);
    // The shaft stops where the arrowhead begins, so it doesn't poke through the tip.
    const shaftEnd = 1 - (head * 0.8) / length;
    const n = Math.max(2, Math.ceil(length * 30));
    const shaftPts = Array.from({ length: n + 1 }, (_, i) => path.getPointAt((i / n) * shaftEnd));
    const shaft = new THREE.CatmullRomCurve3(shaftPts, false, "centripetal");
    const segs = Math.max(16, Math.ceil(length * 48));
    const radial = 8;
    const tubes = [
      new THREE.Mesh(new THREE.TubeGeometry(shaft, segs, 0.042, radial, false), mat(C.paper, 0.85)),
      new THREE.Mesh(new THREE.TubeGeometry(shaft, segs, 0.024, radial, false), mat()),
    ];
    tubes.forEach((t, i) => (t.renderOrder = 20 + i));
    obj.add(...tubes);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), mat());
    cap.position.copy(pts[0]!);
    cap.renderOrder = 21;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10), mat());
    tip.renderOrder = 22;
    const end = path.getPointAt(1);
    const dir = path.getTangentAt(1).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const cone = (r: number, h: number, m: THREE.Material, order: number) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 20), m);
      c.geometry.translate(0, -h / 2, 0); // tip at the origin, so it sits exactly on the end
      c.position.copy(end);
      c.quaternion.setFromUnitVectors(up, dir);
      c.renderOrder = order;
      return c;
    };
    const heads = [cone(head * 0.5, head * 1.25, mat(C.paper, 0.85), 20), cone(head * 0.38, head, mat(), 21)];
    obj.add(cap, tip, ...heads);

    // Roughly a hand's pace: short strokes are quick, a whole lap of C takes about two seconds.
    const draw = Math.min(2.2, 0.35 + length * 0.28);
    return {
      draw: draw + 0.15,
      still: draw + 0.15,
      at: () => (tip.visible ? tip.position : end),
      pose: (t: number) => {
        const p = easeInOut(clamp01(t / draw));
        const drawn = Math.floor(p * segs) * radial * 6;
        for (const tube of tubes) tube.geometry.setDrawRange(0, drawn);
        tip.visible = p < 1;
        tip.position.copy(shaft.getPointAt(Math.min(1, p)));
        const pop = easeOut(clamp01((t - draw) / 0.15));
        for (const h of heads) h.scale.setScalar(Math.max(1e-3, pop));
        return 1;
      },
    };
  }

  /** The tutor's own paddle wheel: it drops in and spins with the curl, in ink, so it never passes for the learner's. */
  private inkWheel(obj: THREE.Group, mat: PenMat, x: number, y: number): InkParts {
    const m = mat(C.pen, 0.92);
    const blade = new THREE.BoxGeometry(0.34, 0.07, 0.014);
    const wheel = new THREE.Group();
    const marker = new THREE.Mesh(blade, m);
    marker.scale.x = 0.5;
    marker.position.x = 0.085;
    const cross = new THREE.Mesh(blade, m);
    cross.rotation.y = Math.PI / 2;
    const back = new THREE.Mesh(blade, m);
    back.scale.x = 0.5;
    back.position.x = -0.085;
    wheel.add(marker, cross, back, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10), m));
    const rest = this.surface(x, y) + 0.05;
    wheel.position.copy(V(x, y, rest));
    obj.add(wheel);
    const omega = spinRate(this.curlAt(x, y));
    const drop = 0.5;
    return {
      draw: drop,
      still: Math.abs(omega) > 1e-6 ? Infinity : drop,
      at: () => wheel.position,
      pose: (t: number, dt: number) => {
        const k = clamp01(t / drop);
        // A small drop with a settle, like setting it down.
        wheel.position.y = rest + 0.5 * (1 - easeOut(k)) ** 2;
        wheel.rotation.y += omega * dt;
        return Math.min(1, k * 2);
      },
    };
  }

  private dropInk(ink: Ink) {
    ink.obj.removeFromParent();
    ink.label?.remove();
    ink.obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof CSS2DObject) o.element.remove();
    });
    for (const { mat } of ink.mats) mat.dispose();
  }

  /** Poses the tutor's ink for this frame. Returns true while any of it is still changing. */
  private drawInk(dt: number): boolean {
    let moving = false;
    this.inks = this.inks.filter((ink) => {
      const fade = ink.fadeFrom === undefined ? 1 : 1 - (this.clock - ink.fadeFrom) / FADE_SECONDS;
      if (fade <= 0) {
        this.dropInk(ink);
        moving = true;
        return false;
      }
      const t = this.clock - ink.start;
      // Waiting its turn, drawing, rippling or fading: the frame must be drawn.
      if (t < 0 || t <= ink.still || fade < 1) moving = true;
      if (t < 0) return true;
      ink.obj.visible = true;
      if (ink.label) {
        ink.label.hidden = false;
        ink.label.dataset.fading = ink.fadeFrom === undefined ? "" : "yes";
      }
      this.inkAlpha = fade;
      const alpha = ink.pose(t, dt) * fade;
      for (const { mat, base } of ink.mats) mat.opacity = base * alpha;
      return true;
    });
    return moving;
  }

  // ---------- per frame ----------

  /** Where to look and how far back to stand so the curl solid at the current radius fits. */
  private fit() {
    const size = (R: number) => Math.max(1.3 * R, this.height(R, 0));
    const R = this.state.radius, R0 = this.lesson.region.radius;
    return {
      target: new THREE.Vector3(0, 0.3 + Math.max(0, this.height(R, 0) - this.height(R0, 0)) * 0.45, 0),
      scale: Math.max(1, size(R) / size(R0)) ** 0.4,
    };
  }

  protected viewTarget() {
    return this.fit().target;
  }

  protected viewPosition(view: View) {
    const v = VIEWS[view];
    const { target, scale } = this.fit();
    return this.orbit(target, v.az, v.el, v.dist * scale);
  }

  protected tick(dt: number, glow: Map<FieldTarget, number>) {
    this.clock += dt;
    let moving = this.walking || this.glide !== null;
    for (const w of this.wheels) w.obj.rotation.y += w.omega * dt;

    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / GLIDE_SECONDS);
      this.radiusTo(g.from + (g.to - g.from) * easeInOut(g.t));
      if (g.t >= 1) {
        this.glide = null;
        this.emit({ kind: "radius", value: this.state.radius }, true);
      }
    }

    const R = this.state.radius, n = this.cum.length - 1;
    if (this.walking) {
      this.state.walk.progress = Math.min(1, this.state.walk.progress + dt / WALK_SECONDS);
      if (this.state.walk.progress >= 1) {
        this.walking = false;
        this.state.walk.laps += 1;
        this.walked = this.circulation;
        this.emit({ kind: "walk_done", circulation: this.circulation });
      }
    }
    const i = Math.min(n, Math.floor(this.state.walk.progress * n));
    if (this.walking) this.walked = this.cum[i]!;
    const t = (2 * Math.PI * i) / n;
    this.walker.position.copy(V(R * Math.cos(t), R * Math.sin(t), 0.1));

    const hi = new THREE.Color(C.pen);
    const rim = Math.max(glow.get("boundary") ?? 0, glow.get("rim") ?? 0);
    this.mat.edge.color.set(C.ink).lerp(hi, rim);
    this.mat.region.color.set(C.region).lerp(hi, (glow.get("region") ?? 0) * 0.45);
    this.mat.solid.emissive.copy(hi).multiplyScalar(0.3 * (glow.get("solid") ?? 0));
    const arrows = glow.get("arrows") ?? 0;
    this.mat.arrowIn.color.set(C.arrowIn).lerp(hi, arrows);
    this.mat.arrowOut.color.set(C.arrowOut).lerp(hi, arrows * 0.6);

    if (this.drawInk(dt)) moving = true;
    if (this.poseHandles()) moving = true;
    for (const [on, tag] of this.tags) this.placeTag(on, tag.obj);
    // Spinning paddle wheels keep the frame moving.
    if (this.groups.wheels.visible && this.wheels.some((w) => Math.abs(w.omega) > 1e-6)) moving = true;
    return moving;
  }
}

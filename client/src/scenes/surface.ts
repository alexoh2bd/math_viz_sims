import { CloudRain, Compass } from "lucide";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import * as THREE from "three";
import type { LessonOfKind, SceneAction, View } from "../../../shared/lesson.ts";
import {
  contourCrossings,
  gradient,
  inDomain,
  norm360,
  rainPath,
  slopeAt,
  straightWalk,
  summit,
  SURFACE_LAYERS,
  type SurfaceLayer,
  type SurfaceScene,
  type SurfaceState,
  type SurfaceTarget,
} from "../../../shared/scenes/surface.ts";
import { arrowHead, BaseScene, C, fbm, type LessonScene, matte, PEN, smoothstep, type ToolUI, V } from "./base.ts";
import { Particles } from "./particles.ts";

const COL = {
  sea: C.water,
  coast: 0x5b88b5,
  contour: C.muted,
  east: C.x,
  north: C.y,
  heading: C.ink,
  ahead: C.pos,
  gradient: C.z,
  plane: C.pos,
  rain: 0x4a90c8,
};

/** Ground colour by height, like a relief map: sand at the shore, greens up the slopes, rock and then pale stone at the top, blue-grey under the sea. */
function landColour(z: number, top: number): THREE.Color {
  const stops: [number, number][] = [
    [-0.6, 0x8fb3c4],
    [-0.05, 0xd9d2b4],
    [0, 0xeadfbb],
    [0.1, 0xe3dcb2],
    [0.24, 0xbfd39a],
    [0.46, 0x8fbb78],
    [0.66, 0x7fa06a],
    [0.84, 0xb7a487],
    [1, 0xf4f1ea],
  ];
  const t = z <= 0 ? z : z / top;
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i]!, [t0, c0] = stops[i - 1]!;
    if (t <= t1) return new THREE.Color(c0).lerp(new THREE.Color(c1), Math.max(0, (t - t0) / (t1 - t0)));
  }
  return new THREE.Color(stops.at(-1)![1]);
}

/**
 * Ground colour as it looks on a real island: wet sand under the shallows,
 * a beach, grass with darker patches of forest, scrub and bare rock where it is
 * high or steep, pale stone at the summit. Noise breaks it up the way ground is.
 */
function naturalColour(x: number, y: number, z: number, top: number, steep: number): THREE.Color {
  const n = fbm(x * 1.6, y * 1.6), fine = fbm(x * 4.5 + 7, y * 4.5);
  const t = z / top;
  const c = new THREE.Color();
  if (z < 0) return c.set(0xcabf94).lerp(new THREE.Color(0x5f8a86), Math.min(1, -z / 0.6));
  if (t < 0.07) return c.set(0xe4d4a2).lerp(new THREE.Color(0xd8c48e), fine);
  const grass = new THREE.Color(0x86ad55).lerp(new THREE.Color(0x5e8d3d), n);
  if (n > 0.5 && t > 0.1 && t < 0.72) grass.lerp(new THREE.Color(0x4a7436), smoothstep(0.5, 0.62, n) * 0.8);
  const rock = new THREE.Color(0x8f897c).lerp(new THREE.Color(0xb0aa9e), fine);
  c.set(0xd9c99a).lerp(grass, smoothstep(0.07, 0.13, t));
  c.lerp(new THREE.Color(0x8c8c62), smoothstep(0.55, 0.72, t) * 0.7);
  c.lerp(rock, Math.max(smoothstep(0.78, 0.92, t + 0.1 * (n - 0.5)), smoothstep(2.6, 3.6, steep) * 0.6));
  return c.lerp(new THREE.Color(0xd9d5cb), smoothstep(0.92, 0.99, t) * 0.7);
}

type Species = "pine" | "oak" | "rock";

/** Top shows the whole map; the others look at the hiker, from the south, so east is to the right. */
const VIEWS: Record<View, { az: number; el: number; k: number }> = {
  default: { az: 0.3, el: 0.78, k: 2.4 },
  top: { az: 0, el: 1.53, k: 2.0 },
  side: { az: 0, el: 0.16, k: 2.15 },
};

const RAIN_SECONDS = 2.2;
const MAX_TRAILS = 10;
/** Walks from the summit kept on the map, newest bold, older ones faint, to compare. */
const MAX_ROUTES = 4;
/** The slope ring around the hiker: how many slices it paints, and its radii. */
const RING_BINS = 72;
const RING = { inner: 0.28, outer: 0.42 };
/** How long the island takes to rise out of the sea when the lesson opens. */
const RISE_SECONDS = 1.3;
/** How close (in pixels) a press must be to the heading arrow's tip to grab it. */
const GRAB_PX = { mouse: 20, touch: 32 };
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** A surface z = f(x, y) as an island, with a hiker, slices, slopes, the gradient and rain. */
export class SurfaceScene3D extends BaseScene<SurfaceLayer, SurfaceTarget> implements LessonScene {
  readonly state: SurfaceState;
  private readonly s: SurfaceScene;
  private readonly top: number;
  private readonly seaFloor: number;
  private terrain!: THREE.Mesh;
  private hikerTool = false;
  private rainTool = false;
  private routeTool = false;
  private headingTool = false;
  private routes: THREE.Group[] = [];
  /** The headings the learner has swept through since the hiker last moved: those slices of the slope ring are painted. */
  private readonly swept = new Set<number>();
  private headingSlider: HTMLElement | null = null;
  private readonly tip = new THREE.Object3D();
  private readonly tipHalo: THREE.Mesh;
  private dragging = false;
  private hoverTip = false;
  private readonly streams: Particles;
  private seaMat!: THREE.ShaderMaterial;
  /** The ground's colours at each end of the dial, blended into the terrain as it turns. */
  private colours = { math: new Float32Array(0), world: new Float32Array(0) };
  /** Trees and rocks, which only the real island has. */
  private readonly nature = new THREE.Group();
  private readonly natureMats: THREE.Material[] = [];
  /** Surf along the shore. */
  private surf: THREE.Object3D | null = null;
  /** The hiker as a map pin (the maths: a point) and as a person (the place), swapped by the dial. */
  private pin = new THREE.Group();
  private person = new THREE.Group();
  /** Clouds and the rain falling from them, over the real island while the rain runs. */
  private readonly weather = new THREE.Group();
  private readonly cloudMat = matte({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.9 });
  private drops3: THREE.InstancedMesh | null = null;
  private dropPos = new Float32Array(0);
  private clouds: THREE.Group[] = [];
  private clock = 0;
  private risen = 0;
  private drops: { path: [number, number][]; t: number; ball: THREE.Mesh; trail: THREE.Group; driven: boolean }[] = [];
  private readonly mat = {
    land: matte({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92 }),
    earth: matte({ vertexColors: true, roughness: 0.95 }),
    waterWall: matte({ color: 0x7fb0d6, transparent: true, opacity: 0.5, depthWrite: false, roughness: 0.3, side: THREE.DoubleSide }),
    ring: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    route: new THREE.MeshBasicMaterial({ color: C.pos }),
    hiker: matte({ color: C.pos, roughness: 0.5 }),
    pinDot: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    east: new THREE.MeshBasicMaterial({ color: COL.east }),
    north: new THREE.MeshBasicMaterial({ color: COL.north }),
    eastSheet: new THREE.MeshBasicMaterial({ color: COL.east, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
    northSheet: new THREE.MeshBasicMaterial({ color: COL.north, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
    heading: new THREE.MeshBasicMaterial({ color: COL.heading }),
    gradient: new THREE.MeshBasicMaterial({ color: COL.gradient }),
    plane: matte({ color: COL.plane, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
    rain: matte({ color: COL.rain, roughness: 0.3 }),
  };

  constructor(host: HTMLElement, lesson: LessonOfKind<"surface">) {
    super(host, SURFACE_LAYERS);
    this.s = lesson.scene;
    this.state = { x: this.s.start.x, y: this.s.start.y, heading: norm360(this.s.start.heading), drops: 0 };
    let top = 0;
    let low = Infinity;
    this.sample((x, y) => {
      const z = this.s.f(x, y);
      top = Math.max(top, z);
      low = Math.min(low, z);
    }, 40);
    this.top = top;
    this.seaFloor = this.s.sea ? Math.max(low, -0.6) : low;

    this.controls.minDistance = 3;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.tipHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.15, 40),
      new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.tipHalo.rotation.x = -Math.PI / 2;
    this.tipHalo.renderOrder = 15;
    this.tipHalo.userData.noGlow = true;
    this.tip.add(this.tipHalo);
    this.scene.add(this.tip);

    this.buildTerrain();
    this.buildContours();
    this.buildSea();
    this.buildGround();
    this.buildAtHiker();
    // Rain running off the island all the time: the steepest way down, faster where it is steeper.
    const [dx0, dx1] = this.s.domain.x, [dy0, dy1] = this.s.domain.y;
    this.streams = new Particles(
      (x, y) => {
        const [fx, fy] = gradient(this.s, x, y);
        return [-fx, -fy];
      },
      {
        extent: Math.max(-dx0, dx1, -dy0, dy1),
        y: 0,
        count: 520,
        width: 0.013,
        trail: 6,
        sample: 0.03,
        speed: [0.2, 1.1],
        slow: 0x9cc3e3,
        fast: 0x1f5f9e,
        inside: (x, y) => inDomain(this.s, x, y) && this.s.f(x, y) > 0.15,
        alive: (x, y) => inDomain(this.s, x, y) && (!this.s.sea || this.s.f(x, y) > 0),
        height: (x, y) => this.h(x, y) + 0.035,
      },
    );
    this.groups.streams.add(this.streams.mesh);
    this.buildNature();
    this.buildWeather();
    this.enableShadows(4.6);
    this.terrain.receiveShadow = true;
    this.onClick((ray) => this.click(ray));
    this.listenForTip();
    this.startWorld(this.s.world?.start ?? 0);
    this.start();
  }

  // ---------- the lesson page's API ----------

  setTools(tools: ReadonlySet<string>) {
    this.hikerTool = tools.has("hiker");
    this.rainTool = tools.has("rain");
    this.routeTool = tools.has("route");
    this.headingTool = tools.has("heading");
    if (this.routeTool) {
      this.visible.add("route");
      this.applyVisibility();
    }
    this.setPicking(this.hikerTool || this.rainTool || this.routeTool);
    this.invalidate();
  }

  redrawsTools() {
    return false;
  }

  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (tools.has("heading")) {
      this.headingSlider = ui.slider("Heading θ", Compass, { min: 0, max: 359, step: 1, value: Math.round(this.state.heading) }, (v) => this.setHeading(v), (v) => `${v.toFixed(0)}°`);
      out.push(this.headingSlider);
    }
    if (tools.has("rain")) {
      const b = ui.button("Rain", CloudRain, () => this.dropRain(this.state.x, this.state.y));
      b.dataset.tip = "Click the island to drop rain anywhere";
      out.push(b);
    }
    return out;
  }

  readouts(on: ReadonlySet<string>): [string, string][] {
    const { x, y, heading } = this.state;
    const [fx, fy] = gradient(this.s, x, y);
    const n = (v: number) => v.toFixed(2).replace("-", "−");
    const items: [string, string][] = [];
    if (on.has("elevation")) items.push(["Hiker at", `(${n(x)}, ${n(y)})`], ["Height $f(x, y)$", n(this.s.f(x, y))]);
    if (on.has("east")) items.push(["Slope east, $f_x$", n(fx)]);
    if (on.has("north")) items.push(["Slope north, $f_y$", n(fy)]);
    if (on.has("heading")) items.push(["Heading $\\theta$", `${heading.toFixed(0)}°`], ["Slope ahead, $D_{\\mathbf u} f$", n(slopeAt(this.s, x, y, heading))]);
    if (on.has("gradient")) items.push(["$\\nabla f$", `(${n(fx)}, ${n(fy)})`], ["$|\\nabla f|$", n(Math.hypot(fx, fy))]);
    return items;
  }

  describe(): string {
    const { x, y, heading } = this.state;
    const [fx, fy] = gradient(this.s, x, y);
    return [
      `hiker at (${x.toFixed(2)}, ${y.toFixed(2)}), height ${this.s.f(x, y).toFixed(2)}`,
      `slopes there: east (f_x) ${fx.toFixed(2)}, north (f_y) ${fy.toFixed(2)}`,
      `heading θ = ${heading.toFixed(0)}°, slope ahead ${slopeAt(this.s, x, y, heading).toFixed(2)}`,
      `visible: ${[...this.visible].join(", ")}`,
      `raindrops dropped: ${this.state.drops}`,
    ].join("\n");
  }

  protected applyOwn(a: SceneAction) {
    if (a.type === "setPoint") this.setPoint(a.x, a.y);
    else if (a.type === "setHeading") this.setHeading(a.degrees);
    else if (a.type === "rain") this.dropRain(a.x, a.y);
  }

  setPoint(x: number, y: number) {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    this.state.x = Math.min(x1, Math.max(x0, x));
    this.state.y = Math.min(y1, Math.max(y0, y));
    this.swept.clear();
    this.buildAtHiker();
    this.emit({ kind: "move", x: this.state.x, y: this.state.y, z: this.s.f(this.state.x, this.state.y) });
  }

  setHeading(degrees: number) {
    const from = this.state.heading, to = norm360(degrees);
    // Paint the ring's slices between the old heading and the new, the short way round.
    const turn = ((to - from + 540) % 360) - 180;
    const steps = Math.max(1, Math.ceil(Math.abs(turn) / (360 / RING_BINS / 2)));
    for (let k = 0; k <= steps; k++) this.swept.add(Math.floor(norm360(from + (turn * k) / steps) / (360 / RING_BINS)) % RING_BINS);
    this.state.heading = to;
    this.buildHeading();
    this.syncHeadingSlider();
    this.emit({ kind: "heading", degrees: this.state.heading, slope: slopeAt(this.s, this.state.x, this.state.y, this.state.heading) });
  }

  dropRain(x: number, y: number) {
    if (!inDomain(this.s, x, y)) return;
    this.visible.add("rain");
    this.applyVisibility();
    const path = rainPath(this.s, x, y);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), this.mat.rain);
    const trail = new THREE.Group();
    this.groups.rain.add(ball, trail);
    this.drops.push({ path, t: 0, ball, trail, driven: this.driving > 0 });
    while (this.drops.length > MAX_TRAILS) {
      const old = this.drops.shift()!;
      old.ball.removeFromParent();
      BaseScene.clear(old.trail);
      old.trail.removeFromParent();
    }
    this.state.drops += 1;
  }

  // ---------- building ----------

  private h(x: number, y: number) {
    return Math.max(this.seaFloor, this.s.f(x, y));
  }

  /** A point on the ground, lifted a little so lines drawn on it show. */
  private on(x: number, y: number, lift = 0.015) {
    return V(x, y, this.h(x, y) + lift);
  }

  private sample(fn: (x: number, y: number) => void, n: number) {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) fn(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n);
  }

  /** The island's centre and half-widths: with a sea, the land is an ellipse, so the sea floor has no square corners. */
  private get oval() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 };
  }

  protected supportsWorld() {
    return true;
  }

  /** Trees on the grass and boulders on the high rock, placed where the real island's colours put forest and stone. */
  private natureSpots: { kind: Species; x: number; y: number; z: number; s: number; r: number }[] = [];
  private readonly species = new Map<Species, THREE.InstancedMesh[]>();

  private buildNature() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 5000 && this.natureSpots.length < 700; k++) {
      const x = x0 + (x1 - x0) * rand(), y = y0 + (y1 - y0) * rand();
      if (!inDomain(this.s, x, y)) continue;
      const z = this.s.f(x, y), t = z / this.top;
      if (z <= 0.15) continue;
      const [fx, fy] = gradient(this.s, x, y);
      const n = fbm(x * 1.6, y * 1.6), steep = Math.hypot(fx, fy);
      // Keep the hiker's own patch clear, so the person is never lost in a wood.
      if (Math.hypot(x - this.s.start.x, y - this.s.start.y) < 0.35) continue;
      // Broadleaf woods low down, pines higher up, the two mixing in between.
      const kind: Species = t + 0.15 * (rand() - 0.5) < 0.38 ? "oak" : "pine";
      if (n > 0.5 && t > 0.1 && t < 0.72 && steep < 3.4 && rand() < 0.75) this.natureSpots.push({ kind, x, y, z, s: 0.75 + 0.5 * rand(), r: rand() * 6.3 });
      else if (t > 0.12 && t < 0.62 && rand() < 0.07) this.natureSpots.push({ kind, x, y, z, s: 0.6 + 0.4 * rand(), r: rand() * 6.3 });
      else if ((t > 0.74 || steep > 3.2) && rand() < 0.16) this.natureSpots.push({ kind: "rock", x, y, z, s: 0.5 + 0.8 * rand(), r: rand() * 6.3 });
    }
    const count = (k: Species) => this.natureSpots.filter((p) => p.kind === k).length;
    const part = (geo: THREE.BufferGeometry, color: number, n: number, flat = true) => {
      const m = new THREE.InstancedMesh(geo, matte({ color: 0xffffff, roughness: 0.92, flatShading: flat }), n);
      // Each one its own shade, the way no two trees are the same green.
      const base = new THREE.Color(color), c = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
      base.getHSL(hsl);
      for (let i = 0; i < n; i++) m.setColorAt(i, c.setHSL(hsl.h + 0.03 * (Math.random() - 0.5), hsl.s * (0.85 + 0.3 * Math.random()), hsl.l * (0.8 + 0.4 * Math.random())));
      return m;
    };
    const trunk = () => new THREE.CylinderGeometry(0.011, 0.016, 0.09, 5).translate(0, 0.045, 0);
    const pines = count("pine"), oaks = count("oak"), rocks = count("rock");
    this.species.set("pine", [
      part(new THREE.ConeGeometry(0.075, 0.17, 7).translate(0, 0.14, 0), 0x2c5a34, pines),
      part(new THREE.ConeGeometry(0.06, 0.15, 7).translate(0, 0.22, 0), 0x356b3a, pines),
      part(new THREE.ConeGeometry(0.04, 0.11, 7).translate(0, 0.3, 0), 0x3f7a40, pines),
      part(trunk(), 0x6b4a2f, pines),
    ]);
    this.species.set("oak", [
      part(new THREE.IcosahedronGeometry(0.075, 0).translate(0, 0.15, 0), 0x5f8f3a, oaks),
      part(new THREE.IcosahedronGeometry(0.055, 0).translate(0.04, 0.2, 0.02), 0x6f9e42, oaks),
      part(new THREE.IcosahedronGeometry(0.05, 0).translate(-0.04, 0.19, -0.02), 0x4f7f33, oaks),
      part(trunk(), 0x6b4a2f, oaks),
    ]);
    this.species.set("rock", [part(new THREE.DodecahedronGeometry(0.05, 0).scale(1, 0.62, 0.85), 0x8d877b, rocks)]);
    for (const parts of this.species.values()) for (const m of parts) {
      m.userData.noGlow = true;
      m.castShadow = true;
      m.receiveShadow = true;
      this.nature.add(m);
    }
    this.groups.terrain.add(this.nature);
  }

  /** Grows the trees and rocks in with the dial: none at the Math end, full size at the World end. */
  private growNature(t: number) {
    const g = smoothstep(0.15, 0.85, t);
    this.nature.visible = g > 0.001;
    if (!this.nature.visible) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const next = new Map<Species, number>();
    for (const p of this.natureSpots) {
      q.setFromAxisAngle(up, p.r);
      const k = Math.max(0.001, g * p.s);
      m.compose(V(p.x, p.y, p.z - 0.01), q, new THREE.Vector3(k, k, k));
      const i = next.get(p.kind) ?? 0;
      for (const tm of this.species.get(p.kind)!) tm.setMatrixAt(i, m);
      next.set(p.kind, i + 1);
    }
    for (const tm of [...this.species.values()].flat()) {
      tm.instanceMatrix.needsUpdate = true;
      tm.computeBoundingSphere();
    }
  }

  /** A walker in a coral jacket with a backpack, built facing east (+x); turned to the heading. */
  private buildPerson() {
    const g = new THREE.Group();
    const jacket = matte({ color: C.pos, roughness: 0.6 });
    const dark = matte({ color: 0x3a3a44, roughness: 0.8 });
    const skin = matte({ color: 0xe0b48e, roughness: 0.7 });
    const pack = matte({ color: 0x2f5f8a, roughness: 0.7 });
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.014, 0.12, 8).translate(0, 0.06, 0), dark);
      leg.position.z = side * 0.022;
      leg.rotation.z = side * 0.18;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.011, 0.1, 8).translate(0, -0.05, 0), jacket);
      arm.position.set(0, 0.215, side * 0.05);
      arm.rotation.z = -side * 0.35;
      g.add(leg, arm);
    }
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.07, 4, 12), jacket);
    body.position.y = 0.17;
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.08, 0.065), pack);
    bag.position.set(-0.045, 0.18, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), skin);
    head.position.y = 0.265;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.034, 0.018, 14), pack);
    hat.position.y = 0.29;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.24, 5), dark);
    stick.position.set(0.05, 0.11, 0.07);
    stick.rotation.z = -0.3;
    g.add(body, bag, head, hat, stick);
    // Larger than life, like a figure on a model railway, so it reads at the scale of the island.
    const big = new THREE.Group();
    g.scale.setScalar(1.6);
    big.add(g);
    return big;
  }

  /** The hiker as a pin or as a person, crossing over at the middle of the dial. */
  private poseWorld() {
    const k = smoothstep(0.35, 0.65, this.worldT);
    this.pin.scale.setScalar(Math.max(0.001, 1 - k));
    this.person.scale.setScalar(Math.max(0.001, k));
    this.pin.visible = k < 0.999;
    this.person.visible = k > 0.001;
  }

  /** Clouds over the island and rain falling from them, when the rain is running on the real island. */
  private buildWeather() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const H = this.top + 0.75;
    const spots: [number, number, number][] = [[x0 * 0.6, y1 * 0.6, 0.75], [x1 * 0.62, y1 * 0.05, 0.6]];
    let seed = 3;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [cx, cy, s] of spots) {
      const c = new THREE.Group();
      for (let i = 0; i < 7; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.22 + 0.14 * rand(), 16, 12), this.cloudMat);
        b.position.set((i - 3) * 0.17 + 0.05 * rand(), 0.06 * Math.sin(i * 1.7) + (i % 3 === 1 ? 0.1 : 0), 0.18 * (rand() - 0.5));
        b.scale.y = 0.62;
        b.castShadow = true;
        c.add(b);
      }
      c.scale.setScalar(s);
      c.position.copy(V(cx, cy, H));
      c.userData = { cx, cy, s };
      this.clouds.push(c);
      this.weather.add(c);
    }
    const n = 360;
    this.drops3 = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.11, 4),
      new THREE.MeshBasicMaterial({ color: 0x6f9fc8, transparent: true, opacity: 0.55, depthWrite: false }),
      n,
    );
    this.drops3.frustumCulled = false;
    this.dropPos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.respawnDrop(i, true);
    this.weather.add(this.drops3);
    this.weather.traverse((o) => (o.userData.noGlow = true));
    this.weather.visible = false;
    this.groups.streams.add(this.weather);
  }

  private respawnDrop(i: number, anywhere = false) {
    const c = this.clouds[i % this.clouds.length]!;
    const { cx, cy, s } = c.userData as { cx: number; cy: number; s: number };
    const x = c.position.x + (Math.random() - 0.5) * 1.1 * s, y = -c.position.z + (Math.random() - 0.5) * 0.35 * s;
    const ground = inDomain(this.s, x, y) ? this.h(x, y) : 0;
    const H = c.position.y - 0.05;
    this.dropPos[3 * i] = x;
    this.dropPos[3 * i + 1] = anywhere ? ground + Math.random() * (H - ground) : H;
    this.dropPos[3 * i + 2] = y;
    void cx; void cy;
  }

  private rainFalls(dt: number) {
    const k = smoothstep(0.4, 0.9, this.worldT);
    this.weather.visible = k > 0.01;
    if (!this.weather.visible) return false;
    this.cloudMat.opacity = 0.85 * k;
    (this.drops3!.material as THREE.MeshBasicMaterial).opacity = 0.55 * k;
    for (const c of this.clouds) {
      const { cx, cy } = c.userData as { cx: number; cy: number };
      const p = V(cx + 0.25 * Math.sin(this.clock * 0.08 + cx), cy, this.top + 0.75);
      c.position.set(p.x, p.y + 0.03 * Math.sin(this.clock * 0.5 + cy), p.z);
    }
    const m = new THREE.Matrix4();
    const n = this.dropPos.length / 3;
    for (let i = 0; i < n; i++) {
      const x = this.dropPos[3 * i]!, y = this.dropPos[3 * i + 2]!;
      this.dropPos[3 * i + 1]! -= dt * 2.6;
      const ground = inDomain(this.s, x, y) ? this.h(x, y) : 0;
      if (this.dropPos[3 * i + 1]! < ground) this.respawnDrop(i);
      m.makeTranslation(this.dropPos[3 * i]!, this.dropPos[3 * i + 1]!, -this.dropPos[3 * i + 2]!);
      this.drops3!.setMatrixAt(i, m);
    }
    this.drops3!.instanceMatrix.needsUpdate = true;
    return true;
  }

  protected onWorld(t: number) {
    // The ground: map colours at the Math end, the real island's at the World end.
    const geo = this.terrain.geometry;
    const col = geo.getAttribute("color") as THREE.BufferAttribute;
    const a = col.array as Float32Array, { math, world } = this.colours;
    if (math.length === a.length && world.length === a.length) {
      for (let i = 0; i < a.length; i++) a[i] = math[i]! + (world[i]! - math[i]!) * t;
      col.needsUpdate = true;
    }
    // Contours are the map's ink: they fade back on the real island, but never quite vanish.
    this.contourLines?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || Array.isArray(m)) return;
      m.userData.baseOpacity ??= m.opacity;
      m.opacity = (m.userData.baseOpacity as number) * (1 - 0.8 * t);
      m.transparent = true;
    });
    if (this.surf) ((this.surf as THREE.Mesh).material as THREE.Material).opacity = 0.85 * smoothstep(0.3, 1, t);
    if (this.seaMat) (this.seaMat.uniforms.uColor!.value as THREE.Color).set(COL.sea).lerp(new THREE.Color(0x1d86ad), t);
    this.mat.waterWall.color.set(0x7fb0d6).lerp(new THREE.Color(0x2c7fa6), t);
    this.mat.waterWall.opacity = 0.5 + 0.25 * t;
    this.growNature(t);
    this.poseWorld();
  }

  private buildTerrain() {
    let at: (a: number, b: number) => [number, number];
    let na = 160, nb = 130;
    if (this.s.sea) {
      // Rings out from the middle: a round sea floor rather than a square one.
      const { cx, cy, rx, ry } = this.oval;
      at = (a, b) => [cx + rx * a * Math.cos(2 * Math.PI * b), cy + ry * a * Math.sin(2 * Math.PI * b)];
      na = 90;
      nb = 220;
    } else {
      const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
      at = (a, b) => [x0 + (x1 - x0) * a, y0 + (y1 - y0) * b];
    }
    const geo = BaseScene.grid((a, b) => {
      const [x, y] = at(a, b);
      return V(x, y, this.h(x, y));
    }, na, nb, (a, b) => {
      const [x, y] = at(a, b);
      return landColour(this.h(x, y), this.top);
    });
    this.colours.math = Float32Array.from(geo.getAttribute("color").array);
    const world: number[] = [];
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const [x, y] = at(i / na, j / nb);
      const [fx, fy] = gradient(this.s, x, y);
      const c = naturalColour(x, y, this.h(x, y), this.top, Math.hypot(fx, fy));
      world.push(c.r, c.g, c.b);
    }
    this.colours.world = Float32Array.from(world);
    this.terrain = new THREE.Mesh(geo, this.mat.land);
    this.groups.terrain.add(this.terrain);
  }

  /** Contour lines by marching squares, drawn on the ground as fine lines; the coast a little heavier. */
  private buildContours() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const nx = 200, ny = 160;
    const X = (i: number) => x0 + ((x1 - x0) * i) / nx, Y = (j: number) => y0 + ((y1 - y0) * j) / ny;
    const F: number[][] = [];
    for (let i = 0; i <= nx; i++) F.push(Array.from({ length: ny + 1 }, (_, j) => this.s.f(X(i), Y(j))));
    const levels = [...this.s.contours, ...(this.s.sea ? [0] : [])];
    const lines: THREE.Vector3[] = [];
    for (const c of levels) {
      const pts: THREE.Vector3[] = c === 0 ? [] : lines;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const corners: [number, number, number][] = [
          [X(i), Y(j), F[i]![j]!], [X(i + 1), Y(j), F[i + 1]![j]!], [X(i + 1), Y(j + 1), F[i + 1]![j + 1]!], [X(i), Y(j + 1), F[i]![j + 1]!],
        ];
        const cross: [number, number][] = [];
        for (let k = 0; k < 4; k++) {
          const [ax, ay, av] = corners[k]!, [bx, by, bv] = corners[(k + 1) % 4]!;
          if ((av - c) * (bv - c) < 0) {
            const t = (c - av) / (bv - av);
            cross.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
          }
        }
        for (let k = 0; k + 1 < cross.length; k += 2) pts.push(V(cross[k]![0], cross[k]![1], c + 0.012), V(cross[k + 1]![0], cross[k + 1]![1], c + 0.012));
      }
      if (c === 0) {
        this.groups.sea.add(this.segments(pts, { color: COL.coast, width: PEN.line, opacity: 0.9 }));
        this.surf = this.segments(pts, { color: 0xffffff, width: 6, opacity: 0 });
        this.groups.sea.add(this.surf);
      }
      // Label the whole-number contours where they cross the positive x axis.
      if (c !== 0 && Number.isInteger(c)) {
        let lx = NaN;
        for (let i = 0; i < nx; i++) {
          const a = this.s.f(X(i), 0), b = this.s.f(X(i + 1), 0);
          if (X(i) >= 0 && (a - c) * (b - c) <= 0) {
            lx = X(i) + ((c - a) / (b - a)) * (X(i + 1) - X(i));
            break;
          }
        }
        if (Number.isFinite(lx)) this.label(V(lx, -0.14, c + 0.05), String(c), this.groups.contours, "contour-label");
      }
    }
    // Every whole-number contour is an index line, drawn heavier, as on a survey map.
    const index: THREE.Vector3[] = [], minor: THREE.Vector3[] = [];
    for (let k = 0; k < lines.length; k += 2) (Number.isInteger(Math.round((lines[k]!.y - 0.012) * 1000) / 1000) ? index : minor).push(lines[k]!, lines[k + 1]!);
    this.contourLines = new THREE.Group();
    this.contourLines.add(this.segments(minor, { color: COL.contour, width: PEN.hair, opacity: 0.5 }), this.segments(index, { color: 0x4d4b45, width: PEN.fine, opacity: 0.75 }));
    this.groups.contours.add(this.contourLines);
  }
  private contourLines!: THREE.Group;

  /**
   * The island as a block cut from the world, like a museum relief: the sea a
   * glassy oval that shimmers, and round the edge a wall showing the water's
   * depth over the earth beneath.
   */
  private buildSea() {
    if (!this.s.sea) return;
    const { cx, cy, rx, ry } = this.oval;
    const n = 220, base = this.seaFloor - 0.32;
    const rim = (b: number) => {
      const x = cx + rx * Math.cos(2 * Math.PI * b), y = cy + ry * Math.sin(2 * Math.PI * b);
      return { x, y, top: this.h(x, y) };
    };
    // The earth wall, banded: darker below, the colour of the ground at its top edge.
    const earth = BaseScene.grid((a, b) => {
      const p = rim(a);
      return V(p.x, p.y, base + (p.top - base) * b);
    }, n, 1, (a, b) => {
      const p = rim(a);
      return b < 0.5 ? new THREE.Color(0x8b7a62) : landColour(p.top, this.top).multiplyScalar(0.92);
    });
    this.groups.sea.add(new THREE.Mesh(earth, this.mat.earth));
    const water = BaseScene.grid((a, b) => {
      const p = rim(a);
      return V(p.x, p.y, Math.min(0, p.top) + (0 - Math.min(0, p.top)) * b);
    }, n, 1);
    const wall = new THREE.Mesh(water, this.mat.waterWall);
    wall.renderOrder = 1;
    this.groups.sea.add(wall);
    // The sea's surface: an oval of water with slow glints moving over it.
    this.seaMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(COL.sea) } },
      vertexShader: "varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform float uTime; uniform vec3 uColor; varying vec2 vP;
        void main() {
          float w = sin(vP.x * 5.0 + uTime * 0.9) * sin(vP.y * 6.5 - uTime * 0.7) + 0.6 * sin((vP.x + vP.y) * 9.0 + uTime * 1.3);
          float glint = smoothstep(1.05, 1.5, w);
          vec3 col = mix(uColor, vec3(1.0), 0.12 + 0.35 * glint);
          gl_FragColor = vec4(col, 0.66 + 0.2 * glint);
          #include <colorspace_fragment>
        }`,
    });
    const sea = new THREE.Mesh(new THREE.CircleGeometry(1, 128), this.seaMat);
    sea.scale.set(rx, ry, 1);
    sea.rotation.x = -Math.PI / 2;
    sea.position.copy(V(cx, cy, 0));
    sea.renderOrder = 1;
    this.groups.sea.add(sea);
    this.contactShadow(cx, cy, rx * 1.18, ry * 1.22, base, 0.22, this.groups.ground);
  }

  private buildGround() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    this.drawFloor({
      extent: Math.max(-x0, x1),
      extentY: Math.max(-y0, y1),
      z: this.s.sea ? this.seaFloor - 0.32 : this.seaFloor,
      grid: !this.s.sea,
      // North's label would sit behind the island; a compass at the front corner says it instead.
      axes: { x: "$x$ east", y: "" },
    });
    if (this.s.sea) {
      const { cx, cy, rx, ry } = this.oval;
      const z = this.seaFloor - 0.32, at = { x: cx - rx * 0.95, y: cy - ry * 1.05 };
      const a = V(at.x, at.y - 0.3, z), b = V(at.x, at.y + 0.3, z);
      this.groups.ground.add(this.segments([a, b, b, V(at.x - 0.09, at.y + 0.19, z), b, V(at.x + 0.09, at.y + 0.19, z)], { color: C.ink, width: PEN.line }));
      this.label(V(at.x, at.y + 0.52, z), "N", this.groups.ground, "axis-label compass");
    }
  }

  /** Everything drawn at the hiker: the hiker, the slices east and north, the heading, the gradient, the tangent plane. */
  private buildAtHiker() {
    for (const g of ["hiker", "east", "north", "gradient", "plane"] as const) BaseScene.clear(this.groups[g]);
    const { x, y } = this.state;
    const z = this.s.f(x, y);
    const [fx, fy] = gradient(this.s, x, y);

    // The hiker: a map pin standing on the ground (the maths: a point), with a soft shadow at its foot.
    const pin = new THREE.Group();
    this.pin = pin;
    const R = 0.075, H = 0.3;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(R * 0.86, H - R, 24, 1, true).rotateX(Math.PI), this.mat.hiker);
    cone.position.y = (H - R) / 2;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 18), this.mat.hiker);
    bulb.position.y = H - R * 0.55;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(R * 0.36, 16, 10), this.mat.pinDot);
    dot.position.set(0, H - R * 0.55, R * 0.72);
    dot.userData.noGlow = true;
    dot.lookAt(new THREE.Vector3(0, dot.position.y, 1));
    pin.add(cone, bulb, dot);
    pin.position.copy(V(x, y, Math.max(z, this.seaFloor)));
    // Face the dot at the default camera, from the south-east.
    pin.rotation.y = 0.3;
    this.groups.hiker.add(pin);
    // ...and as a person with a backpack, at the World end of the dial, facing the heading.
    this.person = this.buildPerson();
    this.person.position.copy(pin.position);
    this.person.traverse((o) => (o.castShadow = true));
    pin.traverse((o) => (o.castShadow = true));
    this.groups.hiker.add(this.person);
    const you = this.label(pin.position.clone().add(new THREE.Vector3(0, 0.42, 0)), "", this.groups.hiker, "scene-tag hiker");
    this.dualTag(you.element, "you", `$(${x.toFixed(1)}, ${y.toFixed(1)})$`);
    this.poseWorld();
    this.contactShadow(x, y, 0.11, 0.11, Math.max(z, this.seaFloor) + 0.012, 0.32, this.groups.hiker);

    this.buildSlice("east", (t) => [t, y], this.s.domain.x, fx, [1, 0], COL.east, this.mat.eastSheet, "$f_x$");
    this.buildSlice("north", (t) => [x, t], this.s.domain.y, fy, [0, 1], COL.north, this.mat.northSheet, "$f_y$");

    // The gradient: an arrow over the ground pointing the steepest way up; from above it is ∇f itself.
    const m = Math.hypot(fx, fy);
    const len = Math.min(1.4, 0.45 * m);
    if (len > 1e-3) {
      const tip = this.drapedArrow(this.groups.gradient, x, y, fx / m, fy / m, len, this.mat.gradient, 0.018);
      const t = this.label(tip.add(new THREE.Vector3(0, 0.18, 0)), "", this.groups.gradient, "scene-tag grad");
      this.dualTag(t.element, "steepest way up", "$\\nabla f$");
    }

    // The tangent plane: a square patch, z = f + f_x dx + f_y dy, with a crisp edge.
    const P = 0.8;
    const corner = (a: number, b: number) => {
      const dx = (a - 0.5) * 2 * P, dy = (b - 0.5) * 2 * P;
      return V(x + dx, y + dy, z + fx * dx + fy * dy);
    };
    this.groups.plane.add(new THREE.Mesh(BaseScene.grid(corner, 2, 2), this.mat.plane));
    this.groups.plane.add(this.polyline([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], { color: C.posInk, width: PEN.fine, opacity: 0.7, closed: true }));

    this.buildHeading();
  }

  /** A vertical slice through the hiker along one axis: the sheet, the curve on the ground, and the slope line. */
  private buildSlice(layer: "east" | "north", point: (t: number) => [number, number], range: [number, number], slope: number, dir: [number, number], color: number, sheetMat: THREE.Material, tag: string) {
    const g = this.groups[layer];
    const curve: THREE.Vector3[] = [];
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const [px, py] = point(range[0] + ((range[1] - range[0]) * i) / n);
      if (this.s.f(px, py) > this.seaFloor) curve.push(this.on(px, py, 0.02));
    }
    if (curve.length > 1) g.add(this.polyline(curve, { color, width: PEN.line }));
    const sheet = BaseScene.grid((a, b) => {
      const [px, py] = point(range[0] + (range[1] - range[0]) * a);
      return V(px, py, this.seaFloor + (this.top + 0.3 - this.seaFloor) * b);
    }, 1, 1);
    g.add(new THREE.Mesh(sheet, sheetMat));
    // The slope line: tangent to the slice at the hiker.
    const { x, y } = this.state, z = this.s.f(x, y), L = 0.75;
    const a = V(x - dir[0] * L, y - dir[1] * L, z - slope * L), b = V(x + dir[0] * L, y + dir[1] * L, z + slope * L);
    g.add(this.segments([a, b], { color, width: PEN.bold }));
    const o = this.label(b.clone().add(new THREE.Vector3(0, 0.12, 0)), "", g, `scene-tag ${layer}`);
    this.dualTag(o.element, layer === "east" ? "slope walking east" : "slope walking north", tag);
  }

  /** The heading: a compass arrow at the hiker, the path ahead along the ground, and its slope line. */
  private buildHeading() {
    const g = this.groups.heading;
    BaseScene.clear(g);
    const { x, y, heading } = this.state;
    const z = this.s.f(x, y);
    const t = (heading * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t);
    const slope = slopeAt(this.s, x, y, heading);
    const tipAt = this.drapedArrow(g, x, y, ux, uy, 0.7, this.mat.heading, 0.014);
    this.tip.position.copy(tipAt);
    this.person.rotation.y = t;
    const facing = this.label(tipAt.clone().add(new THREE.Vector3(0, 0.16, 0)), "", g, "scene-tag heading");
    this.dualTag(facing.element, "the way you face", "$\\mathbf u$");
    this.buildSlopeRing(g);
    const path: THREE.Vector3[] = [];
    for (let k = 0; k <= 80; k++) {
      const s = (k / 80) * 4;
      const px = x + ux * s, py = y + uy * s;
      if (!inDomain(this.s, px, py) || this.s.f(px, py) < this.seaFloor) break;
      path.push(this.on(px, py, 0.025));
    }
    if (path.length > 1) g.add(this.polyline(path, { color: COL.heading, width: PEN.fine, dashed: true, opacity: 0.8 }));
    const L = 0.75;
    g.add(this.segments([V(x - ux * L, y - uy * L, z - slope * L), V(x + ux * L, y + uy * L, z + slope * L)], { color: COL.ahead, width: PEN.bold }));
  }

  /**
   * A ring on the ground round the hiker, coloured by the slope you would walk
   * at in each direction: coral uphill, teal downhill, pale where it is level.
   * Only the directions the learner has turned through are painted, so the
   * ring fills in as they explore.
   */
  private buildSlopeRing(g: THREE.Group) {
    const { x, y } = this.state;
    const [fx, fy] = gradient(this.s, x, y);
    const m = Math.hypot(fx, fy) || 1;
    const per = 4, n = RING_BINS * per;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const up = new THREE.Color(C.pos), down = new THREE.Color(0x2f9e8f), level = new THREE.Color(0xf3efe8), c = new THREE.Color();
    for (let i = 0; i <= n; i++) {
      const deg = (360 * i) / n, t = (deg * Math.PI) / 180;
      const k = (fx * Math.cos(t) + fy * Math.sin(t)) / m;
      const bin = Math.floor(deg / (360 / RING_BINS)) % RING_BINS;
      const painted = this.swept.has(bin);
      c.copy(level).lerp(k >= 0 ? up : down, Math.abs(k) ** 0.8);
      const a = painted ? 0.95 : 0.5;
      if (!painted) c.set(0xffffff);
      for (const r of [RING.inner, RING.outer]) {
        const p = this.on(x + r * Math.cos(t), y + r * Math.sin(t), 0.04);
        pos.push(p.x, p.y, p.z);
        col.push(c.r, c.g, c.b, a);
      }
      if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    const ring = new THREE.Mesh(geo, this.mat.ring);
    ring.renderOrder = 4;
    ring.userData.noGlow = true;
    g.add(ring);
  }

  /** Moves the Heading slider to the heading, unless the learner is holding it. */
  private syncHeadingSlider() {
    const input = this.headingSlider?.querySelector("input");
    if (!input || document.activeElement === input) return;
    input.value = String(Math.round(this.state.heading));
    const out = this.headingSlider!.querySelector("output");
    if (out) out.textContent = `${this.state.heading.toFixed(0)}°`;
  }

  /** A straight walk from the summit towards where the learner clicked, down to the sea, with a dot wherever it crosses a contour. */
  private drawRoute(x: number, y: number) {
    const top = summit(this.s);
    if (Math.hypot(x - top.x, y - top.y) < 0.05) return;
    const degrees = norm360((Math.atan2(y - top.y, x - top.x) * 180) / Math.PI);
    const walk = straightWalk(this.s, top.x, top.y, degrees);
    const g = new THREE.Group();
    const pts = walk.path.filter((_, k) => k % 4 === 0 || k === walk.path.length - 1).map(([a, b]) => this.on(a, b, 0.04));
    g.add(this.polyline(pts, { color: C.pos, width: PEN.bold + 0.6 }));
    const dot = new THREE.SphereGeometry(0.038, 14, 10);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    // The coral rim writes no depth, so the white dot inside it still draws over it.
    const ringMat = new THREE.MeshBasicMaterial({ color: C.posInk, depthWrite: false });
    for (let k = 1; k < walk.path.length; k++) {
      const a = this.s.f(...walk.path[k - 1]!), b = this.s.f(...walk.path[k]!);
      for (const c of this.s.contours) {
        if ((a - c) * (b - c) >= 0) continue;
        const p = this.on(...walk.path[k]!, 0.05);
        const outer = new THREE.Mesh(dot, ringMat);
        outer.scale.setScalar(1.35);
        const inner = new THREE.Mesh(dot, dotMat);
        outer.position.copy(p);
        inner.position.copy(p);
        outer.renderOrder = 5;
        inner.renderOrder = 6;
        inner.scale.setScalar(0.9);
        g.add(outer, inner);
      }
    }
    const [ex, ey] = walk.path.at(-1)!;
    const tag = document.createElement("div");
    tag.className = "name-tag handle-tag";
    tag.textContent = `${walk.length.toFixed(1)} to the sea`;
    const o = new CSS2DObject(tag);
    o.position.copy(this.on(ex, ey, 0.12));
    o.center.set(0.5, 1.4);
    g.add(o);
    this.groups.route.add(g);
    this.routes.push(g);
    while (this.routes.length > MAX_ROUTES) {
      const old = this.routes.shift()!;
      BaseScene.clear(old);
      old.removeFromParent();
    }
    // Older walks fade back, so the newest reads first.
    this.routes.forEach((r, i) => {
      const faint = i < this.routes.length - 1;
      r.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material & { opacity: number };
        if (m && "opacity" in m) {
          m.transparent = faint;
          m.opacity = faint ? 0.35 : 1;
        }
        if (o instanceof CSS2DObject) o.element.style.opacity = faint ? "0.5" : "1";
      });
    });
    this.state.route = { degrees, length: walk.length };
    this.invalidate();
    this.emit({ kind: "route", degrees, length: walk.length, drop: walk.drop });
  }

  /**
   * Turning the hiker by hand: press on the tip of the heading arrow and drag
   * it round; the camera holds still meanwhile.
   */
  private listenForTip() {
    const canvas = this.canvas;
    const near = (e: PointerEvent) => {
      if (!this.headingTool || !this.visible.has("heading")) return false;
      const p = this.onPage(this.tip.getWorldPosition(new THREE.Vector3()));
      return p !== null && Math.hypot(p.x - e.clientX, p.y - e.clientY) < (e.pointerType === "touch" ? GRAB_PX.touch : GRAB_PX.mouse);
    };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (!near(e)) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        this.dragging = true;
        this.controls.enabled = false;
        canvas.style.cursor = "grabbing";
        this.invalidate();
      },
      { capture: true },
    );
    canvas.addEventListener("pointermove", (e) => {
      if (this.dragging) {
        const r = this.canvas.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        const { x, y } = this.state;
        const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.h(x, y)), new THREE.Vector3());
        if (hit) this.setHeading((Math.atan2(-hit.z - y, hit.x - x) * 180) / Math.PI);
        return;
      }
      if (e.buttons) return;
      const hover = near(e);
      if (hover !== this.hoverTip) this.invalidate();
      this.hoverTip = hover;
      canvas.style.cursor = hover ? "grab" : "";
    });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.controls.enabled = true;
      canvas.style.cursor = "grab";
      this.invalidate();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /**
   * An arrow lying on the ground from (x, y), going `len` across the map in
   * the direction (ux, uy). Returns where its tip is.
   */
  private drapedArrow(g: THREE.Group, x: number, y: number, ux: number, uy: number, len: number, mat: THREE.Material, width: number) {
    const [head, radius] = arrowHead(len, width);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = ((len - head) * i) / 24;
      pts.push(this.on(x + ux * t, y + uy * t, 0.05));
    }
    g.add(BaseScene.tube(pts, width, mat));
    const base = pts.at(-1)!, tip = this.on(x + ux * len, y + uy * len, 0.05);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, base.distanceTo(tip), 18), mat);
    cone.position.copy(base).lerp(tip, 0.5);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(base).normalize());
    g.add(cone);
    return tip;
  }

  private click(ray: THREE.Ray) {
    if (!this.hikerTool && !this.rainTool && !this.routeTool) return;
    const hit = new THREE.Raycaster(ray.origin, ray.direction).intersectObject(this.terrain)[0];
    if (!hit) return;
    const x = hit.point.x, y = -hit.point.z;
    if (this.routeTool) this.drawRoute(x, y);
    else if (this.rainTool) this.dropRain(x, y);
    else this.setPoint(x, y);
  }

  // ---------- per frame ----------

  private view: View = "default";

  protected viewTarget() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    if (this.view === "top") return V((x0 + x1) / 2, (y0 + y1) / 2, 0);
    const { x, y } = this.state;
    // Mostly the island, a little towards the hiker, so the whole block stays in frame.
    return V(x * 0.3 + (x0 + x1) * 0.35, y * 0.3 + (y0 + y1) * 0.35, Math.max(0, this.s.f(x, y)) * 0.35);
  }

  protected viewPosition(view: View) {
    this.view = view;
    const v = VIEWS[view];
    const size = Math.max(this.s.domain.x[1] - this.s.domain.x[0], this.s.domain.y[1] - this.s.domain.y[0]);
    return this.orbit(this.viewTarget(), v.az, v.el, v.k * size);
  }

  protected tick(dt: number, glow: Map<SurfaceTarget, number>) {
    let falling = false;
    this.clock += dt;
    // The island rises out of the sea when the lesson opens.
    if (this.risen < 1) {
      this.risen = Math.min(1, this.risen + dt / RISE_SECONDS);
      const k = Math.max(0.02, easeOut(this.risen));
      for (const g of [this.groups.terrain, this.groups.contours, this.groups.hiker, this.groups.sea]) g.scale.y = k;
      falling = true;
    }
    if (this.seaMat && this.groups.sea.visible) {
      this.seaMat.uniforms.uTime!.value = this.clock;
      // Surf breathing in and out along the shore.
      if (this.surf && this.worldT > 0.3) ((this.surf as THREE.Mesh).material as THREE.Material).opacity = 0.85 * smoothstep(0.3, 1, this.worldT) * (0.6 + 0.4 * Math.sin(this.clock * 1.7));
      falling = true;
    }
    if (this.groups.streams.visible) {
      this.streams.update(dt);
      this.rainFalls(dt);
      falling = true;
    }
    // The heading arrow's tip, while it can be turned by hand: a halo that swells under the pointer.
    this.tip.visible = this.headingTool && this.visible.has("heading");
    const held = this.dragging || this.hoverTip;
    this.tipHalo.scale.setScalar(held ? 1.3 : 1);
    (this.tipHalo.material as THREE.MeshBasicMaterial).opacity = held ? 0.4 : 0.22;
    for (const d of this.drops) {
      if (d.t >= 1) continue;
      falling = true;
      const before = d.t;
      d.t = Math.min(1, d.t + dt / RAIN_SECONDS);
      const n = d.path.length - 1;
      const i = Math.floor(d.t * n), i0 = Math.floor(before * n);
      const [px, py] = d.path[i]!;
      d.ball.position.copy(this.on(px, py, 0.06));
      if (i > i0 || d.t >= 1) {
        BaseScene.clear(d.trail);
        const pts = d.path.slice(0, i + 1).filter((_, k) => k % 3 === 0 || k === i).map(([a, b]) => this.on(a, b, 0.03));
        if (pts.length > 1) d.trail.add(this.polyline(pts, { color: COL.rain, width: PEN.line }));
      }
      if (d.t >= 1) {
        const [sx, sy] = d.path[0]!, [ex, ey] = d.path[n]!;
        this.emit({ kind: "rain", x: sx, y: sy, toX: ex, toY: ey, crossings: contourCrossings(this.s, d.path) }, d.driven);
      }
    }

    this.glowGroup(this.groups.hiker, glow.get("hiker") ?? 0);
    this.glowGroup(this.groups.east, glow.get("east") ?? 0);
    this.glowGroup(this.groups.north, glow.get("north") ?? 0);
    this.glowGroup(this.groups.heading, glow.get("heading") ?? 0);
    this.glowGroup(this.groups.gradient, glow.get("gradient") ?? 0);
    this.glowGroup(this.groups.plane, glow.get("plane") ?? 0);
    this.glowGroup(this.contourLines, glow.get("contours") ?? 0);
    this.mat.land.emissive.set(C.glow).multiplyScalar(0.3 * (glow.get("terrain") ?? 0));
    return falling;
  }
}


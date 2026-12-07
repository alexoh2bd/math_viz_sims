import { CloudRain, Compass } from "lucide";
import * as THREE from "three";
import type { LessonOfKind, SceneAction, View } from "../../../shared/lesson.ts";
import {
  contourCrossings,
  gradient,
  inDomain,
  norm360,
  rainPath,
  slopeAt,
  SURFACE_LAYERS,
  type SurfaceLayer,
  type SurfaceScene,
  type SurfaceState,
  type SurfaceTarget,
} from "../../../shared/scenes/surface.ts";
import { BaseScene, C, type LessonScene, type ToolUI, V } from "./base.ts";

const COL = {
  sea: 0x8ec5e8,
  coast: 0x3d7fb3,
  contour: 0x5b4b3a,
  east: 0xd9480f,
  north: 0x2b8a3e,
  heading: 0x1c1c1c,
  gradient: 0x3b5bdb,
  plane: 0xfa7046,
  rain: 0x1971c2,
};

/** Ground colour by height: sand at the shore, green slopes, brown and pale near the top. */
function landColour(z: number, top: number): THREE.Color {
  const stops: [number, number][] = [
    [-0.6, 0xbfb79a],
    [0, 0xe6d9a8],
    [0.18, 0xe6d9a8],
    [0.35, 0xa9c98a],
    [0.65, 0x7fae6b],
    [0.85, 0xb59b76],
    [1, 0xeee8dd],
  ];
  const t = z <= 0 ? z : z / top;
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i]!, [t0, c0] = stops[i - 1]!;
    if (t <= t1) return new THREE.Color(c0).lerp(new THREE.Color(c1), Math.max(0, (t - t0) / (t1 - t0)));
  }
  return new THREE.Color(stops.at(-1)![1]);
}

/** Top shows the whole map; the others look at the hiker, from the south, so east is to the right. */
const VIEWS: Record<View, { az: number; el: number; k: number }> = {
  default: { az: -0.5, el: 0.5, k: 1.55 },
  top: { az: 0, el: 1.53, k: 2.0 },
  side: { az: 0, el: 0.1, k: 1.5 },
};

const RAIN_SECONDS = 2.2;
const MAX_TRAILS = 10;

/** A surface z = f(x, y) as an island, with a hiker, slices, slopes, the gradient and rain. */
export class SurfaceScene3D extends BaseScene<SurfaceLayer, SurfaceTarget> implements LessonScene {
  readonly state: SurfaceState;
  private readonly s: SurfaceScene;
  private readonly top: number;
  private readonly floor: number;
  private terrain!: THREE.Mesh;
  private hikerTool = false;
  private rainTool = false;
  private drops: { path: [number, number][]; t: number; ball: THREE.Mesh; trail: THREE.Group }[] = [];
  private readonly mat = {
    land: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    sea: new THREE.MeshLambertMaterial({ color: COL.sea, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
    contour: new THREE.LineBasicMaterial({ color: COL.contour, transparent: true, opacity: 0.75 }),
    coast: new THREE.LineBasicMaterial({ color: COL.coast }),
    hiker: new THREE.MeshLambertMaterial({ color: C.pos }),
    ink: new THREE.MeshBasicMaterial({ color: C.ink }),
    east: new THREE.MeshBasicMaterial({ color: COL.east }),
    north: new THREE.MeshBasicMaterial({ color: COL.north }),
    eastSheet: new THREE.MeshBasicMaterial({ color: COL.east, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }),
    northSheet: new THREE.MeshBasicMaterial({ color: COL.north, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }),
    heading: new THREE.MeshBasicMaterial({ color: COL.heading }),
    ahead: new THREE.MeshBasicMaterial({ color: C.glow }),
    gradient: new THREE.MeshBasicMaterial({ color: COL.gradient }),
    plane: new THREE.MeshLambertMaterial({ color: COL.plane, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }),
    rain: new THREE.MeshBasicMaterial({ color: COL.rain }),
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
    this.floor = this.s.sea ? Math.max(low, -0.6) : low;

    this.controls.minDistance = 3;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.buildTerrain();
    this.buildContours();
    this.buildSea();
    this.buildGround();
    this.buildAtHiker();
    this.onClick((ray) => this.click(ray));
    this.start();
  }

  // ---------- the lesson page's API ----------

  setTools(tools: ReadonlySet<string>) {
    this.hikerTool = tools.has("hiker");
    this.rainTool = tools.has("rain");
    this.setPicking(this.hikerTool || this.rainTool);
  }

  redrawsTools() {
    return false;
  }

  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (tools.has("heading")) {
      out.push(ui.slider("Heading θ", Compass, { min: 0, max: 359, step: 1, value: Math.round(this.state.heading) }, (v) => this.setHeading(v), (v) => `${v.toFixed(0)}°`));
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
    this.buildAtHiker();
    this.emit({ kind: "move", x: this.state.x, y: this.state.y, z: this.s.f(this.state.x, this.state.y) });
  }

  setHeading(degrees: number) {
    this.state.heading = norm360(degrees);
    this.buildHeading();
    this.emit({ kind: "heading", degrees: this.state.heading, slope: slopeAt(this.s, this.state.x, this.state.y, this.state.heading) });
  }

  dropRain(x: number, y: number) {
    if (!inDomain(this.s, x, y)) return;
    this.visible.add("rain");
    this.applyVisibility();
    const path = rainPath(this.s, x, y);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), this.mat.rain);
    const trail = new THREE.Group();
    this.groups.rain.add(ball, trail);
    this.drops.push({ path, t: 0, ball, trail });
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
    return Math.max(this.floor, this.s.f(x, y));
  }

  /** A point on the ground, lifted a little so lines drawn on it show. */
  private on(x: number, y: number, lift = 0.015) {
    return V(x, y, this.h(x, y) + lift);
  }

  private sample(fn: (x: number, y: number) => void, n: number) {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) fn(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n);
  }

  private buildTerrain() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const at = (a: number, b: number) => V(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b, this.h(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b));
    const geo = BaseScene.grid(at, 160, 130, (a, b) => landColour(this.h(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b), this.top));
    this.terrain = new THREE.Mesh(geo, this.mat.land);
    this.groups.terrain.add(this.terrain);
  }

  /** Contour lines by marching squares, drawn on the ground. */
  private buildContours() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const nx = 200, ny = 160;
    const X = (i: number) => x0 + ((x1 - x0) * i) / nx, Y = (j: number) => y0 + ((y1 - y0) * j) / ny;
    const F: number[][] = [];
    for (let i = 0; i <= nx; i++) F.push(Array.from({ length: ny + 1 }, (_, j) => this.s.f(X(i), Y(j))));
    const levels = [...this.s.contours, ...(this.s.sea ? [0] : [])];
    for (const c of levels) {
      const pts: THREE.Vector3[] = [];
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
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.groups[c === 0 ? "sea" : "contours"].add(new THREE.LineSegments(geo, c === 0 ? this.mat.coast : this.mat.contour));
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
        if (Number.isFinite(lx)) this.label(V(lx, -0.12, c + 0.05), String(c), this.groups.contours, "contour-label");
      }
    }
  }

  private buildSea() {
    if (!this.s.sea) return;
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), this.mat.sea);
    sea.rotation.x = -Math.PI / 2;
    sea.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, 0));
    this.groups.sea.add(sea);
  }

  private buildGround() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    const z = this.s.sea ? 0.01 : this.floor;
    const axes = [V(x0, 0, z), V(x1 + 0.3, 0, z), V(0, y0, z), V(0, y1 + 0.3, z)];
    this.groups.ground.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axes), new THREE.LineBasicMaterial({ color: C.axis })));
    this.label(V(x1 + 0.6, 0, z), "x, east", this.groups.ground);
    this.label(V(0, y1 + 0.5, z), "y, north", this.groups.ground);
  }

  /** Everything drawn at the hiker: the hiker, the slices east and north, the heading, the gradient, the tangent plane. */
  private buildAtHiker() {
    for (const g of ["hiker", "east", "north", "gradient", "plane"] as const) BaseScene.clear(this.groups[g]);
    const { x, y } = this.state;
    const z = this.s.f(x, y);
    const [fx, fy] = gradient(this.s, x, y);

    // The hiker: a body and a head, standing on the ground.
    const hiker = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 12), this.mat.hiker);
    body.position.y = 0.1;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), this.mat.hiker);
    head.position.y = 0.25;
    hiker.add(body, head);
    hiker.position.copy(V(x, y, Math.max(z, this.floor)));
    this.groups.hiker.add(hiker);

    this.buildSlice("east", (t) => [t, y], this.s.domain.x, fx, [1, 0], this.mat.east, this.mat.eastSheet, "$f_x$");
    this.buildSlice("north", (t) => [x, t], this.s.domain.y, fy, [0, 1], this.mat.north, this.mat.northSheet, "$f_y$");

    // The gradient: an arrow over the ground pointing the steepest way up; from above it is ∇f itself.
    const m = Math.hypot(fx, fy);
    const len = Math.min(1.4, 0.45 * m);
    if (len > 1e-3) {
      const tip = this.drapedArrow(this.groups.gradient, x, y, fx / m, fy / m, len, this.mat.gradient, 0.022);
      this.label(tip.add(new THREE.Vector3(0, 0.18, 0)), "$\\nabla f$", this.groups.gradient, "scene-tag grad");
    }

    // The tangent plane: a square patch, z = f + f_x dx + f_y dy.
    const P = 0.8;
    const plane = BaseScene.grid((a, b) => {
      const dx = (a - 0.5) * 2 * P, dy = (b - 0.5) * 2 * P;
      return V(x + dx, y + dy, z + fx * dx + fy * dy);
    }, 2, 2);
    this.groups.plane.add(new THREE.Mesh(plane, this.mat.plane));

    this.buildHeading();
  }

  /** A vertical slice through the hiker along one axis: the sheet, the curve on the ground, and the slope line. */
  private buildSlice(layer: "east" | "north", point: (t: number) => [number, number], range: [number, number], slope: number, dir: [number, number], mat: THREE.Material, sheetMat: THREE.Material, tag: string) {
    const g = this.groups[layer];
    const curve: THREE.Vector3[] = [];
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const [px, py] = point(range[0] + ((range[1] - range[0]) * i) / n);
      if (this.s.f(px, py) > this.floor) curve.push(this.on(px, py, 0.02));
    }
    g.add(BaseScene.tube(curve, 0.014, mat));
    const sheet = BaseScene.grid((a, b) => {
      const [px, py] = point(range[0] + (range[1] - range[0]) * a);
      return V(px, py, this.floor + (this.top + 0.3 - this.floor) * b);
    }, 1, 1);
    g.add(new THREE.Mesh(sheet, sheetMat));
    // The slope line: tangent to the slice at the hiker.
    const { x, y } = this.state, z = this.s.f(x, y), L = 0.75;
    const a = V(x - dir[0] * L, y - dir[1] * L, z - slope * L), b = V(x + dir[0] * L, y + dir[1] * L, z + slope * L);
    g.add(BaseScene.tube([a, b], 0.02, mat));
    this.label(b.clone().add(new THREE.Vector3(0, 0.12, 0)), tag, g, `scene-tag ${layer}`);
  }

  /** The heading: a compass arrow at the hiker, the path ahead along the ground, and its slope line. */
  private buildHeading() {
    const g = this.groups.heading;
    BaseScene.clear(g);
    const { x, y, heading } = this.state;
    const z = this.s.f(x, y);
    const t = (heading * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t);
    const slope = slopeAt(this.s, x, y, heading);
    this.drapedArrow(g, x, y, ux, uy, 0.7, this.mat.heading, 0.018);
    const path: THREE.Vector3[] = [];
    for (let k = 0; k <= 80; k++) {
      const s = (k / 80) * 4;
      const px = x + ux * s, py = y + uy * s;
      if (!inDomain(this.s, px, py) || this.s.f(px, py) < this.floor) break;
      path.push(this.on(px, py, 0.025));
    }
    g.add(BaseScene.tube(path, 0.01, this.mat.heading));
    const L = 0.75;
    g.add(BaseScene.tube([V(x - ux * L, y - uy * L, z - slope * L), V(x + ux * L, y + uy * L, z + slope * L)], 0.02, this.mat.ahead));
  }

  /**
   * An arrow lying on the ground from (x, y), going `len` across the map in
   * the direction (ux, uy). Returns where its tip is.
   */
  private drapedArrow(g: THREE.Group, x: number, y: number, ux: number, uy: number, len: number, mat: THREE.Material, width: number) {
    const head = Math.min(0.2, len * 0.35);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = ((len - head) * i) / 24;
      pts.push(this.on(x + ux * t, y + uy * t, 0.05));
    }
    g.add(BaseScene.tube(pts, width, mat));
    const base = pts.at(-1)!, tip = this.on(x + ux * len, y + uy * len, 0.05);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(width * 3, base.distanceTo(tip), 14), mat);
    cone.position.copy(base).lerp(tip, 0.5);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(base).normalize());
    g.add(cone);
    return tip;
  }

  private click(ray: THREE.Ray) {
    if (!this.hikerTool && !this.rainTool) return;
    const hit = new THREE.Raycaster(ray.origin, ray.direction).intersectObject(this.terrain)[0];
    if (!hit) return;
    const x = hit.point.x, y = -hit.point.z;
    if (this.rainTool) this.dropRain(x, y);
    else this.setPoint(x, y);
  }

  // ---------- per frame ----------

  private view: View = "default";

  protected viewTarget() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    if (this.view === "top") return V((x0 + x1) / 2, (y0 + y1) / 2, 0);
    const { x, y } = this.state;
    return V(x * 0.6 + (x0 + x1) * 0.2, y * 0.6 + (y0 + y1) * 0.2, Math.max(0, this.s.f(x, y)) * 0.8);
  }

  protected viewPosition(view: View) {
    this.view = view;
    const v = VIEWS[view];
    const size = Math.max(this.s.domain.x[1] - this.s.domain.x[0], this.s.domain.y[1] - this.s.domain.y[0]);
    return this.orbit(this.viewTarget(), v.az, v.el, v.k * size);
  }

  protected tick(dt: number, glow: Map<SurfaceTarget, number>) {
    let falling = false;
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
        d.trail.add(BaseScene.tube(d.path.slice(0, i + 1).filter((_, k) => k % 3 === 0 || k === i).map(([a, b]) => this.on(a, b, 0.03)), 0.016, this.mat.rain));
      }
      if (d.t >= 1) {
        const [sx, sy] = d.path[0]!, [ex, ey] = d.path[n]!;
        this.emit({ kind: "rain", x: sx, y: sy, toX: ex, toY: ey, crossings: contourCrossings(this.s, d.path) });
      }
    }

    const pulse = (m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial | THREE.LineBasicMaterial, base: number, k: number) => m.color.set(base).lerp(new THREE.Color(C.glow), k);
    pulse(this.mat.hiker, C.pos, glow.get("hiker") ?? 0);
    pulse(this.mat.east, COL.east, glow.get("east") ?? 0);
    pulse(this.mat.north, COL.north, glow.get("north") ?? 0);
    pulse(this.mat.heading, COL.heading, glow.get("heading") ?? 0);
    pulse(this.mat.gradient, COL.gradient, glow.get("gradient") ?? 0);
    pulse(this.mat.plane, COL.plane, glow.get("plane") ?? 0);
    pulse(this.mat.contour, COL.contour, glow.get("contours") ?? 0);
    this.mat.land.emissive.set(C.glow).multiplyScalar(0.3 * (glow.get("terrain") ?? 0));
    return falling;
  }
}


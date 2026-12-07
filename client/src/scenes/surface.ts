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
import { arrowHead, BaseScene, C, fadeTexture, type LessonScene, matte, PEN, type ToolUI, V } from "./base.ts";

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

/** Ground colour by height: pale sand at the shore, soft sage slopes, stone near the top, and blue-grey under the sea. Muted, so the lines on it read. */
function landColour(z: number, top: number): THREE.Color {
  const stops: [number, number][] = [
    [-0.6, 0xb4c6cf],
    [0, 0xe6dec8],
    [0.14, 0xe6dec8],
    [0.34, 0xd2dbbf],
    [0.62, 0xb5c4a2],
    [0.84, 0xc9bca6],
    [1, 0xf1ede6],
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
  default: { az: -0.5, el: 0.5, k: 1.85 },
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
  private readonly seaFloor: number;
  private terrain!: THREE.Mesh;
  private hikerTool = false;
  private rainTool = false;
  private drops: { path: [number, number][]; t: number; ball: THREE.Mesh; trail: THREE.Group }[] = [];
  private readonly mat = {
    land: matte({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92 }),
    sea: matte({ color: COL.sea, transparent: true, opacity: 0.62, depthWrite: false, roughness: 0.35, alphaMap: fadeTexture(0.72) }),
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
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), this.mat.rain);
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
      if (c === 0) this.groups.sea.add(this.segments(pts, { color: COL.coast, width: PEN.line, opacity: 0.9 }));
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
    this.contourLines = this.segments(lines, { color: COL.contour, width: PEN.hair, opacity: 0.55 });
    this.groups.contours.add(this.contourLines);
  }
  private contourLines!: THREE.Object3D;

  /** The sea: water over the sea floor that thins out to nothing past the island, instead of ending at an edge. */
  private buildSea() {
    if (!this.s.sea) return;
    const { cx, cy, rx, ry } = this.oval;
    const k = 1.38;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2 * rx * k, 2 * ry * k), this.mat.sea);
    sea.rotation.x = -Math.PI / 2;
    sea.position.copy(V(cx, cy, 0));
    sea.renderOrder = 1;
    this.groups.sea.add(sea);
  }

  private buildGround() {
    const [x0, x1] = this.s.domain.x, [y0, y1] = this.s.domain.y;
    this.drawFloor({
      extent: Math.max(-x0, x1),
      extentY: Math.max(-y0, y1),
      z: this.s.sea ? 0.01 : this.seaFloor,
      grid: !this.s.sea,
      axes: { x: "$x$ east", y: "$y$ north" },
    });
  }

  /** Everything drawn at the hiker: the hiker, the slices east and north, the heading, the gradient, the tangent plane. */
  private buildAtHiker() {
    for (const g of ["hiker", "east", "north", "gradient", "plane"] as const) BaseScene.clear(this.groups[g]);
    const { x, y } = this.state;
    const z = this.s.f(x, y);
    const [fx, fy] = gradient(this.s, x, y);

    // The hiker: a map pin standing on the ground, with a soft shadow at its foot.
    const pin = new THREE.Group();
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
    // Face the dot at the default camera, from the south-west.
    pin.rotation.y = -0.5;
    this.groups.hiker.add(pin);
    this.contactShadow(x, y, 0.11, 0.11, Math.max(z, this.seaFloor) + 0.012, 0.32, this.groups.hiker);

    this.buildSlice("east", (t) => [t, y], this.s.domain.x, fx, [1, 0], COL.east, this.mat.eastSheet, "$f_x$");
    this.buildSlice("north", (t) => [x, t], this.s.domain.y, fy, [0, 1], COL.north, this.mat.northSheet, "$f_y$");

    // The gradient: an arrow over the ground pointing the steepest way up; from above it is ∇f itself.
    const m = Math.hypot(fx, fy);
    const len = Math.min(1.4, 0.45 * m);
    if (len > 1e-3) {
      const tip = this.drapedArrow(this.groups.gradient, x, y, fx / m, fy / m, len, this.mat.gradient, 0.018);
      this.label(tip.add(new THREE.Vector3(0, 0.18, 0)), "$\\nabla f$", this.groups.gradient, "scene-tag grad");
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
    this.drapedArrow(g, x, y, ux, uy, 0.7, this.mat.heading, 0.014);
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
        const pts = d.path.slice(0, i + 1).filter((_, k) => k % 3 === 0 || k === i).map(([a, b]) => this.on(a, b, 0.03));
        if (pts.length > 1) d.trail.add(this.polyline(pts, { color: COL.rain, width: PEN.line }));
      }
      if (d.t >= 1) {
        const [sx, sy] = d.path[0]!, [ex, ey] = d.path[n]!;
        this.emit({ kind: "rain", x: sx, y: sy, toX: ex, toY: ey, crossings: contourCrossings(this.s, d.path) });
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


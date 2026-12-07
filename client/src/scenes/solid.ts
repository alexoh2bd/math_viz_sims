import { Crosshair, RotateCw, SlidersHorizontal } from "lucide";
import * as THREE from "three";
import type { LessonOfKind, SceneAction, View } from "../../../shared/lesson.ts";
import {
  isAngle,
  jacobian,
  show,
  SOLID_LAYERS,
  type SolidLayer,
  type SolidScene,
  type SolidState,
  type SolidTarget,
  type SolidVar,
  skewerHit,
  solidVolume,
  toXYZ,
  VAR_TEX,
  VAR_TEXT,
  varRange,
  type Vars,
} from "../../../shared/scenes/solid.ts";
import { BaseScene, C, type LessonScene, matte, PEN, type ToolUI, V } from "./base.ts";

const VIEWS: Record<View, { az: number; el: number; k: number }> = {
  default: { az: -0.65, el: 0.42, k: 2.5 },
  top: { az: 0, el: 1.53, k: 2.6 },
  side: { az: 0, el: 0.06, k: 2.4 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A solid for a triple integral, with a skewer, a sweep, and the coordinate system's small box. */
export class SolidScene3D extends BaseScene<SolidLayer, SolidTarget> implements LessonScene {
  readonly state: SolidState;
  private readonly s: SolidScene;
  private volume = 0;
  private swept = 0;
  private bbox = new THREE.Box3();
  private skewerTool = false;
  private readonly mat: Record<"enter" | "exit" | "side" | "cut" | "sheet" | "box" | "skewer", THREE.MeshStandardMaterial> & { shadow: THREE.MeshBasicMaterial };

  constructor(host: HTMLElement, lesson: LessonOfKind<"solid">) {
    super(host, SOLID_LAYERS);
    this.s = lesson.scene;
    const [U, V2] = this.s.order;
    const p = this.s.param?.value ?? 0;
    const u = this.s.skewer[U.v] ?? U.lo({}, p);
    const v = this.s.skewer[V2.v] ?? 0;
    this.state = { u, v, built: 1, p, hit: skewerHit(this.s, u, v, p) };

    const face = (color: number) => matte({ color, side: THREE.DoubleSide });
    this.mat = {
      enter: face(this.s.palette.enter),
      exit: face(this.s.palette.exit),
      side: face(this.s.palette.side),
      cut: face(this.s.palette.cut),
      shadow: new THREE.MeshBasicMaterial({ color: C.muted, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
      skewer: matte({ color: C.pos, roughness: 0.5 }),
      sheet: matte({ color: C.pos, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }),
      box: matte({ color: C.pos, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthTest: false }),
    };

    this.controls.minDistance = 2;
    this.controls.maxDistance = 40;
    this.controls.maxPolarAngle = Math.PI * 0.55;

    this.buildGround();
    this.rebuild();
    this.onClick((ray) => this.click(ray));
    this.start();
  }

  // ---------- the lesson page's API ----------

  setTools(tools: ReadonlySet<string>) {
    this.skewerTool = tools.has("skewer");
    // A vertical skewer can be placed by clicking the floor.
    this.setPicking(this.skewerTool && this.s.order[2].v === "z");
  }

  redrawsTools() {
    return false;
  }

  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[] {
    const out: HTMLElement[] = [];
    const [U, V2] = this.s.order;
    const slider = (v: SolidVar, value: number, set: (x: number) => void, label = VAR_TEXT[v]) => {
      const [lo, hi] = varRange(this.s, v, this.state.p);
      const angle = isAngle(v);
      return ui.slider(label, Crosshair, { min: lo, max: hi, step: angle ? Math.PI / 180 : 0.01, value }, set, (x) => show(v, x));
    };
    if (tools.has("skewer")) {
      out.push(slider(U.v, this.state.u, (x) => this.setSkewer(x, undefined)), slider(V2.v, this.state.v, (x) => this.setSkewer(undefined, x)));
    }
    if (tools.has("sweep")) {
      const [lo, hi] = [U.lo({}, this.state.p), U.hi({}, this.state.p)];
      out.push(ui.slider(`Sweep ${VAR_TEXT[U.v]}`, RotateCw, { min: 0.02, max: 1, step: 0.01, value: this.state.built }, (x) => this.setSweep(x), (x) => show(U.v, lerp(lo, hi, x))));
    }
    if (tools.has("param") && this.s.param) {
      const P = this.s.param;
      const name = P.name.replace(/^the /, "");
      out.push(ui.slider(name[0]!.toUpperCase() + name.slice(1), SlidersHorizontal, { min: P.range[0], max: P.range[1], step: (P.range[1] - P.range[0]) / 200, value: this.state.p }, (x) => this.setParam(x), (x) => (P.angle ? `${((x * 180) / Math.PI).toFixed(0)}°` : x.toFixed(2))));
    }
    return out;
  }

  readouts(on: ReadonlySet<string>): [string, string][] {
    const [U, V2, W] = this.s.order;
    const { u, v, hit } = this.state;
    const items: [string, string][] = [];
    if (on.has("param") && this.s.param) {
      const P = this.s.param;
      items.push([`$${P.tex}$`, P.angle ? `${((this.state.p * 180) / Math.PI).toFixed(0)}° = ${this.state.p.toFixed(3)}` : this.state.p.toFixed(2)]);
    }
    if (on.has("skewer")) {
      items.push([`Skewer at $${VAR_TEX[U.v]}, ${VAR_TEX[V2.v]}$`, `${show(U.v, u)}, ${show(V2.v, v)}`]);
      if (hit) items.push([`Enters at $${VAR_TEX[W.v]}$`, hit.lo.toFixed(2)], [`Leaves at $${VAR_TEX[W.v]}$`, hit.hi.toFixed(2)]);
      else items.push(["Skewer", "misses the solid"]);
    }
    if (on.has("element")) {
      const box = this.box();
      if (box) {
        // Named by the variable that changes along each edge, not by its length's formula: that is often the question.
        for (const [i, len] of box.edges.entries()) items.push([`Edge as $${VAR_TEX[this.s.order[i]!.v]}$ changes`, len.toFixed(3)]);
        items.push(["Box volume", box.volume.toFixed(4)]);
      }
    }
    if (on.has("swept")) items.push(["Volume so far", this.swept.toFixed(3)]);
    if (on.has("volume")) items.push(["Volume", this.volume.toFixed(3)]);
    return items;
  }

  describe(): string {
    const [U, V2, W] = this.s.order;
    const { u, v, hit, built, p } = this.state;
    return [
      `skewer at ${VAR_TEXT[U.v]} = ${show(U.v, u)}, ${VAR_TEXT[V2.v]} = ${show(V2.v, v)}: ${hit ? `enters at ${VAR_TEXT[W.v]} = ${hit.lo.toFixed(2)}, leaves at ${hit.hi.toFixed(2)}` : "misses the solid"}`,
      `built: ${(built * 100).toFixed(0)}% of ${VAR_TEXT[U.v]}'s range`,
      ...(this.s.param ? [`${this.s.param.name}: ${p.toFixed(3)}; volume ${this.volume.toFixed(3)}`] : []),
      `visible: ${[...this.visible].join(", ")}`,
    ].join("\n");
  }

  protected applyOwn(a: SceneAction) {
    if (a.type === "setSkewer") this.setSkewer(a.u, a.v);
    else if (a.type === "setSweep") this.setSweep(a.value);
    else if (a.type === "setParam") this.setParam(a.value);
  }

  setSkewer(u: number | undefined, v: number | undefined) {
    const [U, V2] = this.s.order;
    const clamp = (x: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, x));
    if (u !== undefined) this.state.u = clamp(u, varRange(this.s, U.v, this.state.p));
    if (v !== undefined) this.state.v = clamp(v, varRange(this.s, V2.v, this.state.p));
    this.state.hit = skewerHit(this.s, this.state.u, this.state.v, this.state.p);
    this.buildSkewer();
    this.buildSheet();
    this.buildElement();
    this.emit({ kind: "skewer", u: this.state.u, v: this.state.v, hit: this.state.hit });
  }

  setSweep(value: number) {
    const U = this.s.order[0];
    this.state.built = Math.min(1, Math.max(0.02, value));
    this.state.u = lerp(U.lo({}, this.state.p), U.hi({}, this.state.p), this.state.built);
    this.state.hit = skewerHit(this.s, this.state.u, this.state.v, this.state.p);
    this.swept = solidVolume(this.s, this.state.p, this.state.built, 32);
    this.buildSolid();
    this.buildSkewer();
    this.buildSheet();
    this.buildElement();
    this.emit({ kind: "sweep", built: this.state.built, u: this.state.u });
  }

  setParam(value: number) {
    if (!this.s.param) return;
    const [lo, hi] = this.s.param.range;
    this.state.p = Math.min(hi, Math.max(lo, value));
    this.rebuild();
    this.emit({ kind: "param", value: this.state.p, volume: this.volume });
  }

  // ---------- building ----------

  private rebuild() {
    this.state.hit = skewerHit(this.s, this.state.u, this.state.v, this.state.p);
    this.volume = solidVolume(this.s, this.state.p);
    this.swept = solidVolume(this.s, this.state.p, this.state.built, 32);
    this.buildSolid();
    this.buildProps();
    this.buildShadow();
    this.buildSkewer();
    this.buildSheet();
    this.buildElement();
  }

  /** Maths point for the solid's variables u, v, w. */
  private P(u: number, v: number, w: number) {
    const [U, V2, W] = this.s.order;
    return toXYZ(this.s.coords, { [U.v]: u, [V2.v]: v, [W.v]: w });
  }

  private at(u: number, v: number, w: number, z0?: number) {
    const [x, y, z] = this.P(u, v, w);
    return V(x, y, z0 ?? z);
  }

  /** The inner variable's bounds at (u, v). */
  private wBounds(u: number, v: number): [number, number] {
    const [U, V2, W] = this.s.order;
    const at: Vars = { [U.v]: u, [V2.v]: v };
    return [W.lo(at, this.state.p), W.hi(at, this.state.p)];
  }

  private vBounds(u: number): [number, number] {
    const [U, V2] = this.s.order;
    return [V2.lo({ [U.v]: u }, this.state.p), V2.hi({ [U.v]: u }, this.state.p)];
  }

  private uBounds(): [number, number] {
    const U = this.s.order[0];
    return [U.lo({}, this.state.p), U.hi({}, this.state.p)];
  }

  /** The six faces of the solid for u up to `built` of its range: where the skewer enters and leaves, the sides, and the cut. */
  private buildSolid() {
    const g = this.groups.solid;
    BaseScene.clear(g);
    const [u0, u1full] = this.uBounds();
    const u1 = lerp(u0, u1full, this.state.built);
    const N = 72, M = 40;
    const uu = (a: number) => lerp(u0, u1, a);
    const vv = (u: number, b: number) => lerp(...this.vBounds(u), b);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material) => g.add(new THREE.Mesh(geo, m));
    add(BaseScene.grid((a, b) => { const u = uu(a), v = vv(u, b); return this.at(u, v, this.wBounds(u, v)[0]); }, N, M), this.mat.enter);
    add(BaseScene.grid((a, b) => { const u = uu(a), v = vv(u, b); return this.at(u, v, this.wBounds(u, v)[1]); }, N, M), this.mat.exit);
    for (const side of [0, 1]) {
      add(BaseScene.grid((a, b) => { const u = uu(a), v = this.vBounds(u)[side]!; return this.at(u, v, lerp(...this.wBounds(u, v), b)); }, N, 12), this.mat.side);
    }
    const U = this.s.order[0];
    const fullTurn = U.v === "theta" && Math.abs(u1full - u0 - 2 * Math.PI) < 1e-6 && this.state.built >= 1;
    if (!fullTurn) {
      for (const u of [u0, u1]) {
        add(BaseScene.grid((a, b) => { const v = vv(u, a); return this.at(u, v, lerp(...this.wBounds(u, v), b)); }, M, 24), this.mat.cut);
      }
    }
    this.bbox = new THREE.Box3().setFromObject(g);
    for (const prop of this.s.props ?? []) {
      for (const [a, b] of [[1, 0], [1, 0.25], [1, 0.5], [1, 0.75]]) this.bbox.expandByPoint(V(...prop.at(a!, b!)));
    }
  }

  private buildProps() {
    const g = this.groups.props;
    BaseScene.clear(g);
    for (const prop of this.s.props ?? []) {
      const m = matte({ color: prop.color, transparent: true, opacity: prop.opacity, side: THREE.DoubleSide, depthWrite: false });
      g.add(new THREE.Mesh(BaseScene.grid((a, b) => V(...prop.at(a, b)), 40, 72), m));
    }
  }

  /** The solid's shadow on the floor: its top and bottom faces, flattened. */
  private buildShadow() {
    const g = this.groups.shadow;
    BaseScene.clear(g);
    const [u0, u1] = this.uBounds();
    for (const side of [0, 1]) {
      g.add(new THREE.Mesh(BaseScene.grid((a, b) => {
        const u = lerp(u0, u1, a), v = lerp(...this.vBounds(u), b);
        return this.at(u, v, this.wBounds(u, v)[side]!, 0.004);
      }, 72, 30), this.mat.shadow));
    }
  }

  private buildSkewer() {
    const g = this.groups.skewer;
    BaseScene.clear(g);
    const { u, v, hit } = this.state;
    const W = this.s.order[2];
    const [g0, g1] = varRange(this.s, W.v, this.state.p);
    const line = (a: number, b: number, n = 40) => Array.from({ length: n + 1 }, (_, i) => this.at(u, v, lerp(a, b, i / n)));
    g.add(this.polyline(line(g0, g1), { color: C.muted, width: PEN.fine, dashed: true, opacity: 0.7 }));
    if (!hit) return;
    g.add(BaseScene.tube(line(hit.lo, hit.hi), 0.022, this.mat.skewer));
    for (const [w, tex, name] of [[hit.lo, W.loTex, W.loName], [hit.hi, W.hiTex, W.hiName]] as const) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), this.mat.skewer);
      dot.position.copy(this.at(u, v, w));
      g.add(dot);
      // Name the surface, not its equation: finding the equation is often the question.
      this.note(this.at(u, v, w).add(new THREE.Vector3(0.08, 0.04, 0)), name ?? `$${VAR_TEX[W.v]} = ${tex}$`, g, "note small");
    }
  }

  /** The slice at the skewer's outer variable: every skewer with that u. */
  private buildSheet() {
    const g = this.groups.sheet;
    BaseScene.clear(g);
    const u = this.state.u;
    const [u0, u1] = this.uBounds();
    if (u < u0 - 1e-9 || u > u1 + 1e-9) return;
    const at = (a: number, b: number) => {
      const v = lerp(...this.vBounds(u), a);
      return this.at(u, v, lerp(...this.wBounds(u, v), b));
    };
    g.add(new THREE.Mesh(BaseScene.grid(at, 40, 24), this.mat.sheet));
    // Its outline, so the slice reads as a shape.
    const n = 40, edge: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) edge.push(at(i / n, 0));
    for (let i = 0; i <= n; i++) edge.push(at(1, i / n));
    for (let i = n; i >= 0; i--) edge.push(at(i / n, 1));
    for (let i = n; i >= 0; i--) edge.push(at(0, i / n));
    g.add(this.polyline(edge, { color: C.posInk, width: PEN.fine, opacity: 0.8 }));
  }

  /** The small box at the skewer: its corner, its sizes in each variable, its edge lengths and its volume. */
  private box() {
    const { u, v, hit } = this.state;
    if (!hit) return null;
    const [U, V2, W] = this.s.order;
    const d = (x: SolidVar, span: number) => (isAngle(x) ? 0.3 : Math.max(0.15, Math.min(0.4, span * 0.15)));
    const [v0, v1] = this.vBounds(u);
    const du = d(U.v, 1), dv = d(V2.v, v1 - v0), dw = d(W.v, hit.hi - hit.lo);
    const w = lerp(hit.lo, hit.hi, 0.45) - dw / 2;
    const len = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // Edge lengths along each variable from the corner, measured along the curved edge.
    const edge = (f: (t: number) => [number, number, number]) => {
      let s = 0;
      for (let i = 0; i < 20; i++) s += len(f(i / 20), f((i + 1) / 20));
      return s;
    };
    const edges = [
      edge((t) => this.P(u + du * t, v, w)),
      edge((t) => this.P(u, v + dv * t, w)),
      edge((t) => this.P(u, v, w + dw * t)),
    ];
    // Its volume: the Jacobian integrated over the box.
    let volume = 0;
    const n = 6;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      volume += jacobian(this.s.coords, { [U.v]: u + du * (i + 0.5) / n, [V2.v]: v + dv * (j + 0.5) / n, [W.v]: w + dw * (k + 0.5) / n }) * (du * dv * dw) / n ** 3;
    }
    return { u, v, w, du, dv, dw, edges, volume };
  }

  private buildElement() {
    const g = this.groups.element;
    BaseScene.clear(g);
    const b = this.box();
    if (!b) return;
    const { u, v, w, du, dv, dw } = b;
    const P = (a: number, bb: number, c: number) => this.at(u + du * a, v + dv * bb, w + dw * c);
    const faces: ((s: number, t: number) => THREE.Vector3)[] = [
      (s, t) => P(0, s, t), (s, t) => P(1, s, t),
      (s, t) => P(s, 0, t), (s, t) => P(s, 1, t),
      (s, t) => P(s, t, 0), (s, t) => P(s, t, 1),
    ];
    for (const f of faces) g.add(new THREE.Mesh(BaseScene.grid(f, 8, 8), this.mat.box));
    // The edges, and a label on the three from the corner.
    const edgeLine = (f: (t: number) => THREE.Vector3) => this.polyline(Array.from({ length: 13 }, (_, i) => f(i / 12)), { color: C.ink, width: PEN.fine, onTop: true });
    for (const [a, c] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      g.add(edgeLine((t) => P(t, a, c)), edgeLine((t) => P(a, t, c)), edgeLine((t) => P(a, c, t)));
    }
    const vars = this.s.order.map((o) => o.v);
    const mids = [P(0.5, 0, 0), P(0, 0.5, 0), P(0, 0, 0.5)];
    mids.forEach((m, i) => this.label(m, `$${VAR_TEX[vars[i]!]}$`, g, "scene-tag box"));
    // Drawn over the solid, so it shows inside it.
    g.traverse((o) => (o.renderOrder = 10));
  }

  private buildGround() {
    const E = this.s.extent;
    this.drawFloor({ extent: E, axes: { z: [-0.2, 2 * E] } });
  }

  private click(ray: THREE.Ray) {
    if (!this.skewerTool || this.s.order[2].v !== "z") return;
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return;
    const x = hit.x, y = -hit.z;
    const [U, V2] = this.s.order;
    const vars: Vars = this.s.coords === "cyl" ? { r: Math.hypot(x, y), theta: (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI) } : { x, y };
    this.setSkewer(vars[U.v], vars[V2.v]);
  }

  protected onLayers() {
    // See through the solid while the skewer, the slice or the box is inside it.
    const inside = this.visible.has("skewer") || this.visible.has("sheet") || this.visible.has("element");
    for (const k of ["enter", "exit", "side", "cut"] as const) {
      const m = this.mat[k];
      m.transparent = inside;
      m.opacity = inside ? 0.36 : 1;
      m.depthWrite = !inside;
      m.needsUpdate = true;
    }
  }

  // ---------- per frame ----------

  protected viewTarget() {
    const c = this.bbox.getCenter(new THREE.Vector3());
    return new THREE.Vector3(0, c.y, 0);
  }

  protected viewPosition(view: View) {
    const v = VIEWS[view];
    const size = this.bbox.getSize(new THREE.Vector3());
    return this.orbit(this.viewTarget(), v.az, v.el, v.k * Math.max(2.5, size.x, size.y, size.z));
  }

  protected tick(_dt: number, glow: Map<SolidTarget, number>) {
    const pal = this.s.palette;
    const all = glow.get("solid") ?? 0;
    const hi = new THREE.Color(C.glow);
    for (const k of ["enter", "exit", "side", "cut"] as const) {
      this.mat[k].color.set(pal[k]).lerp(hi, Math.max(all, glow.get(k as SolidTarget) ?? 0) * 0.8);
    }
    this.mat.skewer.color.set(C.pos).lerp(hi, glow.get("skewer") ?? 0);
    this.mat.box.color.set(C.pos).lerp(hi, glow.get("element") ?? 0);
    this.mat.sheet.opacity = 0.26 + 0.4 * (glow.get("sheet") ?? 0);
    this.mat.shadow.opacity = 0.16 + 0.4 * (glow.get("shadow") ?? 0);
    return false;
  }
}

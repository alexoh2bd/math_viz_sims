import { ArrowDownUp, Crosshair, Move3d, Rotate3d, SlidersHorizontal, Wind } from "lucide";
import * as THREE from "three";
import type { LessonOfKind, SceneAction, View } from "../../../shared/lesson.ts";
import {
  angleBetween,
  area,
  axisFrom,
  carry,
  circulation,
  cross,
  curl,
  divergence,
  dot,
  field,
  FLOW_LAYERS,
  type FlowLayer,
  type FlowScene,
  type FlowState,
  type FlowTarget,
  flux,
  fmtVec,
  meshVolume,
  norm,
  normal,
  partials,
  type Patch,
  puffMesh,
  spin,
  unit,
  type Vec3,
} from "../../../shared/scenes/flow.ts";
import { BaseScene, C, type LessonScene, type ToolUI, V } from "./base.ts";

const VIEWS: Record<View, { az: number; el: number; k: number }> = {
  default: { az: -0.6, el: 0.42, k: 4.2 },
  top: { az: 0, el: 1.53, k: 4.2 },
  side: { az: 0, el: 0.08, k: 4.0 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Maths vector to three.js. */
const T = (a: Vec3) => V(a[0], a[1], a[2]);
/** Parameters named like angles are shown in degrees. */
const isAngleTex = (tex: string) => /theta|phi/.test(tex);
const showParam = (tex: string, x: number) => (isAngleTex(tex) ? `${((x * 180) / Math.PI).toFixed(0)}°` : x.toFixed(2));

/** Seconds of flow a puff is carried for, shown over PUFF_SHOW seconds. */
const PUFF_FLOW = 1;
const PUFF_SHOW = 2.5;

const COL = { field: 0x6c8ebf, surface: 0x9cc3e6, plus: 0xfa7046, minus: 0x3b74c4, zero: 0x9a948b, curve: 0x2b8a3e, ru: 0xd9480f, rv: 0x2b8a3e, n: 0x3b5bdb, puff: 0xf2b705 };

/** A vector field in space, with surfaces, normals, a curve, a probe, a paddle wheel and a puff of air. */
export class FlowScene3D extends BaseScene<FlowLayer, FlowTarget> implements LessonScene {
  readonly state: FlowState;
  private readonly s: FlowScene;
  private az = 0;
  private tilt = 0;
  private fluxValue = 0;
  private circ = 0;
  private areaValue = 0;
  private puffT = -1;
  private puffPoints: Vec3[] = [];
  private puffMeshObj: THREE.Mesh | null = null;
  private wheel: THREE.Group | null = null;
  private readonly puffShape = puffMesh([0, 0, 0], 0.25);
  private readonly mat: Record<"arrow" | "surface" | "probe" | "puff", THREE.MeshLambertMaterial> &
    Record<"curve" | "ru" | "rv" | "n" | "wheel" | "patch" | "normals", THREE.MeshBasicMaterial> & { grid: THREE.LineBasicMaterial };

  constructor(host: HTMLElement, lesson: LessonOfKind<"flow">) {
    super(host, FLOW_LAYERS);
    this.s = lesson.scene;
    const P0 = this.s.patches[0];
    this.state = {
      probe: [...this.s.probe],
      axis: axisFrom(this.az, this.tilt),
      flipped: false,
      p: this.s.param?.value ?? 0,
      u: P0 ? lerp(P0.u[0], P0.u[1], 0.5) : 0,
      v: P0 ? lerp(P0.v[0], P0.v[1], 0.3) : 0,
      puff: 1,
    };
    // Start the wheel tilted, so turning it to the best axis is something to do.
    this.tilt = 1.1;
    this.az = 0.4;
    this.state.axis = axisFrom(this.az, this.tilt);

    const lambert = (color: number, opacity = 1) => new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 1 });
    this.mat = {
      // The field is the backdrop: light and see-through, so what's in it stands out.
      arrow: new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }),
      surface: lambert(COL.surface, 0.55),
      probe: lambert(C.pos),
      puff: lambert(COL.puff, 0.7),
      curve: new THREE.MeshBasicMaterial({ color: COL.curve }),
      ru: new THREE.MeshBasicMaterial({ color: COL.ru, depthTest: false }),
      rv: new THREE.MeshBasicMaterial({ color: COL.rv, depthTest: false }),
      n: new THREE.MeshBasicMaterial({ color: COL.n, depthTest: false }),
      wheel: new THREE.MeshBasicMaterial({ color: C.pos, side: THREE.DoubleSide }),
      patch: new THREE.MeshBasicMaterial({ color: C.glow, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false }),
      normals: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      grid: new THREE.LineBasicMaterial({ color: 0x5b7fa6, transparent: true, opacity: 0.7 }),
    };

    this.controls.minDistance = 2;
    this.controls.maxDistance = 40;

    this.buildGround();
    this.buildField();
    this.buildCurve();
    this.rebuild();
    this.buildProbe();
    this.start();
  }

  // ---------- the lesson page's API ----------

  setTools() {}

  redrawsTools(c: { kind: string }) {
    return c.kind === "flip";
  }

  toolControls(tools: ReadonlySet<string>, ui: ToolUI): HTMLElement[] {
    const out: HTMLElement[] = [];
    const s = this.s, E = s.extent;
    if (tools.has("probe")) {
      const [x, y, z] = this.state.probe;
      out.push(
        ui.slider("x", Crosshair, { min: -E, max: E, step: 0.01, value: x }, (v) => this.setProbe(v, undefined, undefined), (v) => v.toFixed(2)),
        ui.slider("y", Crosshair, { min: -E, max: E, step: 0.01, value: y }, (v) => this.setProbe(undefined, v, undefined), (v) => v.toFixed(2)),
        ui.slider("z", Crosshair, { min: s.zRange[0], max: s.zRange[1], step: 0.01, value: z }, (v) => this.setProbe(undefined, undefined, v), (v) => v.toFixed(2)),
      );
    }
    if (tools.has("axis")) {
      const deg = (v: number) => `${((v * 180) / Math.PI).toFixed(0)}°`;
      out.push(
        ui.slider("Turn", Rotate3d, { min: 0, max: 2 * Math.PI, step: Math.PI / 180, value: this.az }, (v) => this.setAxis(v, this.tilt), deg),
        ui.slider("Tilt", Rotate3d, { min: 0, max: Math.PI, step: Math.PI / 180, value: this.tilt }, (v) => this.setAxis(this.az, v), deg),
      );
    }
    if (tools.has("puff")) out.push(ui.button("Release a puff", Wind, () => this.releasePuff()));
    if (tools.has("flip") && s.patches.length) {
      out.push(ui.button("Flip normals", ArrowDownUp, () => this.setFlip(!this.state.flipped), { pressed: this.state.flipped }));
    }
    if (tools.has("point") && s.patches.length) {
      const P = s.patches[0]!;
      const label = (tex: string) => tex.replace("\\theta", "θ").replace("\\phi", "φ");
      out.push(
        ui.slider(label(P.uTex), Move3d, { min: P.u[0], max: P.u[1], step: (P.u[1] - P.u[0]) / 200, value: this.state.u }, (v) => this.setPoint(v, undefined), (v) => showParam(P.uTex, v)),
        ui.slider(label(P.vTex), Move3d, { min: P.v[0], max: P.v[1], step: (P.v[1] - P.v[0]) / 200, value: this.state.v }, (v) => this.setPoint(undefined, v), (v) => showParam(P.vTex, v)),
      );
    }
    if (tools.has("param") && s.param) {
      const P = s.param;
      const name = P.name.replace(/^the /, "");
      out.push(ui.slider(name[0]!.toUpperCase() + name.slice(1), SlidersHorizontal, { min: P.range[0], max: P.range[1], step: (P.range[1] - P.range[0]) / 200, value: this.state.p }, (v) => this.setParam(v), (v) => v.toFixed(2)));
    }
    return out;
  }

  readouts(on: ReadonlySet<string>): [string, string][] {
    const s = this.s, st = this.state;
    const items: [string, string][] = [];
    const P = s.patches[0];
    if (on.has("param") && s.param) items.push([`$${s.param.tex}$`, st.p.toFixed(2)]);
    if (on.has("F")) items.push(["$\\mathbf F$ at the probe", fmtVec(field(s, st.probe))]);
    if (on.has("div")) items.push(["$\\nabla\\cdot\\mathbf F$ at the probe", divergence(s, st.probe).toFixed(2)]);
    if (on.has("curl")) items.push(["$\\nabla\\times\\mathbf F$ at the probe", fmtVec(curl(s, st.probe))]);
    if (on.has("spin")) items.push(["Wheel spin (rad/s)", spin(s, st.probe, st.axis).toFixed(2)]);
    if (on.has("puff")) items.push(["Puff volume, now ÷ at the start", this.puffT >= 0 ? st.puff.toFixed(2) : "release one"]);
    if (P && on.has("point")) items.push([`$(${P.uTex}, ${P.vTex})$`, `${showParam(P.uTex, st.u)}, ${showParam(P.vTex, st.v)}`], ["$\\mathbf r$", fmtVec(P.r(st.u, st.v, st.p))]);
    if (P && on.has("partials")) {
      const [ru, rv] = partials(P, st.u, st.v, st.p);
      items.push([`$\\mathbf r_{${P.uTex}}$`, fmtVec(ru)], [`$\\mathbf r_{${P.vTex}}$`, fmtVec(rv)]);
    }
    if (P && on.has("cross")) {
      const [ru, rv] = partials(P, st.u, st.v, st.p);
      items.push([`$|\\mathbf r_{${P.uTex}}\\times\\mathbf r_{${P.vTex}}|$`, norm(cross(ru, rv)).toFixed(3)]);
    }
    if (on.has("area")) items.push(["Area", this.areaValue.toFixed(3)]);
    if (on.has("flux")) items.push([s.fluxOf === "curl" ? "Flux of $\\nabla\\times\\mathbf F$" : "Flux of $\\mathbf F$", this.fluxValue.toFixed(3)]);
    if (on.has("circulation")) items.push(["$\\oint\\mathbf F\\cdot d\\mathbf r$", this.circ.toFixed(3)]);
    return items;
  }

  describe(): string {
    const s = this.s, st = this.state;
    const P = s.patches[0];
    return [
      `probe at ${fmtVec(st.probe)}: F = ${fmtVec(field(s, st.probe))}, div F = ${divergence(s, st.probe).toFixed(2)}, curl F = ${fmtVec(curl(s, st.probe))}`,
      `paddle wheel axis ${fmtVec(st.axis)}, ${angleBetween(st.axis, curl(s, st.probe)).toFixed(0)}° from curl F, spinning at ${spin(s, st.probe, st.axis).toFixed(2)} rad/s`,
      ...(this.puffT >= 0 ? [`last puff of air: volume ×${st.puff.toFixed(2)}`] : []),
      ...(P ? [`surface point at ${P.uTex} = ${st.u.toFixed(2)}, ${P.vTex} = ${st.v.toFixed(2)}; normals ${st.flipped ? "flipped from" : "as"} at the start; flux ${this.fluxValue.toFixed(3)}; area ${this.areaValue.toFixed(3)}`] : []),
      ...(s.curve ? [`circulation round ${s.curve.name}: ${this.circ.toFixed(3)}`] : []),
      ...(s.param ? [`${s.param.name}: ${st.p.toFixed(2)}`] : []),
      `visible: ${[...this.visible].join(", ")}`,
    ].join("\n");
  }

  protected applyOwn(a: SceneAction) {
    if (a.type === "setProbe") this.setProbe(a.x, a.y, a.z);
    else if (a.type === "setAxis") this.setAxis(a.az, a.tilt);
    else if (a.type === "setFlip") this.setFlip(a.flipped);
    else if (a.type === "setSurfacePoint") this.setPoint(a.u, a.v);
    else if (a.type === "setParam") this.setParam(a.value);
    else if (a.type === "releasePuff") this.releasePuff();
  }

  setProbe(x?: number, y?: number, z?: number) {
    const s = this.s, E = s.extent, p = this.state.probe;
    if (x !== undefined) p[0] = clamp(x, -E, E);
    if (y !== undefined) p[1] = clamp(y, -E, E);
    if (z !== undefined) p[2] = clamp(z, ...s.zRange);
    this.puffT = -1;
    this.buildProbe();
    this.emit({ kind: "probe", x: p[0], y: p[1], z: p[2], div: divergence(s, p) });
  }

  setAxis(az: number, tilt: number) {
    this.az = ((az % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    this.tilt = clamp(tilt, 0, Math.PI);
    this.state.axis = axisFrom(this.az, this.tilt);
    this.buildProbe();
    const c = curl(this.s, this.state.probe);
    this.emit({ kind: "axis", spin: spin(this.s, this.state.probe, this.state.axis), degreesFromCurl: norm(c) > 1e-9 ? angleBetween(this.state.axis, c) : 90 });
  }

  setFlip(flipped: boolean) {
    this.state.flipped = flipped;
    this.fluxValue = flux(this.s, this.state.p, flipped);
    this.buildNormals();
    this.emit({ kind: "flip", flipped, flux: this.fluxValue });
  }

  setPoint(u?: number, v?: number) {
    const P = this.s.patches[0];
    if (!P) return;
    if (u !== undefined) this.state.u = clamp(u, P.u[0], P.u[1]);
    if (v !== undefined) this.state.v = clamp(v, P.v[0], P.v[1]);
    this.buildElement();
    this.emit({ kind: "point", u: this.state.u, v: this.state.v });
  }

  setParam(value: number) {
    if (!this.s.param) return;
    this.state.p = clamp(value, ...this.s.param.range);
    this.rebuild();
    this.buildCurve();
    this.emit({ kind: "param", value: this.state.p, flux: this.fluxValue, circulation: this.circ });
  }

  releasePuff() {
    if (!this.s.F) return;
    this.puffT = 0;
    this.state.puff = 1;
    this.puffPoints = this.puffShape.points.map((q) => [q[0] + this.state.probe[0], q[1] + this.state.probe[1], q[2] + this.state.probe[2]] as Vec3);
    this.buildPuff(this.puffPoints);
    this.invalidate();
  }

  // ---------- building ----------

  /** What depends on the parameter: the surfaces and the numbers over them. */
  private rebuild() {
    const p = this.state.p;
    this.fluxValue = flux(this.s, p, this.state.flipped);
    this.areaValue = area(this.s, p);
    this.circ = circulation(this.s, p);
    this.buildSurface();
    this.buildNormals();
    this.buildElement();
  }

  private patchPoint(P: Patch, a: number, b: number) {
    return P.r(lerp(P.u[0], P.u[1], a), lerp(P.v[0], P.v[1], b), this.state.p);
  }

  private buildSurface() {
    const g = this.groups.surface, grid = this.groups.grid;
    BaseScene.clear(g);
    BaseScene.clear(grid);
    for (const P of this.s.patches) {
      const m = this.mat.surface.clone();
      m.color.set(P.color);
      g.add(new THREE.Mesh(BaseScene.grid((a, b) => T(this.patchPoint(P, a, b)), 48, 48), m));
      // Parameter lines: u fixed, and v fixed.
      const pts: THREE.Vector3[] = [];
      const lines = 10, n = 48;
      for (let k = 0; k <= lines; k++) {
        for (let i = 0; i < n; i++) {
          pts.push(T(this.patchPoint(P, k / lines, i / n)), T(this.patchPoint(P, k / lines, (i + 1) / n)));
          pts.push(T(this.patchPoint(P, i / n, k / lines)), T(this.patchPoint(P, (i + 1) / n, k / lines)));
        }
      }
      grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), this.mat.grid));
    }
  }

  /** Unit normals over each patch, coloured by which way the field goes through: with them, against them, or along the surface. */
  private buildNormals() {
    const g = this.groups.normals;
    BaseScene.clear(g);
    const G = this.s.fluxOf === "curl" ? (at: Vec3) => curl(this.s, at) : (at: Vec3) => field(this.s, at);
    const arrows: { from: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color }[] = [];
    for (const P of this.s.patches) {
      const n = 7;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const u = lerp(P.u[0], P.u[1], (i + 0.5) / n), v = lerp(P.v[0], P.v[1], (j + 0.5) / n);
        const at = P.r(u, v, this.state.p);
        const nn = unit(normal(P, u, v, this.state.p, this.state.flipped));
        const through = this.s.F ? dot(G(at), nn) : 0;
        const color = new THREE.Color(Math.abs(through) < 0.05 ? COL.zero : through > 0 ? COL.plus : COL.minus);
        arrows.push({ from: T(at), dir: T(nn).multiplyScalar(0.35), color });
      }
    }
    if (arrows.length) g.add(...instancedArrows(arrows, this.mat.normals, 0.012));
  }

  /** The field's arrows on a grid through the box, coloured and sized by speed. */
  private buildField() {
    const g = this.groups.field;
    BaseScene.clear(g);
    if (!this.s.F) return;
    const E = this.s.extent, [z0, z1] = this.s.zRange;
    const n = 5, nz = 3;
    const samples: { at: Vec3; f: Vec3 }[] = [];
    let max = 1e-9;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= nz; k++) {
      const at: Vec3 = [lerp(-E, E, i / n), lerp(-E, E, j / n), lerp(z0, z1, k / nz)];
      const f = field(this.s, at);
      max = Math.max(max, norm(f));
      samples.push({ at, f });
    }
    const slow = new THREE.Color(0xb9c9de), fast = new THREE.Color(COL.field);
    const arrows = samples
      .filter((x) => norm(x.f) > 1e-6)
      .map(({ at, f }) => ({ from: T(at), dir: T(f).multiplyScalar(this.s.arrowScale), color: slow.clone().lerp(fast, norm(f) / max) }));
    if (arrows.length) g.add(...instancedArrows(arrows, this.mat.arrow, 0.01));
  }

  private buildCurve() {
    const g = this.groups.curve;
    BaseScene.clear(g);
    const c = this.s.curve;
    if (!c) return;
    const pts = Array.from({ length: 121 }, (_, i) => T(c.c((2 * Math.PI * i) / 120, this.state.p)));
    g.add(BaseScene.tube(pts, 0.025, this.mat.curve, true));
    // Arrows showing the direction it goes round.
    for (const t of [0.4, 2.5, 4.6]) {
      const a = T(c.c(t, this.state.p)), b = T(c.c(t + 0.05, this.state.p));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 14), this.mat.curve);
      cone.position.copy(a);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
      g.add(cone);
    }
  }

  private buildProbe() {
    const g = this.groups.probe;
    BaseScene.clear(g);
    const at = this.state.probe;
    const dot0 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), this.mat.probe);
    dot0.position.copy(T(at));
    g.add(dot0, BaseScene.arrow(T(at), T(field(this.s, at)).multiplyScalar(this.s.arrowScale), this.mat.probe, 0.02));
    // A dashed drop to the floor, so the probe's height reads.
    const drop = new THREE.Line(new THREE.BufferGeometry().setFromPoints([T(at), T([at[0], at[1], 0])]), new THREE.LineDashedMaterial({ color: C.muted, dashSize: 0.08, gapSize: 0.06 }));
    drop.computeLineDistances();
    g.add(drop);

    const w = this.groups.wheel;
    BaseScene.clear(w);
    const wheel = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.1, 8), new THREE.MeshBasicMaterial({ color: C.ink }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 12), new THREE.MeshBasicMaterial({ color: C.ink }));
    tip.position.y = 0.58;
    wheel.add(rod, tip);
    const hub = new THREE.Group();
    // Four vanes, each in a plane through the axis.
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), this.mat.wheel);
      blade.position.set(0.19 * Math.cos((k * Math.PI) / 2), 0, 0.19 * Math.sin((k * Math.PI) / 2));
      blade.rotation.y = -(k * Math.PI) / 2;
      hub.add(blade);
    }
    wheel.add(hub);
    wheel.position.copy(T(at));
    wheel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T(this.state.axis).normalize());
    w.add(wheel);
    this.wheel = hub;
    if (this.puffT < 0) this.buildPuff(this.puffShape.points.map((q) => [q[0] + at[0], q[1] + at[1], q[2] + at[2]] as Vec3));
  }

  private buildPuff(points: Vec3[]) {
    const g = this.groups.puff;
    if (!this.puffMeshObj) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(points.length * 3), 3));
      geo.setIndex(this.puffShape.triangles.flat());
      this.puffMeshObj = new THREE.Mesh(geo, this.mat.puff);
      g.add(this.puffMeshObj);
    }
    const pos = this.puffMeshObj.geometry.getAttribute("position") as THREE.BufferAttribute;
    points.forEach((q, i) => {
      const v = T(q);
      pos.setXYZ(i, v.x, v.y, v.z);
    });
    pos.needsUpdate = true;
    this.puffMeshObj.geometry.computeVertexNormals();
    this.puffMeshObj.geometry.computeBoundingSphere();
  }

  /** At the surface point: r_u Δu and r_v Δv, the parallelogram they span, its normal, and the real patch it stands in for. */
  private buildElement() {
    const g = this.groups.element;
    BaseScene.clear(g);
    const P = this.s.patches[0];
    if (!P) return;
    const du = (P.u[1] - P.u[0]) / 10, dv = (P.v[1] - P.v[0]) / 10;
    // The patch starts at the point, or ends there at the far edge, so it stays on the surface.
    const u = Math.min(this.state.u, P.u[1] - du), v = Math.min(this.state.v, P.v[1] - dv), p = this.state.p;
    const [ru, rv] = partials(P, u, v, p);
    const at = P.r(u, v, p);
    const a = T(ru).multiplyScalar(du), b = T(rv).multiplyScalar(dv);
    const o = T(at);
    // The real patch, curved, from (u, v) to (u + Δu, v + Δv).
    const patch = new THREE.Mesh(BaseScene.grid((s, t) => T(P.r(u + du * s, v + dv * t, p)), 8, 8), this.mat.patch);
    const quad = new THREE.Mesh(
      new THREE.BufferGeometry().setFromPoints([o, o.clone().add(a), o.clone().add(b), o.clone().add(a), o.clone().add(a).add(b), o.clone().add(b)]),
      new THREE.MeshBasicMaterial({ color: C.pos, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthTest: false }),
    );
    const nn = T(cross(ru, rv)).multiplyScalar(du * dv);
    const nLen = nn.length();
    const nDir = nLen > 1e-9 ? nn.clone().multiplyScalar(Math.min(1.2, Math.max(0.5, nLen * 4)) / nLen) : nn;
    g.add(patch, quad, BaseScene.arrow(o, a, this.mat.ru, 0.014), BaseScene.arrow(o, b, this.mat.rv, 0.014), BaseScene.arrow(o, nDir, this.mat.n, 0.016));
    this.label(o.clone().add(a).add(new THREE.Vector3(0, 0.08, 0)), `$\\mathbf r_{${P.uTex}}\\,\\Delta ${P.uTex}$`, g, "scene-tag east");
    this.label(o.clone().add(b).add(new THREE.Vector3(0, 0.08, 0)), `$\\mathbf r_{${P.vTex}}\\,\\Delta ${P.vTex}$`, g, "scene-tag north");
    this.label(o.clone().add(nDir).add(new THREE.Vector3(0, 0.1, 0)), `$\\mathbf r_{${P.uTex}}\\times\\mathbf r_{${P.vTex}}$`, g, "scene-tag grad");
    g.traverse((x) => (x.renderOrder = 10));
  }

  private buildGround() {
    const g = this.groups.ground;
    const E = Math.ceil(this.s.extent);
    const grid: THREE.Vector3[] = [];
    for (let x = -E; x <= E + 1e-9; x += 0.5) {
      if (Math.abs(x) < 1e-9) continue;
      grid.push(V(x, -E), V(x, E), V(-E, x), V(E, x));
    }
    const top = Math.max(this.s.zRange[1], 1);
    const axes = [V(-E - 0.3, 0), V(E + 0.3, 0), V(0, -E - 0.3), V(0, E + 0.3), V(0, 0, Math.min(this.s.zRange[0], 0) - 0.2), V(0, 0, top + 0.4)];
    g.add(
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(grid), new THREE.LineBasicMaterial({ color: C.grid })),
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axes), new THREE.LineBasicMaterial({ color: C.axis })),
    );
    this.label(V(E + 0.55, 0), "x", g);
    this.label(V(0, E + 0.55), "y", g);
    this.label(V(0, 0, top + 0.65), "z", g);
  }

  // ---------- per frame ----------

  protected viewTarget() {
    const [z0, z1] = this.s.zRange;
    return V(0, 0, Math.max(0, (z0 + z1) / 2));
  }

  protected viewPosition(view: View) {
    const v = VIEWS[view];
    return this.orbit(this.viewTarget(), v.az, v.el, v.k * Math.max(2, this.s.extent));
  }

  protected tick(dt: number, glow: Map<FlowTarget, number>) {
    let moving = false;
    // The paddle wheel turns at half the curl along its axis.
    const w = spin(this.s, this.state.probe, this.state.axis);
    if (this.wheel && this.groups.wheel.visible && Math.abs(w) > 1e-4) {
      this.wheel.rotation.y += w * dt * 1.5;
      moving = true;
    }
    if (this.puffT >= 0 && this.puffT < 1) {
      this.puffT = Math.min(1, this.puffT + dt / PUFF_SHOW);
      const pts = this.puffPoints.map((q) => carry(this.s, q, this.puffT * PUFF_FLOW, 12));
      this.buildPuff(pts);
      if (this.puffT >= 1) {
        const v0 = meshVolume(this.puffPoints, this.puffShape.triangles);
        this.state.puff = meshVolume(pts, this.puffShape.triangles) / v0;
        this.emit({ kind: "puff", ratio: this.state.puff });
      }
      moving = true;
    }

    const hi = new THREE.Color(C.glow);
    this.mat.surface.emissive.copy(hi).multiplyScalar(0.4 * (glow.get("surface") ?? 0));
    for (const m of this.groups.surface.children) ((m as THREE.Mesh).material as THREE.MeshLambertMaterial).emissive?.copy(hi).multiplyScalar(0.4 * (glow.get("surface") ?? 0));
    this.mat.curve.color.set(COL.curve).lerp(hi, glow.get("curve") ?? 0);
    this.mat.probe.color.set(C.pos).lerp(hi, glow.get("probe") ?? 0);
    this.mat.wheel.color.set(C.pos).lerp(hi, glow.get("wheel") ?? 0);
    this.mat.puff.color.set(COL.puff).lerp(new THREE.Color(C.pos), glow.get("puff") ?? 0);
    this.mat.n.color.set(COL.n).lerp(hi, glow.get("element") ?? 0);
    this.mat.grid.opacity = 0.7 + 0.3 * (glow.get("grid") ?? 0);
    this.mat.arrow.emissive.copy(hi).multiplyScalar(0.5 * (glow.get("field") ?? 0));
    this.mat.normals.color.set(0xffffff).lerp(hi, glow.get("normals") ?? 0);
    return moving;
  }
}

/** Many arrows in two draw calls: shafts and heads as instanced meshes, coloured per arrow. */
function instancedArrows(arrows: { from: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color }[], mat: THREE.Material, width: number): THREE.Object3D[] {
  if (!arrows.length) return [];
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(width, width, 1, 6).translate(0, 0.5, 0), mat, arrows.length);
  const heads = new THREE.InstancedMesh(new THREE.ConeGeometry(width * 3.2, 1, 10).translate(0, 0.5, 0), mat, arrows.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3();
  arrows.forEach(({ from, dir, color }, i) => {
    const len = dir.length();
    if (len < 1e-6) {
      m.makeScale(0, 0, 0);
      shafts.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      return;
    }
    const head = Math.min(0.16, len * 0.4);
    q.setFromUnitVectors(up, dir.clone().normalize());
    shafts.setMatrixAt(i, m.compose(from, q, s.set(1, len - head, 1)));
    heads.setMatrixAt(i, m.compose(from.clone().addScaledVector(dir, (len - head) / len), q, s.set(1, head, 1)));
    shafts.setColorAt(i, color);
    heads.setColorAt(i, color);
  });
  return [shafts, heads];
}

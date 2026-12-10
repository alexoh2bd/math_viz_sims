import { ArrowDownUp, CircleDot, Crosshair, Move3d, Rotate3d, SlidersHorizontal, Wind } from "lucide";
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
  pushAlong,
  spin,
  unit,
  type Vec3,
} from "../../../shared/scenes/flow.ts";
import { arrowHead, BaseScene, C, fbm, type LessonScene, matte, PEN, smoothstep, type ToolUI, V } from "./base.ts";

const GRAB_PX = { mouse: 22, touch: 34 };
/** Seconds for the bead's lap round the curve. */
const LAP_SECONDS = 5;

/**
 * A soap film: thin-film colours (magenta, gold, green, blue) swirling slowly
 * over it as its thickness drifts, nearly clear face-on and brighter at
 * grazing angles, with a white sheen where it catches the sun.
 */
function filmMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uOpacity;
      varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(cameraPosition - vW);
        float c = abs(dot(n, v));
        float fres = pow(1.0 - c, 2.5);
        // Film thickness: thinner at the top as it drains, with slow swirls.
        float th = 1.6 + 0.9 * vW.y + 0.55 * sin(vW.x * 3.1 + uTime * 0.35 + sin(vW.z * 2.3 - uTime * 0.25) * 1.7)
                 + 0.35 * sin(vW.z * 4.7 + uTime * 0.5 + vW.x * 1.9);
        float path = th / max(0.35, c);
        vec3 col = 0.5 + 0.5 * cos(6.2832 * (path * vec3(0.9, 1.0, 1.15) + vec3(0.0, 0.33, 0.67)));
        col = mix(vec3(1.0), col, 0.85);
        vec3 sun = normalize(vec3(-6.0, 8.0, 3.0));
        float spec = pow(max(0.0, dot(reflect(-sun, n), v)), 40.0);
        float a = (0.1 + 0.55 * fres + 0.6 * spec) * uOpacity;
        gl_FragColor = vec4(col + spec, a);
        #include <colorspace_fragment>
      }`,
  });
}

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

const COL = { field: C.field, slow: 0xc8ccd2, plus: C.pos, minus: 0x4f80c0, zero: C.faint, curve: C.ink, ru: C.x, rv: C.y, n: C.z, puff: 0xf0c25e };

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
  private readonly puffShape = puffMesh([0, 0, 0], 0.25, 20, 32);
  private tools: ReadonlySet<string> = new Set();
  private paramSlider: HTMLElement | null = null;
  /** The bead on the curve: where it is, and its lap when it is sent round. */
  private lap: { t0: number; k: number; total: number; driven: boolean } | null = null;
  private lapTotal: number | null = null;
  private readonly bead = new THREE.Group();
  private readonly beadMat = matte({ color: 0xd2453a, roughness: 0.25, metalness: 0.1 });
  private readonly pushMat = new THREE.MeshBasicMaterial({ color: C.pos });
  private dragging: "bead" | "film" | null = null;
  private dragFrom = { y: 0, p: 0 };
  private hover: "bead" | "film" | null = null;
  private readonly filmKnob: THREE.Mesh;
  /** The real place, at the World end of the dial. */
  private readonly place = new THREE.Group();
  private readonly film = filmMaterial();
  private readonly meadowMat = matte({ vertexColors: true, roughness: 1, transparent: true, opacity: 0 });
  private readonly skirtMat = matte({ vertexColors: true, roughness: 1, transparent: true, opacity: 0 });
  private grass: THREE.InstancedMesh | null = null;
  private grassShader: { uniforms: { uTime: { value: number } } } | null = null;
  private seeds: THREE.InstancedMesh | null = null;
  private seedPos: Vec3[] = [];
  private seedAge: number[] = [];
  private readonly vaneMats = [0xe8483d, 0xf3b62f, 0x3d86d8, 0x4fae5b].map((c) => matte({ color: C.pos, roughness: 0.5, side: THREE.DoubleSide, userData: { world: c } }));
  private readonly mat: Record<"arrow" | "surface" | "probe" | "puff" | "wheel" | "rod" | "curve" | "normals", THREE.MeshStandardMaterial> &
    Record<"ru" | "rv" | "n" | "patch", THREE.MeshBasicMaterial>;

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

    this.mat = {
      // The field is the backdrop: thin, grey and see-through, so what's in it stands out.
      arrow: matte({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }),
      surface: matte({ transparent: true, opacity: 0.74, side: THREE.DoubleSide, depthWrite: false }),
      probe: matte({ color: C.pos, roughness: 0.5 }),
      puff: matte({ color: COL.puff, transparent: true, opacity: 0.82, roughness: 0.55 }),
      curve: matte({ color: COL.curve }),
      ru: new THREE.MeshBasicMaterial({ color: COL.ru, depthTest: false }),
      rv: new THREE.MeshBasicMaterial({ color: COL.rv, depthTest: false }),
      n: new THREE.MeshBasicMaterial({ color: COL.n, depthTest: false }),
      wheel: matte({ color: C.pos, roughness: 0.55 }),
      rod: matte({ color: C.ink, roughness: 0.6 }),
      patch: new THREE.MeshBasicMaterial({ color: C.muted, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthTest: false }),
      normals: matte({ color: 0xffffff, roughness: 0.6 }),
    };

    this.controls.minDistance = 2;
    this.controls.maxDistance = 40;

    this.buildGround();
    this.buildField();
    this.buildCurve();
    this.rebuild();
    this.buildProbe();
    this.filmKnob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), matte({ color: C.ink, roughness: 0.4 }));
    this.filmKnob.userData.noGlow = true;
    this.groups.surface.parent!.add(this.filmKnob);
    this.state.bead = 0.6;
    this.groups.bead.add(this.bead);
    this.buildBead();
    if (this.s.world) {
      this.buildWorld();
      this.enableShadows(this.s.extent * 1.9);
    }
    this.listenForDrags();
    this.startWorld(this.s.world?.start ?? 0);
    this.start();
  }

  protected supportsWorld() {
    return !!this.s.world;
  }

  // ---------- the lesson page's API ----------

  setTools(tools: ReadonlySet<string>) {
    this.tools = tools;
    this.poseKnob();
  }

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
    if (tools.has("bead") && s.curve) {
      const b = ui.button("Let the bead go", CircleDot, () => this.runLap());
      b.dataset.tip = "Or drag the bead along the hoop to feel the push";
      out.push(b);
    }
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
      this.paramSlider = ui.slider(name[0]!.toUpperCase() + name.slice(1), SlidersHorizontal, { min: P.range[0], max: P.range[1], step: (P.range[1] - P.range[0]) / 200, value: this.state.p }, (v) => this.setParam(v), (v) => v.toFixed(2));
      out.push(this.paramSlider);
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
    if (on.has("lap") && s.curve) {
      const t = this.state.bead ?? 0;
      items.push(["Push on the bead, $\\mathbf F\\cdot\\mathbf T$", pushAlong(s, t, this.state.p).toFixed(2)]);
      items.push(["Push added up so far", this.lap ? this.lap.total.toFixed(3) : this.lapTotal !== null ? this.lapTotal.toFixed(3) : "let it go"]);
    }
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
      ...(s.curve ? [`circulation round ${s.curve.name}: ${this.circ.toFixed(3)}`, `bead at t = ${(this.state.bead ?? 0).toFixed(2)}, pushed along at F · T = ${pushAlong(s, this.state.bead ?? 0, st.p).toFixed(2)}${this.lap ? `, going round (${this.lap.total.toFixed(2)} so far)` : this.lapTotal !== null ? `; last lap added up to ${this.lapTotal.toFixed(3)}` : ""}`] : []),
      ...(s.world ? [`World ↔ Math dial at ${this.worldT.toFixed(2)} (1 the real place: ${s.world.place})`] : []),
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
    else if (a.type === "lap") this.runLap();
  }

  /** Sends the bead once round the curve from where it is, the field's push added up as it goes. */
  runLap() {
    if (!this.s.curve) return;
    this.visible.add("bead");
    this.applyVisibility();
    this.lap = { t0: this.state.bead ?? 0, k: 0, total: 0, driven: this.driving > 0 };
    this.lapTotal = null;
    this.invalidate();
  }

  setBead(t: number) {
    const T2 = 2 * Math.PI;
    this.state.bead = ((t % T2) + T2) % T2;
    this.buildBead();
    this.emit({ kind: "bead", t: this.state.bead, push: pushAlong(this.s, this.state.bead, this.state.p) });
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
    this.buildBead();
    this.poseKnob();
    // Raised by hand on the film: the slider follows.
    const input = this.paramSlider?.querySelector("input");
    if (input && document.activeElement !== input) {
      input.value = String(this.state.p);
      const out = this.paramSlider!.querySelector("output");
      if (out) out.textContent = this.state.p.toFixed(2);
    }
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
      const geo = BaseScene.grid((a, b) => T(this.patchPoint(P, a, b)), 48, 48);
      g.add(new THREE.Mesh(geo, m));
      if (this.s.world) {
        // The same surface as a soap film on the wire.
        geo.computeVertexNormals();
        const film = new THREE.Mesh(geo, this.film);
        film.renderOrder = 4;
        film.userData.noGlow = true;
        g.add(film);
      }
      // Parameter lines: u fixed, and v fixed.
      const pts: THREE.Vector3[] = [];
      const lines = 10, n = 48;
      for (let k = 0; k <= lines; k++) {
        for (let i = 0; i < n; i++) {
          pts.push(T(this.patchPoint(P, k / lines, i / n)), T(this.patchPoint(P, k / lines, (i + 1) / n)));
          pts.push(T(this.patchPoint(P, i / n, k / lines)), T(this.patchPoint(P, (i + 1) / n, k / lines)));
        }
      }
      grid.add(this.segments(pts, { color: C.muted, width: PEN.hair, opacity: 0.4 }));
    }
    this.worldTag("surface", this.topOfSurface().clone().add(new THREE.Vector3(0.35, 0.18, 0)), g);
    this.styleForWorld();
  }

  /** The highest point of the first surface: where the film is grabbed, and its name tag goes. */
  private topOfSurface() {
    const P = this.s.patches[0];
    if (!P) return new THREE.Vector3();
    let best = T(this.patchPoint(P, 0, 0));
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const q = T(this.patchPoint(P, i / 8, j / 8));
      if (q.y > best.y + 1e-6) best = q;
    }
    return best;
  }

  /** A name tag in both worlds for a layer, if the lesson names it: the place's words over the maths. */
  private worldTag(layer: FlowLayer, at: THREE.Vector3, g: THREE.Group) {
    const t = this.s.world?.tags?.[layer];
    if (!t) return;
    const o = this.label(at, "", g, `scene-tag world-${layer}`);
    this.dualTag(o.element, t[0], t[1]);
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
    if (arrows.length) g.add(...BaseScene.arrows(arrows, this.mat.normals, 0.01));
  }

  /** The field's arrows on a grid through the box, coloured and sized by speed. */
  private buildField() {
    const g = this.groups.field;
    BaseScene.clear(g);
    if (!this.s.F) return;
    const E = this.s.extent, [z0, z1] = this.s.zRange;
    // Sparse: enough to see the flow, not so many it hides what's in it.
    const n = 4, nz = 3;
    const samples: { at: Vec3; f: Vec3 }[] = [];
    let max = 1e-9;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= nz; k++) {
      const at: Vec3 = [lerp(-E, E, i / n), lerp(-E, E, j / n), lerp(z0, z1, k / nz)];
      const f = field(this.s, at);
      max = Math.max(max, norm(f));
      samples.push({ at, f });
    }
    const slow = new THREE.Color(COL.slow), fast = new THREE.Color(COL.field);
    const arrows = samples
      .filter((x) => norm(x.f) > 1e-6)
      .map(({ at, f }) => ({ from: T(at), dir: T(f).multiplyScalar(this.s.arrowScale), color: slow.clone().lerp(fast, norm(f) / max) }));
    if (arrows.length) g.add(...BaseScene.arrows(arrows, this.mat.arrow, 0.008));
  }

  private buildCurve() {
    const g = this.groups.curve;
    BaseScene.clear(g);
    const c = this.s.curve;
    if (!c) return;
    const pts = Array.from({ length: 121 }, (_, i) => T(c.c((2 * Math.PI * i) / 120, this.state.p)));
    const wire = BaseScene.tube(pts, 0.014, this.mat.curve, true);
    wire.castShadow = true;
    g.add(wire);
    // Arrowheads showing the direction it goes round.
    const [head, radius] = arrowHead(1, 0.022);
    for (const t of [0.4, 2.5, 4.6]) {
      const a = T(c.c(t, this.state.p)), b = T(c.c(t + 0.05, this.state.p));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, head, 18), this.mat.curve);
      cone.position.copy(a);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
      cone.userData.arrow = true;
      g.add(cone);
    }
    this.worldTag("curve", T(c.c(4.1, this.state.p)).add(new THREE.Vector3(0, 0.16, 0)), g);
    this.styleForWorld();
  }

  /** The bead on the curve, and an arrow for the field's push along the curve there. */
  private buildBead() {
    const c = this.s.curve;
    BaseScene.clear(this.bead);
    if (!c) return;
    const t = this.state.bead ?? 0, p = this.state.p;
    const at = T(c.c(t, p)), ahead = T(c.c(t + 1e-3, p)).sub(at).normalize();
    const ball = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.045, 16, 28), this.beadMat);
    ball.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ahead);
    ball.position.copy(at);
    ball.castShadow = true;
    const push = pushAlong(this.s, t, p);
    this.pushMat.color.set(push >= 0 ? C.pos : COL.minus);
    if (Math.abs(push) > 1e-3) this.bead.add(BaseScene.arrow(at.clone().add(new THREE.Vector3(0, 0.07, 0)), ahead.clone().multiplyScalar(0.45 * push), this.pushMat, 0.018));
    this.bead.add(ball);
    this.worldTag("bead", at.clone().add(new THREE.Vector3(0, 0.2, 0)), this.bead);
  }

  /** The knob for raising the surface by hand, while its parameter is live. */
  private poseKnob() {
    const on = this.tools.has("param") && !!this.s.param && this.s.patches.length > 0;
    this.filmKnob.visible = on;
    if (on) this.filmKnob.position.copy(this.topOfSurface()).add(new THREE.Vector3(0, 0.03, 0));
    const hot = this.hover === "film" || this.dragging === "film";
    this.filmKnob.scale.setScalar(hot ? 1.35 : 1);
    this.invalidate();
  }

  /** The curve's parameter nearest the pointer on the page. */
  private nearestT(e: PointerEvent): { t: number; px: number } | null {
    const c = this.s.curve;
    if (!c) return null;
    let best: { t: number; px: number } | null = null;
    for (let i = 0; i < 360; i++) {
      const t = (2 * Math.PI * i) / 360;
      const q = this.onPage(T(c.c(t, this.state.p)));
      if (!q) continue;
      const d = Math.hypot(q.x - e.clientX, q.y - e.clientY);
      if (!best || d < best.px) best = { t, px: d };
    }
    return best;
  }

  /** Dragging the bead along the curve, and the film up and down by its knob. */
  private listenForDrags() {
    const canvas = this.canvas;
    const reach = (e: PointerEvent) => (e.pointerType === "touch" ? GRAB_PX.touch : GRAB_PX.mouse);
    const grabbable = (e: PointerEvent): "bead" | "film" | null => {
      if (this.filmKnob.visible) {
        const q = this.onPage(this.filmKnob.position);
        if (q && Math.hypot(q.x - e.clientX, q.y - e.clientY) < reach(e)) return "film";
      }
      if (this.tools.has("bead") && this.s.curve && this.visible.has("bead") && !this.lap) {
        const q = this.onPage(T(this.s.curve.c(this.state.bead ?? 0, this.state.p)));
        if (q && Math.hypot(q.x - e.clientX, q.y - e.clientY) < reach(e)) return "bead";
      }
      return null;
    };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        const g = grabbable(e);
        if (!g) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        this.dragging = g;
        this.dragFrom = { y: e.clientY, p: this.state.p };
        this.controls.enabled = false;
        canvas.style.cursor = "grabbing";
        this.poseKnob();
      },
      { capture: true },
    );
    canvas.addEventListener("pointermove", (e) => {
      if (this.dragging === "bead") {
        const n = this.nearestT(e);
        if (n) this.setBead(n.t);
        return;
      }
      if (this.dragging === "film" && this.s.param) {
        const [lo, hi] = this.s.param.range;
        this.setParam(this.dragFrom.p + ((this.dragFrom.y - e.clientY) / 220) * (hi - lo));
        return;
      }
      if (e.buttons) return;
      const h = grabbable(e);
      if (h !== this.hover) {
        this.hover = h;
        this.poseKnob();
      }
      canvas.style.cursor = h ? "grab" : "";
    });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = null;
      this.controls.enabled = true;
      canvas.style.cursor = "grab";
      this.poseKnob();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  private buildProbe() {
    const g = this.groups.probe;
    BaseScene.clear(g);
    const at = this.state.probe;
    const dot0 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 16), this.mat.probe);
    dot0.position.copy(T(at));
    g.add(dot0, BaseScene.arrow(T(at), T(field(this.s, at)).multiplyScalar(this.s.arrowScale), this.mat.probe, 0.016));
    // A dashed drop to the floor and a shadow there, so the probe's height reads.
    g.add(this.segments([T(at), T([at[0], at[1], 0])], { color: C.muted, width: PEN.fine, dashed: true, opacity: 0.7 }));
    this.contactShadow(at[0], at[1], 0.12, 0.12, 0, 0.3, g);

    const w = this.groups.wheel;
    BaseScene.clear(w);
    const wheel = new THREE.Group();
    const [head, radius] = arrowHead(1, 0.012);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1 - head, 12), this.mat.rod);
    rod.position.y = -head / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(radius, head, 18), this.mat.rod);
    tip.position.y = 0.55 - head / 2;
    wheel.add(rod, tip);
    const hub = new THREE.Group();
    hub.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 20), this.mat.rod));
    // Four solid vanes with rounded edges, each in a plane through the axis.
    const vane = new THREE.BoxGeometry(0.3, 0.22, 0.014);
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(vane, this.s.world ? this.vaneMats[k]! : this.mat.wheel);
      blade.castShadow = true;
      blade.position.set(0.18 * Math.cos((k * Math.PI) / 2), 0, -0.18 * Math.sin((k * Math.PI) / 2));
      blade.rotation.y = (k * Math.PI) / 2;
      hub.add(blade);
    }
    wheel.add(hub);
    wheel.position.copy(T(at));
    wheel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T(this.state.axis).normalize());
    w.add(wheel);
    this.wheel = hub;
    this.worldTag("wheel", T(at).add(new THREE.Vector3(0, 0.62, 0)), w);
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
    g.add(this.polyline([o, o.clone().add(a), o.clone().add(a).add(b), o.clone().add(b)], { color: C.posInk, width: PEN.fine, closed: true, onTop: true }));
    const nn = T(cross(ru, rv)).multiplyScalar(du * dv);
    const nLen = nn.length();
    const nDir = nLen > 1e-9 ? nn.clone().multiplyScalar(Math.min(1.2, Math.max(0.5, nLen * 4)) / nLen) : nn;
    g.add(patch, quad, BaseScene.arrow(o, a, this.mat.ru, 0.012), BaseScene.arrow(o, b, this.mat.rv, 0.012), BaseScene.arrow(o, nDir, this.mat.n, 0.014));
    this.label(o.clone().add(a).add(new THREE.Vector3(0, 0.08, 0)), `$\\mathbf r_{${P.uTex}}\\,\\Delta ${P.uTex}$`, g, "scene-tag east");
    this.label(o.clone().add(b).add(new THREE.Vector3(0, 0.08, 0)), `$\\mathbf r_{${P.vTex}}\\,\\Delta ${P.vTex}$`, g, "scene-tag north");
    this.label(o.clone().add(nDir).add(new THREE.Vector3(0, 0.1, 0)), `$\\mathbf r_{${P.uTex}}\\times\\mathbf r_{${P.vTex}}$`, g, "scene-tag grad");
    g.traverse((x) => (x.renderOrder = 10));
  }

  // ---------- the real place ----------

  /** A round of meadow cut out like a turf, grass that sways, a pole, and seeds riding the wind. */
  private buildWorld() {
    const w = this.s.world!;
    const E = this.s.extent, R = E * 1.7, top = -0.03, base = -0.32;
    const meadow = BaseScene.grid((a, b) => {
      const th = 2 * Math.PI * a, r = R * b;
      return V(r * Math.cos(th), r * Math.sin(th), top);
    }, 120, 24, (a, b) => {
      const th = 2 * Math.PI * a, r = R * b, x = r * Math.cos(th), y = r * Math.sin(th);
      const n = fbm(x * 1.3 + 3, y * 1.3), f = fbm(x * 5, y * 5 + 9);
      const c = new THREE.Color(0x7ea852).lerp(new THREE.Color(0x5d8a3b), n).lerp(new THREE.Color(0x9cb860), 0.35 * f);
      // Short, sunlit lawn inside the hoop.
      return this.s.curve && Math.hypot(x, y) < 1.02 ? c.lerp(new THREE.Color(0xa8c472), 0.45) : c;
    });
    const ground = new THREE.Mesh(meadow, this.meadowMat);
    ground.receiveShadow = true;
    // The turf's edge: soil under the grass, darker lower down.
    const skirt = BaseScene.grid((a, b) => {
      const th = 2 * Math.PI * a;
      return V(R * Math.cos(th), R * Math.sin(th), base + (top - base) * b);
    }, 120, 1, (_a, b) => new THREE.Color(b > 0.85 ? 0x5d7f3a : b > 0.5 ? 0x7a5c3e : 0x5e4632));
    const side = new THREE.Mesh(skirt, this.skirtMat);
    this.place.add(ground, side);
    this.contactShadow(0, 0, R * 1.15, R * 1.15, base, 0.22, this.place);

    // Grass: thin blades, each its own green, bending in the wind; kept off the wire so it stays in sight.
    const curvePts = this.s.curve ? Array.from({ length: 90 }, (_, i) => this.s.curve!.c((2 * Math.PI * i) / 90, 0)) : [];
    const inside = (x: number, y: number) => {
      // Point in the curve's outline seen from above (a crossing count).
      let odd = false;
      for (let i = 0, j = curvePts.length - 1; i < curvePts.length; j = i++) {
        const a = curvePts[i]!, b = curvePts[j]!;
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
      }
      return odd;
    };
    const n = 4200;
    const blade = new THREE.ConeGeometry(0.007, 0.15, 3).translate(0, 0.075, 0);
    const mat = matte({ color: 0xffffff, roughness: 0.9 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = { value: 0 };
      this.grassShader = sh as unknown as { uniforms: { uTime: { value: number } } };
      sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float bend = position.y * position.y * 9.0;
        transformed.x += bend * (0.35 + 0.25 * sin(uTime * 1.9 + ip.x * 2.7 + ip.z * 1.9));
        transformed.z += bend * 0.25 * sin(uTime * 1.4 + ip.z * 3.1);`,
      );
    };
    const grass = new THREE.InstancedMesh(blade, mat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    let k = 0;
    for (let tries = 0; k < n && tries < n * 3; tries++) {
      const r = R * 0.98 * Math.sqrt(Math.random()), th = Math.random() * 2 * Math.PI;
      const x = r * Math.cos(th), y = r * Math.sin(th);
      // The hoop lies in a mown clearing, so a film across it is never pierced by grass.
      if (inside(x, y) || curvePts.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.09 && Math.abs(p[2]) < 0.2)) continue;
      const h = 0.6 + 0.8 * Math.random() * (0.6 + 0.6 * fbm(x * 2, y * 2));
      q.setFromEuler(new THREE.Euler(0.25 * (Math.random() - 0.5), Math.random() * 6.3, 0.25 * (Math.random() - 0.5)));
      m.compose(V(x, y, top), q, new THREE.Vector3(1, h, 1));
      grass.setMatrixAt(k, m);
      grass.setColorAt(k, c.set(0x5f8f38).lerp(new THREE.Color(0xa9c25e), Math.random() * 0.8));
      k++;
    }
    grass.count = k;
    grass.receiveShadow = true;
    grass.userData.noGlow = true;
    this.grass = grass;
    this.place.add(grass);

    // The pole the wind swirls round.
    if (w.pole) {
      const H = this.s.zRange[1] + 0.35;
      const pole = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, H, 16).translate(0, H / 2, 0), matte({ color: 0xf2efe8, roughness: 0.5 }));
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 18, 12), matte({ color: 0xd8a640, roughness: 0.3, metalness: 0.7 }));
      cap.position.y = H;
      for (const o of [shaft, cap]) o.castShadow = true;
      pole.add(shaft, cap);
      pole.position.y = top;
      pole.userData.pole = true;
      this.place.add(pole);
    }

    // Dandelion seeds carried by the wind: a tuft of fluff over a tiny seed.
    if (this.s.F) {
      const ns = 150;
      const tuft = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.03, 10, 6, 0, 2 * Math.PI, 0, Math.PI / 2.4),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
        ns,
      );
      tuft.castShadow = true;
      tuft.frustumCulled = false;
      tuft.userData.noGlow = true;
      this.seeds = tuft;
      for (let i = 0; i < ns; i++) {
        this.seedPos.push(this.spawnSeed());
        this.seedAge.push(Math.random() * 8);
      }
      this.place.add(tuft);
    }
    this.worldTag("field", V(-E * 0.95, E * 0.95, this.s.zRange[1] * 0.85), this.groups.field);
    this.scene.add(this.place);
  }

  private spawnSeed(): Vec3 {
    const E = this.s.extent, r = E * 1.4 * Math.sqrt(Math.random()), th = Math.random() * 2 * Math.PI;
    return [r * Math.cos(th), r * Math.sin(th), 0.08 + Math.random() * (this.s.zRange[1] * 0.8)];
  }

  private blowSeeds(dt: number) {
    if (!this.seeds || !this.seeds.visible) return;
    const E = this.s.extent * 1.6, m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const k = smoothstep(0.3, 0.9, this.worldT);
    for (let i = 0; i < this.seedPos.length; i++) {
      let p = this.seedPos[i]!;
      const f = field(this.s, p), sp = norm(f);
      // Carried by the wind, slowed so they drift, with a little flutter of their own.
      const g = sp > 1e-9 ? Math.min(1.4, sp) / sp : 0;
      p = [p[0] + f[0] * g * dt * 0.6, p[1] + f[1] * g * dt * 0.6, p[2] + (f[2] * g * 0.6 - 0.04 + 0.05 * Math.sin(this.clock3 * 3 + i)) * dt];
      this.seedAge[i]! += dt;
      if (Math.hypot(p[0], p[1]) > E || p[2] < 0.02 || p[2] > this.s.zRange[1] + 0.4 || this.seedAge[i]! > 9 + (i % 4)) {
        p = this.spawnSeed();
        this.seedAge[i] = 0;
      }
      this.seedPos[i] = p;
      const life = Math.min(1, this.seedAge[i]! / 0.8);
      q.setFromEuler(new THREE.Euler(0.3 * Math.sin(this.clock3 + i), i, 0.3 * Math.cos(this.clock3 * 1.3 + i)));
      const sc = Math.max(0.001, k * life);
      m.compose(T(p), q, new THREE.Vector3(sc, sc, sc));
      this.seeds.setMatrixAt(i, m);
    }
    this.seeds.instanceMatrix.needsUpdate = true;
  }

  private clock3 = 0;

  protected onWorld(t: number) {
    if (!this.s.world) return;
    // A light green wash first, then solid turf; the grass and its soil edge only once the turf is solid.
    const ground = 0.35 * smoothstep(0, 0.4, t) + 0.65 * smoothstep(0.45, 0.85, t);
    this.meadowMat.opacity = ground;
    this.meadowMat.depthWrite = ground > 0.98;
    this.skirtMat.opacity = smoothstep(0.6, 0.9, t);
    this.skirtMat.depthWrite = this.skirtMat.opacity > 0.98;
    for (const o of this.place.children) {
      if (o.userData.pole) {
        o.visible = t > 0.2;
        o.scale.y = Math.max(0.001, smoothstep(0.2, 0.85, t));
      }
    }
    if (this.grass) {
      this.grass.visible = t > 0.5;
      this.grass.scale.y = Math.max(0.001, smoothstep(0.5, 0.95, t));
    }
    if (this.seeds) this.seeds.visible = t > 0.3;
    // The floor's axes step back too: in a meadow, a line up the middle would read as a pole.
    this.groups.ground.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || Array.isArray(m) || o.userData.noGlow === undefined && m.type === "MeshBasicMaterial" && (m as THREE.MeshBasicMaterial).map) return;
      m.userData.baseOpacity ??= m.opacity;
      m.transparent = true;
      m.opacity = (m.userData.baseOpacity as number) * (1 - 0.85 * t);
    });
    this.styleForWorld();
  }

  /** The maths steps back as the place comes in: arrows and grid fade, the curve turns to brass wire, the film takes over from the sheet. */
  private styleForWorld() {
    const t = this.s.world ? this.worldT : 0;
    if (!this.s.world) return;
    for (const o of this.groups.surface.children) {
      const m = (o as THREE.Mesh).material as THREE.Material;
      if (m instanceof THREE.MeshStandardMaterial) {
        m.opacity = 0.74 * (1 - smoothstep(0.2, 0.9, t));
        m.visible = m.opacity > 0.01;
      }
    }
    this.film.uniforms.uOpacity!.value = smoothstep(0.2, 0.9, t);
    this.groups.grid.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !Array.isArray(m)) {
        m.transparent = true;
        m.opacity = 0.4 * (1 - t);
      }
    });
    this.mat.normals.transparent = true;
    this.mat.normals.opacity = 1 - 0.8 * t;
    this.mat.arrow.opacity = 0.6 * (1 - 0.85 * t);
    this.mat.curve.metalness = 0.85 * t;
    this.mat.curve.roughness = 0.6 - 0.3 * t;
    for (const o of this.groups.curve.children) if (o.userData.arrow) o.visible = t < 0.6;
    this.vaneMats.forEach((m) => m.color.set(C.pos).lerp(new THREE.Color(m.userData.world as number), t));
    this.mat.rod.color.set(C.ink).lerp(new THREE.Color(0x9a6b3f), t);
    this.invalidate();
  }

  private buildGround() {
    const E = Math.ceil(this.s.extent);
    this.drawFloor({ extent: E, axes: { z: [Math.min(this.s.zRange[0], 0) - 0.2, Math.max(this.s.zRange[1], 1) + 0.1] } });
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
    this.clock3 += dt;
    if (this.s.world && this.worldT > 0.01) {
      this.film.uniforms.uTime!.value = this.clock3;
      if (this.grassShader) this.grassShader.uniforms.uTime.value = this.clock3;
      this.blowSeeds(dt);
      moving = true;
    }
    if (this.lap && this.s.curve) {
      // The bead goes round once; the push along each little step adds up to the circulation.
      const L = this.lap, c = this.s.curve.c, p = this.state.p;
      const k1 = Math.min(1, L.k + dt / LAP_SECONDS);
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const a = L.t0 + 2 * Math.PI * (L.k + ((k1 - L.k) * i) / steps), b = L.t0 + 2 * Math.PI * (L.k + ((k1 - L.k) * (i + 1)) / steps);
        L.total += dot(field(this.s, c((a + b) / 2, p)), [c(b, p)[0] - c(a, p)[0], c(b, p)[1] - c(a, p)[1], c(b, p)[2] - c(a, p)[2]]);
      }
      L.k = k1;
      this.state.bead = (L.t0 + 2 * Math.PI * k1) % (2 * Math.PI);
      this.buildBead();
      const n = Math.max(2, Math.ceil(120 * k1));
      const trail = Array.from({ length: n }, (_, i) => T(c(L.t0 + (2 * Math.PI * k1 * i) / (n - 1), p)).add(new THREE.Vector3(0, 0.035, 0)));
      this.bead.add(this.polyline(trail, { color: C.pos, width: PEN.bold, opacity: 0.85 }));
      if (k1 >= 1) {
        this.lapTotal = L.total;
        this.lap = null;
        this.emit({ kind: "lap", circulation: this.lapTotal }, L.driven);
      }
      moving = true;
    }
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
    for (const m of this.groups.surface.children) ((m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.emissive?.copy(hi).multiplyScalar(0.4 * (glow.get("surface") ?? 0));
    this.mat.curve.color.set(COL.curve).lerp(new THREE.Color(0xc9a04a), this.s.world ? this.worldT : 0).lerp(hi, glow.get("curve") ?? 0);
    this.beadMat.color.set(0xd2453a).lerp(hi, glow.get("bead") ?? 0);
    this.mat.probe.color.set(C.pos).lerp(hi, glow.get("probe") ?? 0);
    this.mat.wheel.color.set(C.pos).lerp(hi, glow.get("wheel") ?? 0);
    this.mat.puff.color.set(COL.puff).lerp(new THREE.Color(C.pos), glow.get("puff") ?? 0);
    this.mat.n.color.set(COL.n).lerp(hi, glow.get("element") ?? 0);
    this.glowGroup(this.groups.grid, glow.get("grid") ?? 0);
    this.mat.arrow.emissive.copy(hi).multiplyScalar(0.5 * (glow.get("field") ?? 0));
    this.mat.normals.color.set(0xffffff).lerp(hi, glow.get("normals") ?? 0);
    return moving;
  }
}

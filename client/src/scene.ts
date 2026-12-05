import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { circulationAlongCircle, curl, curlVolumeOverDisk } from "../../shared/fieldmath.ts";
import type { Layer, Lesson, SceneAction, SceneState, Target, View } from "../../shared/lesson.ts";

/** Maths coordinates (x, y, height z) to three.js (x right, y up, -z away). */
const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, z, -y);

// Warm neutrals with one coral accent, matching the page.
const C = {
  grid: 0xe6e2dc,
  axis: 0xb4ada4,
  arrowIn: 0x2a2723,
  arrowOut: 0xc9c3ba,
  region: 0xebe6df,
  ink: 0x1c1c1c,
  pos: 0xfa7046,
  neu: 0xfdeee6,
  walk: 0xf2b705,
  ringA: 0xfa7046,
  ringB: 0xffb39c,
};

export type SceneChange =
  | { kind: "probe"; x: number; y: number; curl: number }
  | { kind: "radius"; value: number }
  | { kind: "rings"; value: number }
  | { kind: "walk_start" }
  | { kind: "walk_done"; circulation: number };

const VIEWS: Record<View, { az: number; el: number; dist: number }> = {
  default: { az: -0.6, el: 0.62, dist: 10.5 },
  top: { az: 0, el: 1.5, dist: 10.5 },
  side: { az: -0.35, el: 0.28, dist: 9.5 },
};

/** The rings leave out a wedge facing the default camera, so their cross-sections show. */
const RING_CUT = { width: Math.PI / 3, start: VIEWS.default.az + Math.PI / 6 };

const WALK_SECONDS = 6;
const MAX_PROBES = 8;

export class MathScene {
  readonly state: SceneState;
  /** Full-loop line integral and curl volume for the current radius. */
  circulation = 0;
  volume = 0;
  /** Line integral collected so far by the walker. */
  walked = 0;

  private readonly lesson: Lesson;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly groups = {} as Record<Layer | "ground" | "marks", THREE.Group>;
  private readonly visible = new Set<Layer>();
  private readonly listeners: ((c: SceneChange) => void)[] = [];
  private readonly cmax: number;
  private cum: Float64Array = new Float64Array(1);
  private probeTool = false;
  private wheels: { obj: THREE.Object3D; omega: number }[] = [];
  private walker: THREE.Mesh;
  private walking = false;
  private camTween: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; t: number } | null = null;
  private pulses: { target: Target; t: number }[] = [];
  private readonly mat = {
    arrowIn: new THREE.MeshBasicMaterial({ color: C.arrowIn, side: THREE.DoubleSide }),
    arrowOut: new THREE.MeshBasicMaterial({ color: C.arrowOut, side: THREE.DoubleSide }),
    region: new THREE.MeshBasicMaterial({ color: C.region, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false }),
    edge: new THREE.MeshBasicMaterial({ color: C.ink }),
    solid: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
    wall: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.14, depthWrite: false }),
    ringA: new THREE.MeshLambertMaterial({ color: C.ringA, side: THREE.DoubleSide }),
    ringB: new THREE.MeshLambertMaterial({ color: C.ringB, side: THREE.DoubleSide }),
    wheel: new THREE.MeshLambertMaterial({ color: C.ink }),
    wheelHi: new THREE.MeshLambertMaterial({ color: C.walk }),
  };

  constructor(host: HTMLElement, lesson: Lesson) {
    this.lesson = lesson;
    this.state = { radius: lesson.region.radius, probes: [], rings: 6, walk: { progress: 0, laps: 0 } };
    this.cmax = this.maxCurl();

    const canvas = document.createElement("canvas");
    host.append(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "labels";
    host.append(this.labels.domElement);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(this.fit().target);
    this.controls.enableDamping = true;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 20;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.camera.position.copy(this.viewPosition("default"));

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xf3ebe4, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(4, 9, 5);
    this.scene.add(sun);

    for (const name of ["ground", "marks", "arrows", "region", "boundary", "wheels", "solid", "rings", "walker"] as const) {
      this.groups[name] = new THREE.Group();
      this.scene.add(this.groups[name]);
    }
    this.walker = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), new THREE.MeshBasicMaterial({ color: C.walk }));
    this.groups.walker.add(this.walker);

    this.buildGround();
    this.rebuildForRadius();
    this.listenForProbes(canvas);

    new ResizeObserver(() => this.resize(host)).observe(host);
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      this.frame(Math.min(0.05, (now - last) / 1000));
      last = now;
    });
  }

  // ---------- public API: what steps (and later the tutor) can do ----------

  onChange(fn: (c: SceneChange) => void) {
    this.listeners.push(fn);
  }

  setLayers(layers: Layer[]) {
    this.visible.clear();
    for (const l of layers) this.visible.add(l);
    this.applyVisibility();
  }

  setView(view: View) {
    this.apply({ type: "camera", view });
  }

  enableProbes(on: boolean) {
    this.probeTool = on;
  }

  apply(action: SceneAction) {
    switch (action.type) {
      case "showLayer":
        if (action.on) this.visible.add(action.layer);
        else this.visible.delete(action.layer);
        this.applyVisibility();
        break;
      case "highlight":
        this.pulses.push({ target: action.target, t: 0 });
        break;
      case "annotate":
        this.annotate(action.at, action.text);
        break;
      case "setRadius":
        this.setRadius(action.value);
        break;
      case "camera":
        this.moveCamera(this.viewPosition(action.view), this.fit().target);
        break;
      case "readout":
        break; // readouts are page UI, handled by the step runner
    }
  }

  clearMarks() {
    for (const c of [...this.groups.marks.children]) {
      c.removeFromParent();
      if (c instanceof CSS2DObject) c.element.remove();
    }
  }

  setRadius(value: number) {
    const [lo, hi] = this.lesson.region.radiusRange;
    const before = this.fit();
    this.state.radius = Math.min(hi, Math.max(lo, value));
    this.rebuildForRadius();
    // Keep the whole bowl in frame: same viewing direction, zoomed by how much it grew.
    const after = this.fit();
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(after.scale / before.scale);
    this.moveCamera(after.target.clone().add(offset), after.target);
    this.emit({ kind: "radius", value: this.state.radius });
  }

  clearProbes() {
    this.state.probes = [];
    this.placeWheels();
  }

  setRings(n: number) {
    this.state.rings = n;
    this.buildRings();
    this.emit({ kind: "rings", value: n });
  }

  startWalk() {
    this.state.walk.progress = 0;
    this.walked = 0;
    this.walking = true;
    this.emit({ kind: "walk_start" });
  }

  /** The scene in a few lines of text, for the tutor's prompt. */
  describe(): string {
    const s = this.state;
    const probes = s.probes.length
      ? s.probes.map((p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}) spin ${p.curl.toFixed(2)}`).join("; ")
      : "none";
    return [
      `radius of C: ${s.radius.toFixed(2)}`,
      `visible: ${[...this.visible].join(", ")}`,
      `paddle wheels: ${probes}`,
      `rings: ${s.rings}`,
      `walker: ${(s.walk.progress * 100).toFixed(0)}% round, ${s.walk.laps} laps done, collected ${this.walked.toFixed(3)}`,
      `circulation round C: ${this.circulation.toFixed(3)}; curl volume over D: ${this.volume.toFixed(3)}`,
    ].join("\n");
  }

  // ---------- building ----------

  private emit(c: SceneChange) {
    for (const fn of this.listeners) fn(c);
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

  private tint(c: number) {
    const t = Math.min(1, Math.abs(c) / this.cmax);
    return new THREE.Color(C.neu).lerp(new THREE.Color(C.pos), Math.pow(t, 0.6));
  }

  private static clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      c.removeFromParent();
      c.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose();
      });
    }
  }

  private buildGround() {
    const E = this.lesson.extent;
    const grid: THREE.Vector3[] = [];
    for (let v = -E; v <= E + 1e-9; v += 0.5) {
      if (Math.abs(v) < 1e-9) continue;
      grid.push(V(v, -E), V(v, E), V(-E, v), V(E, v));
    }
    const axes = [V(-E - 0.3, 0), V(E + 0.3, 0), V(0, -E - 0.3), V(0, E + 0.3)];
    this.groups.ground.add(
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(grid), new THREE.LineBasicMaterial({ color: C.grid })),
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axes), new THREE.LineBasicMaterial({ color: C.axis })),
    );
    for (const [text, p] of [["x", V(E + 0.55, 0)], ["y", V(0, E + 0.55)]] as const) {
      const el = document.createElement("div");
      el.className = "axis-label";
      el.textContent = text;
      const o = new CSS2DObject(el);
      o.position.copy(p);
      this.groups.ground.add(o);
    }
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
    MathScene.clear(g);
    const E = this.lesson.extent - 0.2;
    const n = 17;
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
    const inside: number[] = [];
    const outside: number[] = [];
    const R2 = this.state.radius ** 2;
    for (const { x, y, F } of pts) {
      const m = Math.hypot(...F);
      // Cube-root scaling keeps the slow middle visible next to the fast rim.
      const L = 0.36 * Math.cbrt(m / fmax);
      if (L < 0.035) continue;
      const ux = F[0] / m, uy = F[1] / m, nx = -uy, ny = ux;
      const hl = Math.min(0.12, L * 0.5), sw = 0.02, hw = 0.07;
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
    MathScene.clear(g);
    const disk = new THREE.Mesh(new THREE.CircleGeometry(this.state.radius, 96), this.mat.region);
    disk.rotation.x = -Math.PI / 2;
    disk.position.y = 0.004;
    g.add(disk);
  }

  private buildBoundary() {
    const g = this.groups.boundary;
    MathScene.clear(g);
    const R = this.state.radius;
    const pts = Array.from({ length: 200 }, (_, i) => {
      const t = (2 * Math.PI * i) / 200;
      return V(R * Math.cos(t), R * Math.sin(t), 0.02);
    });
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 300, 0.028, 8, true), this.mat.edge));
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 5; i++) {
      const t = (2 * Math.PI * i) / 5 + 0.3;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.19, 14), this.mat.edge);
      cone.position.copy(V(R * Math.cos(t), R * Math.sin(t), 0.02));
      cone.quaternion.setFromUnitVectors(up, V(-Math.sin(t), Math.cos(t)).normalize());
      g.add(cone);
    }
  }

  private buildSolid() {
    const g = this.groups.solid;
    MathScene.clear(g);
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
  }

  /** Concentric shells whose heights are the mean curl round each ring. */
  private buildRings() {
    const g = this.groups.rings;
    MathScene.clear(g);
    const n = this.state.rings, R = this.state.radius, gap = Math.min(0.02, R / n / 6);
    for (let i = 0; i < n; i++) {
      const r0 = (R * i) / n + (i ? gap : 0), r1 = (R * (i + 1)) / n - gap, rm = (r0 + r1) / 2;
      let mean = 0;
      for (let k = 0; k < 32; k++) mean += this.height(rm * Math.cos((k * Math.PI) / 16), rm * Math.sin((k * Math.PI) / 16)) / 32;
      const h = Math.max(mean, 0.004);
      const profile = [new THREE.Vector2(r0, 0), new THREE.Vector2(r1, 0), new THREE.Vector2(r1, h), new THREE.Vector2(r0, h), new THREE.Vector2(r0, 0)];
      const mat = i % 2 ? this.mat.ringB : this.mat.ringA;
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
    MathScene.clear(g);
    this.wheels = [];
    const blade = new THREE.BoxGeometry(0.34, 0.03, 0.035);
    const hub = new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10);
    for (const p of this.state.probes) {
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
      const onSolid = this.visible.has("solid") && p.x * p.x + p.y * p.y <= this.state.radius ** 2;
      w.position.copy(V(p.x, p.y, (onSolid ? this.height(p.x, p.y) : 0) + 0.05));
      g.add(w);
      this.wheels.push({ obj: w, omega: p.curl / 2 });
    }
  }

  private applyVisibility() {
    for (const l of ["arrows", "region", "boundary", "wheels", "solid", "rings", "walker"] as const) {
      this.groups[l].visible = this.visible.has(l);
    }
    // With rings shown, fade the smooth bowl so the shells read as its slices.
    const ringsOn = this.visible.has("rings");
    this.mat.solid.opacity = ringsOn ? 0.18 : 0.92;
    this.mat.wall.opacity = ringsOn ? 0.06 : 0.14;
    this.mat.solid.depthWrite = !ringsOn;
    this.placeWheels();
  }

  private annotate(at: [number, number, number], text: string) {
    const el = document.createElement("div");
    el.className = "note";
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.copy(V(at[0], at[1], at[2]));
    o.center.set(0, 1);
    this.groups.marks.add(o);
  }

  private listenForProbes(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let down: [number, number] | null = null;
    canvas.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    canvas.addEventListener("pointerup", (e) => {
      if (!this.probeTool || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.ray.intersectPlane(ground, new THREE.Vector3());
      if (!hit) return;
      const x = hit.x, y = -hit.z, E = this.lesson.extent;
      if (Math.abs(x) > E || Math.abs(y) > E) return;
      const probe = { x, y, curl: this.curlAt(x, y) };
      this.state.probes.push(probe);
      if (this.state.probes.length > MAX_PROBES) this.state.probes.shift();
      this.placeWheels();
      this.emit({ kind: "probe", ...probe });
    });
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

  private viewPosition(view: View) {
    const v = VIEWS[view];
    const { target: t, scale } = this.fit();
    const d = v.dist * scale;
    return new THREE.Vector3(
      t.x + d * Math.cos(v.el) * Math.sin(v.az),
      t.y + d * Math.sin(v.el),
      t.z + d * Math.cos(v.el) * Math.cos(v.az),
    );
  }

  private moveCamera(to: THREE.Vector3, toTarget: THREE.Vector3) {
    this.camTween = { from: this.camera.position.clone(), to, fromTarget: this.controls.target.clone(), toTarget, t: 0 };
  }

  private resize(host: HTMLElement) {
    const w = host.clientWidth, h = host.clientHeight;
    this.renderer.setSize(w, h, false);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private frame(dt: number) {
    for (const w of this.wheels) w.obj.rotation.y += w.omega * dt * 1.2;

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

    if (this.camTween) {
      this.camTween.t = Math.min(1, this.camTween.t + dt / 0.8);
      const k = 1 - (1 - this.camTween.t) ** 3;
      this.camera.position.lerpVectors(this.camTween.from, this.camTween.to, k);
      this.controls.target.lerpVectors(this.camTween.fromTarget, this.camTween.toTarget, k);
      if (this.camTween.t >= 1) this.camTween = null;
    }

    this.mat.edge.color.set(C.ink);
    this.mat.region.color.set(C.region);
    this.mat.solid.emissive.set(0x000000);
    this.pulses = this.pulses.filter((p) => (p.t += dt) < 2.4);
    for (const p of this.pulses) {
      const k = Math.sin((Math.PI * p.t) / 1.2) ** 2;
      const glow = new THREE.Color(C.walk);
      if (p.target === "boundary" || p.target === "rim") this.mat.edge.color.lerp(glow, k);
      if (p.target === "region") this.mat.region.color.lerp(glow, k * 0.7);
      if (p.target === "solid") this.mat.solid.emissive.copy(glow.multiplyScalar(0.35 * k));
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }
}

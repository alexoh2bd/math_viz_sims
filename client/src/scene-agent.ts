// PROTOTYPE (docs/scene-agent.md): draws edit_scene objects into a lesson's
// scene. The server has already checked the ops; this keeps the same graph so
// the scene can describe the tutor's objects back to it, and turns each object
// into three.js. An object the tutor added waits for its [[show id]] cue (or
// the end of what it says) before it appears.

import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { Lesson } from "../../shared/lesson.ts";
import { contextFor } from "../../shared/scene-agent/context.ts";
import { type Owner, SceneGraph, type Stored } from "../../shared/scene-agent/graph.ts";
import type { Color, Compiled, Op, SceneObject } from "../../shared/scene-agent/ops.ts";
import { BaseScene, C, type LessonScene, matte, V } from "./scenes/base.ts";
import { setTex } from "./tex.ts";

/** What the layer needs from a scene. Protected in BaseScene today; a real version would make it public API. */
type Host = { scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; invalidate(): void; moveCamera(to: THREE.Vector3, target: THREE.Vector3): void };

const PENS: Record<Color, number> = { pen: C.pen, coral: C.pos, x: C.x, y: C.y, z: C.z, ink: C.ink };

type Drawn = { obj: THREE.Object3D; labels: HTMLElement[] };

export class SceneAgentLayer {
  private graph: SceneGraph;
  private readonly host: Host;
  private readonly root = new THREE.Group();
  private readonly drawn = new Map<string, Drawn>();
  /** Added, waiting for its cue. */
  private readonly waiting = new Set<string>();
  /** Cued before its ops arrived: it shows as soon as it exists. */
  private readonly cued = new Set<string>();
  private readonly size: number;
  private clock = 0;
  private last = performance.now();

  constructor(scene: LessonScene, private readonly lesson: Lesson) {
    this.host = scene as unknown as Host;
    this.graph = new SceneGraph(contextFor(lesson, 0, []));
    const b = contextFor(lesson, 0, []).box;
    // Across the floor: some kinds give z a tall range that says nothing about how big things look.
    this.size = Math.max(b.x[1] - b.x[0], b.y[1] - b.y[0]);
    this.root.renderOrder = 10;
    this.host.scene.add(this.root);
    const tick = (now: number) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.clock += dt;
      let moving = false;
      for (const [id, st] of this.graph.objects) {
        if (!st.anim || !this.drawn.has(id)) continue;
        const k = (this.clock % st.anim.seconds) / st.anim.seconds;
        this.draw(st, st.anim.s[0] + (st.anim.s[1] - st.anim.s[0]) * k);
        moving = true;
      }
      if (moving) this.host.invalidate();
    };
    requestAnimationFrame(tick);
  }

  /** A new step: the tutor's objects go, and the checks follow the new step's answer. */
  reset(step: number, solved: readonly string[]) {
    for (const id of [...this.drawn.keys()]) this.undraw(id);
    this.graph = new SceneGraph(contextFor(this.lesson, step, solved));
    this.waiting.clear();
    this.cued.clear();
    this.host.invalidate();
  }

  /** Applies ops (the server has checked them; they're checked again against this graph). Added objects wait for their cue. */
  edit(ops: Op[], owner: Owner = "tutor", hold = true) {
    for (const op of ops) {
      const { applied } = this.graph.apply([op], owner);
      for (const a of applied) {
        if (a.op === "camera") this.camera(a.look_at, a.from);
        else if (a.op === "remove") for (const id of a.id === "all" ? [...this.drawn.keys()].filter((k) => !this.graph.objects.has(k)) : [a.id]) this.undraw(id);
        else {
          const st = this.graph.objects.get(a.id)!;
          if (a.op === "add" && hold && !this.cued.has(a.id)) this.waiting.add(a.id);
          this.draw(st, st.anim?.s[0] ?? 0);
        }
      }
    }
    this.host.invalidate();
  }

  /** The voice has reached [[show id]]. */
  reveal(id: string) {
    this.cued.add(id);
    if (!this.waiting.delete(id)) return;
    const d = this.drawn.get(id);
    if (d) this.show(d, true);
    this.host.invalidate();
  }

  /** The tutor has finished speaking: whatever it never cued appears now. */
  revealAll() {
    for (const id of [...this.waiting]) this.reveal(id);
    this.cued.clear();
  }

  objects(): SceneObject[] {
    return this.graph.snapshot("tutor");
  }

  /** For the tutor's prompt, appended to the scene's own description. */
  describe(): string {
    return `your objects (edit_scene): ${this.graph.count("tutor") ? `\n${this.graph.describe("tutor")}` : "none"}`;
  }

  // ---------- drawing ----------

  private show(d: Drawn, on: boolean) {
    d.obj.visible = on;
    for (const el of d.labels) el.hidden = !on;
  }

  /** `redraw`: it is drawn again at once (an animation frame), so it keeps its place in the queue for its cue. */
  private undraw(id: string, redraw = false) {
    const d = this.drawn.get(id);
    if (!d) return;
    d.obj.removeFromParent();
    d.obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof CSS2DObject) o.element.remove();
    });
    this.drawn.delete(id);
    if (!redraw) this.waiting.delete(id);
  }

  private draw(st: Stored, s: number) {
    const id = st.obj.id;
    this.undraw(id, true);
    const color = PENS[st.obj.color ?? (st.owner === "lesson" ? "ink" : "pen")];
    const { obj, anchor } = this.build(st.compiled, s, color, st.owner);
    const labels: HTMLElement[] = [];
    const tag = (at: THREE.Vector3, text: string, cls: string) => {
      const el = document.createElement("div");
      el.className = cls;
      setTex(el, text);
      const o = new CSS2DObject(el);
      o.position.copy(at);
      o.center.set(0, 1);
      obj.add(o);
      labels.push(el);
    };
    if (st.compiled.kind === "label") tag(anchor, st.compiled.text, "note ink");
    if (st.obj.label && anchor) tag(anchor, st.obj.label, st.owner === "tutor" ? "note ink" : "note");
    const d = { obj, labels };
    this.root.add(obj);
    this.drawn.set(id, d);
    this.show(d, !this.waiting.has(id));
  }

  /** The object in three.js, and where its tag goes. Coordinates are maths ones until V() turns them. */
  private build(c: Compiled, s: number, color: number, owner: Owner): { obj: THREE.Object3D; anchor: THREE.Vector3 } {
    const ink = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const w = this.size * 0.0035;
    const g = new THREE.Group();
    switch (c.kind) {
      case "point": {
        const p = V(...c.at(s));
        const m = new THREE.Mesh(new THREE.SphereGeometry(w * 3.2, 20, 14), ink);
        m.position.copy(p);
        g.add(m);
        return { obj: g, anchor: p };
      }
      case "label":
        return { obj: g, anchor: V(...c.at(s)) };
      case "vector": {
        const from = V(...c.from(s)), d = V(...c.vec(s));
        g.add(BaseScene.arrow(from, d, ink, w * 1.6));
        return { obj: g, anchor: from.clone().add(d) };
      }
      case "curve": {
        const pts = Array.from({ length: 97 }, (_, i) => V(...c.r(c.t[0] + ((c.t[1] - c.t[0]) * i) / 96, s))).filter((p) => Number.isFinite(p.x + p.y + p.z));
        g.add(BaseScene.tube(pts, w * (owner === "lesson" ? 1.6 : 1.2), ink));
        return { obj: g, anchor: pts[Math.floor(pts.length * 0.62)] ?? new THREE.Vector3() };
      }
      case "surface": {
        const n = 36;
        const pos: number[] = [];
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++) {
            const u = c.u[0] + ((c.u[1] - c.u[0]) * i) / n, v = c.v[0] + ((c.v[1] - c.v[0]) * j) / n;
            const p = V(...c.r(u, v, s));
            pos.push(p.x, p.y, p.z);
          }
        const idx: number[] = [];
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const a = i * (n + 1) + j, b = a + n + 1;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
          }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        const mat = matte({ color: owner === "lesson" ? 0xcfdcc6 : color, transparent: true, opacity: owner === "lesson" ? 0.8 : 0.45, side: THREE.DoubleSide, depthWrite: false });
        g.add(new THREE.Mesh(geo, mat));
        const mid = c.r((c.u[0] + c.u[1]) / 2, c.v[0] + (c.v[1] - c.v[0]) * 0.15, s);
        return { obj: g, anchor: V(...mid) };
      }
      case "field": {
        const b = contextFor(this.lesson, 0, []).box;
        const k = 5;
        const lin = (r: [number, number]) => Array.from({ length: k }, (_, i) => r[0] + ((r[1] - r[0]) * (i + 0.5)) / k);
        const zs = c.at_z !== undefined ? [c.at_z] : [b.z[0] + (b.z[1] - b.z[0]) * 0.3, b.z[0] + (b.z[1] - b.z[0]) * 0.7];
        const list = lin(b.x).flatMap((x) => lin(b.y).flatMap((y) => zs.map((z) => ({ at: [x, y, z] as const, F: c.F(x, y, z, s) }))));
        const max = Math.max(1e-9, ...list.map((a) => Math.hypot(...a.F)));
        const step = (b.x[1] - b.x[0]) / k;
        for (const a of list) {
          const m = Math.hypot(...a.F);
          if (!(m > 1e-9)) continue;
          const len = step * 0.75 * Math.cbrt(m / max);
          g.add(BaseScene.arrow(V(...a.at), V(...a.F).normalize().multiplyScalar(len), ink, w * 0.9));
        }
        return { obj: g, anchor: V(b.x[1], b.y[1], zs[0]!) };
      }
    }
  }

  private camera(lookAt?: [number, number, number], from?: [number, number, number]) {
    const target = lookAt ? V(...lookAt) : this.host.controls.target.clone();
    const pos = from ? V(...from) : target.clone().add(this.host.camera.position.clone().sub(this.host.controls.target));
    this.host.moveCamera(pos, target);
  }
}

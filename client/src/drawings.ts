// What the tutor draws in the scene with edit_scene: its own points, vectors,
// curves, surfaces, fields and labels on top of the lesson's scene, plus camera
// moves and animations. The ops come checked from the server; this keeps the
// same objects, so the scene can describe them back to the tutor, and turns
// each one into three.js.

import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { SceneGraph, type Stored } from "../../shared/edit-scene/graph.ts";
import { levelLines } from "../../shared/edit-scene/level.ts";
import type { Color, Compiled, Op, SceneObject } from "../../shared/edit-scene/ops.ts";
import type { Lesson } from "../../shared/lesson.ts";
import { specFor } from "../../shared/scenes/index.ts";
import { BaseScene, C, type LessonScene, matte, V } from "./scenes/base.ts";
import { setTex } from "./tex.ts";

/** What drawing needs from a scene (protected in BaseScene; reached through it here). */
type Host = { scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; invalidate(): void; moveCamera(to: THREE.Vector3, target: THREE.Vector3): void };

const PENS: Record<Color, number> = { pen: C.pen, coral: C.pos, x: C.x, y: C.y, z: C.z, ink: C.ink };

export class Drawings {
  private graph = new SceneGraph();
  private readonly host: Host;
  private readonly root = new THREE.Group();
  private readonly drawn = new Map<string, THREE.Object3D>();
  private readonly box: { x: [number, number]; y: [number, number]; z: [number, number] };
  /** Heights as the lesson's scene draws them (a field scene draws its solid's heights scaled), so a drawing lines up with it. */
  private readonly P: (x: number, y: number, z?: number) => THREE.Vector3;
  private clock = 0;
  private last = performance.now();

  constructor(scene: LessonScene, lesson: Lesson) {
    this.host = scene as unknown as Host;
    this.box = specFor(lesson).box(lesson as never);
    const zs = lesson.scene.kind === "field" ? lesson.scene.heightScale : 1;
    this.P = (x, y, z = 0) => V(x, y, z * zs);
    this.host.scene.add(this.root);
    const tick = (now: number) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.clock += dt;
      let moving = false;
      for (const st of this.graph.objects.values()) {
        if (!st.anim) continue;
        const k = (this.clock % st.anim.seconds) / st.anim.seconds;
        this.draw(st, st.anim.s[0] + (st.anim.s[1] - st.anim.s[0]) * k);
        moving = true;
      }
      if (moving) this.host.invalidate();
    };
    requestAnimationFrame(tick);
  }

  /** A new step: the lesson's scene for it, without the tutor's drawings. */
  clear() {
    for (const id of [...this.drawn.keys()]) this.undraw(id);
    this.graph = new SceneGraph();
    this.host.invalidate();
  }

  edit(ops: Op[]) {
    for (const op of ops) {
      for (const a of this.graph.apply([op]).applied) {
        if (a.op === "camera") {
          this.camera(a.look_at, a.from);
        } else if (a.op === "remove") {
          for (const id of [...this.drawn.keys()]) if (!this.graph.objects.has(id)) this.undraw(id);
        } else {
          const st = this.graph.objects.get(a.id)!;
          this.draw(st, st.anim?.s[0] ?? 0);
        }
      }
    }
    this.host.invalidate();
  }

  objects(): SceneObject[] {
    return this.graph.snapshot();
  }

  /** For the tutor's prompt, after the scene's own description. */
  describe(): string {
    return `drawn by you (edit_scene): ${this.graph.objects.size ? `\n${this.graph.describe()}` : "nothing"}`;
  }

  private undraw(id: string) {
    const obj = this.drawn.get(id);
    if (!obj) return;
    obj.removeFromParent();
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof CSS2DObject) o.element.remove();
    });
    this.drawn.delete(id);
  }

  private draw(st: Stored, s: number) {
    this.undraw(st.obj.id);
    const { obj, anchor } = this.build(st.compiled, s, PENS[st.obj.color ?? "pen"]);
    const tag = (text: string) => {
      const el = document.createElement("div");
      el.className = "note ink";
      setTex(el, text);
      const o = new CSS2DObject(el);
      o.position.copy(anchor);
      o.center.set(0, 1);
      obj.add(o);
    };
    if (st.compiled.kind === "label") tag(st.compiled.text);
    if (st.obj.label) tag(st.obj.label);
    this.root.add(obj);
    this.drawn.set(st.obj.id, obj);
  }

  /** The object in three.js, and where its tag goes. Coordinates are maths ones until V() turns them. */
  private build(c: Compiled, s: number, color: number): { obj: THREE.Object3D; anchor: THREE.Vector3 } {
    const b = this.box;
    // Across the floor: some kinds give z a tall range that says nothing about how big things look.
    const w = Math.max(b.x[1] - b.x[0], b.y[1] - b.y[0]) * 0.0035;
    const ink = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const g = new THREE.Group();
    const ok = (p: THREE.Vector3) => Number.isFinite(p.x + p.y + p.z);
    switch (c.kind) {
      case "point": {
        const p = this.P(...c.at(s));
        const m = new THREE.Mesh(new THREE.SphereGeometry(w * 3.2, 20, 14), ink);
        m.position.copy(p);
        g.add(m);
        return { obj: g, anchor: p };
      }
      case "label":
        return { obj: g, anchor: this.P(...c.at(s)) };
      case "vector": {
        const from = this.P(...c.from(s)), d = this.P(...c.vec(s));
        if (ok(from) && ok(d) && d.length() > 1e-9) g.add(BaseScene.arrow(from, d, ink, w * 1.6));
        return { obj: g, anchor: from.clone().add(d) };
      }
      case "curve": {
        const pts = Array.from({ length: 97 }, (_, i) => this.P(...c.r(c.t[0] + ((c.t[1] - c.t[0]) * i) / 96, s))).filter(ok);
        if (pts.length > 1) g.add(BaseScene.tube(pts, w * 1.2, ink));
        return { obj: g, anchor: pts[Math.floor(pts.length * 0.62)] ?? new THREE.Vector3() };
      }
      case "level": {
        const lines = levelLines((x, y) => c.g(x, y, s) - c.value, b.x, b.y);
        for (const line of lines) {
          const pts = line.map(([x, y]) => this.P(x, y, c.z(x, y, s))).filter(ok);
          if (pts.length > 1) g.add(BaseScene.tube(pts, w * 1.2, ink));
        }
        const longest = lines.reduce((a, l) => (l.length > a.length ? l : a), [] as [number, number][]);
        const [ax, ay] = longest[Math.floor(longest.length * 0.62)] ?? [0, 0];
        return { obj: g, anchor: this.P(ax, ay, c.z(ax, ay, s)) };
      }
      case "surface": {
        const n = 36;
        const pos: number[] = [];
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++) {
            const p = this.P(...c.r(c.u[0] + ((c.u[1] - c.u[0]) * i) / n, c.v[0] + ((c.v[1] - c.v[0]) * j) / n, s));
            pos.push(...(ok(p) ? [p.x, p.y, p.z] : [0, 0, 0]));
          }
        const idx: number[] = [];
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const a = i * (n + 1) + j, d = a + n + 1;
            idx.push(a, d, a + 1, d, d + 1, a + 1);
          }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        g.add(new THREE.Mesh(geo, matte({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })));
        return { obj: g, anchor: this.P(...c.r((c.u[0] + c.u[1]) / 2, c.v[0] + (c.v[1] - c.v[0]) * 0.15, s)) };
      }
      case "field": {
        const k = 5;
        const lin = (r: [number, number]) => Array.from({ length: k }, (_, i) => r[0] + ((r[1] - r[0]) * (i + 0.5)) / k);
        const zs = c.at_z !== undefined ? [c.at_z] : [b.z[0] + (b.z[1] - b.z[0]) * 0.3, b.z[0] + (b.z[1] - b.z[0]) * 0.7];
        const list = lin(b.x).flatMap((x) => lin(b.y).flatMap((y) => zs.map((z) => ({ at: [x, y, z] as const, F: c.F(x, y, z, s) }))));
        const max = Math.max(1e-9, ...list.map((a) => Math.hypot(...a.F)).filter(Number.isFinite));
        const step = (b.x[1] - b.x[0]) / k;
        for (const a of list) {
          const m = Math.hypot(...a.F);
          if (!(m > 1e-9) || !Number.isFinite(m)) continue;
          g.add(BaseScene.arrow(this.P(...a.at), this.P(...a.F).normalize().multiplyScalar(step * 0.75 * Math.cbrt(m / max)), ink, w * 0.9));
        }
        return { obj: g, anchor: this.P(b.x[1], b.y[1], zs[0]!) };
      }
    }
  }

  private camera(lookAt?: [number, number, number], from?: [number, number, number]) {
    const target = lookAt ? this.P(...lookAt) : this.host.controls.target.clone();
    const pos = from ? this.P(...from) : target.clone().add(this.host.camera.position.clone().sub(this.host.controls.target));
    this.host.moveCamera(pos, target);
  }
}

import * as THREE from "three";

/**
 * Dust carried by a flow over a level plane: short comets that drift along a
 * field (x, y) ↦ (u, v), each fading in, travelling a few seconds and fading
 * out somewhere new. Faster flow moves them faster and draws them darker, so
 * the picture shows where the flow is strong without a single number.
 *
 * Everything lives in one mesh whose buffers are rewritten in place each frame.
 */
export class Particles {
  readonly mesh: THREE.Mesh;
  private readonly n: number;
  private readonly trail: number;
  /** Each particle's recent positions, newest first: n × trail × (x, y). */
  private readonly hist: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly slow: THREE.Color;
  private readonly fast: THREE.Color;
  /** Time since a particle last took a step back into its trail. */
  private since = 0;
  private fmax = 1e-9;

  constructor(
    private readonly field: (x: number, y: number) => [number, number],
    private readonly opts: {
      /** Radius of the round patch they live in. */
      extent: number;
      /** Plane height, in three.js y. */
      y: number;
      count?: number;
      /** How many points each trail keeps, and how many seconds apart: together, how long a comet is. */
      trail?: number;
      sample?: number;
      /** Ribbon width at the head, in scene units. */
      width?: number;
      /** Scene units per second at full strength, and at none. */
      speed?: [number, number];
      slow?: number;
      fast?: number;
      /** Where a particle may be born; defaults to anywhere in the patch. */
      inside?: (x: number, y: number) => boolean;
      /** Where a particle may go on living (rain reaching the sea stops); defaults to anywhere. */
      alive?: (x: number, y: number) => boolean;
      /** The height (three.js y) to draw at, for dust on uneven ground; defaults to the plane's `y`. */
      height?: (x: number, y: number) => number;
    },
  ) {
    this.n = opts.count ?? 380;
    this.trail = opts.trail ?? 14;
    this.slow = new THREE.Color(opts.slow ?? 0xaab6c8);
    this.fast = new THREE.Color(opts.fast ?? 0x1f3354);
    this.hist = new Float32Array(this.n * this.trail * 2);
    this.age = new Float32Array(this.n);
    this.life = new Float32Array(this.n);
    const verts = this.n * this.trail * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    const idx: number[] = [];
    for (let p = 0; p < this.n; p++) for (let k = 0; k + 1 < this.trail; k++) {
      const a = (p * this.trail + k) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), opts.extent * 2);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.userData.noGlow = true;
    this.measure();
    for (let p = 0; p < this.n; p++) this.spawn(p, Math.random());
    this.write();
  }

  /** Recolours the dust, slow to fast: foam on real water, ink on the maths. */
  tint(slow: THREE.Color, fast: THREE.Color) {
    this.slow.copy(slow);
    this.fast.copy(fast);
  }

  /** The field changed (or its strongest point did): rescale speeds and colours. */
  measure() {
    const E = this.opts.extent;
    let m = 1e-9;
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
      const [u, v] = this.field(-E + (2 * E * i) / 24, -E + (2 * E * j) / 24);
      m = Math.max(m, Math.hypot(u, v));
    }
    this.fmax = m;
  }

  private spawn(p: number, ageFraction = 0) {
    const E = this.opts.extent;
    let x = 0, y = 0;
    // Born anywhere in the round patch they live in, evenly by area.
    for (let tries = 0; tries < 20; tries++) {
      const r = E * Math.sqrt(Math.random()), t = Math.random() * 2 * Math.PI;
      x = r * Math.cos(t);
      y = r * Math.sin(t);
      if (!this.opts.inside || this.opts.inside(x, y)) break;
    }
    this.life[p] = 2.2 + Math.random() * 2.4;
    this.age[p] = ageFraction * this.life[p]!;
    const h = p * this.trail * 2;
    for (let k = 0; k < this.trail; k++) {
      this.hist[h + 2 * k] = x;
      this.hist[h + 2 * k + 1] = y;
    }
  }

  /** How fast the flow carries a particle at (x, y), as a velocity, and how strong it is from 0 to 1. */
  private velocity(x: number, y: number): [number, number, number] {
    const [u, v] = this.field(x, y);
    const m = Math.hypot(u, v);
    if (m < 1e-9) return [0, 0, 0];
    const k = Math.cbrt(m / this.fmax);
    const [s0, s1] = this.opts.speed ?? [0.12, 1.1];
    const s = s0 + (s1 - s0) * k;
    return [(u / m) * s, (v / m) * s, k];
  }

  update(dt: number) {
    const E = this.opts.extent;
    // Trails are sampled at a fixed pace, so their length shows speed whatever the frame rate.
    this.since += dt;
    const shift = this.since >= (this.opts.sample ?? 0.045);
    if (shift) this.since = 0;
    for (let p = 0; p < this.n; p++) {
      this.age[p]! += dt;
      const h = p * this.trail * 2;
      let x = this.hist[h]!, y = this.hist[h + 1]!;
      if (this.age[p]! >= this.life[p]! || x * x + y * y > E * E * 1.1 || (this.opts.alive && !this.opts.alive(x, y))) {
        this.spawn(p);
        continue;
      }
      // Midpoint step: particles follow curving flow without spiralling outward.
      const [u0, v0] = this.velocity(x, y);
      const [u1, v1] = this.velocity(x + u0 * dt * 0.5, y + v0 * dt * 0.5);
      x += u1 * dt;
      y += v1 * dt;
      if (shift) this.hist.copyWithin(h + 2, h, h + (this.trail - 1) * 2);
      this.hist[h] = x;
      this.hist[h + 1] = y;
    }
    this.write();
  }

  /** Rewrites the ribbons from the trails: wide and dark at the head, thinning and fading to the tail. */
  private write() {
    const E = this.opts.extent, w0 = this.opts.width ?? 0.016, Y0 = this.opts.y;
    const c = new THREE.Color();
    for (let p = 0; p < this.n; p++) {
      const h = p * this.trail * 2;
      const t = this.age[p]! / this.life[p]!;
      // Fade in and out over life, and out towards the edge of the square, like the floor grid.
      const life = Math.min(1, t / 0.15, (1 - t) / 0.25);
      const hx = this.hist[h]!, hy = this.hist[h + 1]!;
      const edge = 1 - smooth(E * 0.7, E * 1.02, Math.hypot(hx, hy));
      const [, , k] = this.velocity(hx, hy);
      c.copy(this.slow).lerp(this.fast, Math.min(1, k * 1.15));
      const a0 = Math.max(0, life * edge) * (0.55 + 0.45 * k);
      for (let i = 0; i < this.trail; i++) {
        const x = this.hist[h + 2 * i]!, y = this.hist[h + 2 * i + 1]!;
        // The ribbon's sideways direction, from its neighbours along the trail.
        const j0 = Math.max(0, i - 1), j1 = Math.min(this.trail - 1, i + 1);
        let dx = this.hist[h + 2 * j0]! - this.hist[h + 2 * j1]!, dy = this.hist[h + 2 * j0 + 1]! - this.hist[h + 2 * j1 + 1]!;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d;
        dy /= d;
        const f = 1 - i / (this.trail - 1);
        const w = w0 * (0.25 + 0.75 * f);
        const a = a0 * f ** 1.5;
        const v = (p * this.trail + i) * 2;
        // Maths (x, y) to three.js (x, Y, -y); the side vector is (-dy, dx).
        const P = this.pos, C = this.col, o = v * 3, q = v * 4;
        const Y = this.opts.height ? this.opts.height(x, y) : Y0;
        P[o] = x - dy * w; P[o + 1] = Y; P[o + 2] = -(y + dx * w);
        P[o + 3] = x + dy * w; P[o + 4] = Y; P[o + 5] = -(y - dx * w);
        C[q] = C[q + 4] = c.r; C[q + 1] = C[q + 5] = c.g; C[q + 2] = C[q + 6] = c.b; C[q + 3] = C[q + 7] = a;
      }
    }
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.color!.needsUpdate = true;
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

import type { Field } from "./scenes/field.ts";

const H = 1e-4;

/** Scalar curl ∂Q/∂x − ∂P/∂y, by central differences. */
export function curl(f: Field, x: number, y: number): number {
  return (f.Q(x + H, y) - f.Q(x - H, y)) / (2 * H) - (f.P(x, y + H) - f.P(x, y - H)) / (2 * H);
}

/**
 * Running line integral of F·dr counter-clockwise around the circle of radius
 * `radius` centred at the origin. Entry i is the total after i of `n` steps.
 */
export function circulationAlongCircle(f: Field, radius: number, n = 4000): Float64Array<ArrayBuffer> {
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const b = (2 * Math.PI * (i + 1)) / n;
    const m = (a + b) / 2;
    const mx = radius * Math.cos(m);
    const my = radius * Math.sin(m);
    const dx = radius * (Math.cos(b) - Math.cos(a));
    const dy = radius * (Math.sin(b) - Math.sin(a));
    cum[i + 1] = cum[i]! + f.P(mx, my) * dx + f.Q(mx, my) * dy;
  }
  return cum;
}

/** ∬ curl dA over the disk of radius `radius`, on a polar midpoint grid. */
export function curlVolumeOverDisk(f: Field, radius: number, nr = 1000, nt = 256): number {
  const dr = radius / nr;
  const dt = (2 * Math.PI) / nt;
  let sum = 0;
  for (let j = 0; j < nt; j++) {
    const t = (j + 0.5) * dt;
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (let i = 0; i < nr; i++) {
      const r = (i + 0.5) * dr;
      sum += curl(f, r * c, r * s) * r * dr * dt;
    }
  }
  return sum;
}

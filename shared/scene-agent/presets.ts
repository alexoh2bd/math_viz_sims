// PROTOTYPE (docs/scene-agent.md): today's per-kind scenes as plain edit_scene
// ops, owned by the lesson. This is the stokes-hoop scene's maths (field, hoop,
// net) written as data instead of closures, so the same vocabulary serves the
// lesson and the tutor, and a lesson could mix primitives from several kinds.

import type { Op } from "./ops.ts";

/** The hoop scene: F = ⟨-y, x, xz⟩, the unit hoop, and the net z = h(1 - r²) on it, with h as s. */
export const hoopOps: Op[] = [
  { op: "add", id: "F", kind: "field", F: ["-y", "x", "x*z"], at_z: 0.6, color: "ink" },
  { op: "add", id: "C", kind: "curve", r: ["cos(t)", "sin(t)", 0], t: [0, 2 * Math.PI], color: "coral", label: "$C$" },
  { op: "add", id: "S", kind: "surface", r: ["u*cos(v)", "u*sin(v)", "s*(1-u^2)"], u: [0, 1], v: [0, 2 * Math.PI], label: "$S$" },
];

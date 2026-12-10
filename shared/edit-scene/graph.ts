// The tutor's objects in the scene, built and changed by edit_scene ops. The
// server applies each call to a copy of them to tell the model what happened;
// the page applies the same ops to draw them. Each op is checked only for what
// drawing it needs (a known op and kind, expressions that compile, an object
// that exists), and one bad op never costs the rest.

import { COLORS, type Compiled, compileShape, KINDS, type Op, type SceneObject } from "./ops.ts";

export type Stored = { obj: SceneObject; compiled: Compiled; anim?: { s: [number, number]; seconds: number } };

/** What one call did: the ops that took effect (normalised), and why each other one didn't. */
export type EditResult = { applied: Op[]; errors: string[] };

const FIELDS: Record<string, string[]> = {
  point: ["at"],
  vector: ["from", "vec"],
  curve: ["r", "t"],
  level: ["g", "value", "z"],
  surface: ["z", "x", "y", "r", "u", "v"],
  field: ["F", "at_z"],
  label: ["at", "text"],
};

const point = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));

export class SceneGraph {
  readonly objects = new Map<string, Stored>();

  /** Applies ops in order; returns what took effect and why anything else didn't. */
  apply(raw: unknown): EditResult {
    const applied: Op[] = [];
    const errors: string[] = [];
    if (!Array.isArray(raw)) return { applied, errors: ["ops must be a list"] };
    for (const [i, o] of raw.entries()) {
      const op = o as Record<string, unknown> | null;
      const where = `op ${i + 1}${op && typeof op.id === "string" ? ` (${String(op.op)} ${op.id})` : ""}`;
      const done = op && typeof op === "object" ? this.one(op) : "must be an object";
      if (typeof done === "string") errors.push(`${where}: ${done}`);
      else applied.push(done);
    }
    return { applied, errors };
  }

  private one(op: Record<string, unknown>): Op | string {
    switch (op.op) {
      case "add": {
        if (typeof op.id !== "string" || !op.id || op.id === "all") return "id must be a name, like T1";
        const obj = clean(op);
        return typeof obj === "string" ? obj : (this.put(obj) ?? ({ op: "add", ...obj } as Op));
      }
      case "update": {
        const cur = this.objects.get(op.id as string);
        if (!cur) return `there is no object ${String(op.id)}`;
        const base: Record<string, unknown> = { ...cur.obj };
        // A surface is a graph or parametric: writing one form replaces the other.
        if (op.r !== undefined) delete base.z;
        if (op.z !== undefined) delete base.r;
        const merged = clean({ ...base, ...op, kind: cur.obj.kind });
        return typeof merged === "string" ? merged : (this.put(merged, cur.anim) ?? { op: "update", ...merged });
      }
      case "remove": {
        if (op.id === "all") this.objects.clear();
        else if (!this.objects.delete(op.id as string)) return `there is no object ${String(op.id)}`;
        return { op: "remove", id: op.id as string };
      }
      case "camera": {
        if (op.look_at === undefined && op.from === undefined) return "camera needs look_at, from, or both";
        if (op.look_at !== undefined && !point(op.look_at)) return "look_at must be [x, y, z] numbers";
        if (op.from !== undefined && !point(op.from)) return "from must be [x, y, z] numbers";
        return { op: "camera", look_at: op.look_at as [number, number, number] | undefined, from: op.from as [number, number, number] | undefined };
      }
      case "animate": {
        const cur = this.objects.get(op.id as string);
        if (!cur) return `there is no object ${String(op.id)}`;
        const s = op.s as unknown;
        if (!Array.isArray(s) || s.length !== 2 || !s.every((v) => typeof v === "number" && Number.isFinite(v))) return "s must be [from, to]";
        const seconds = typeof op.seconds === "number" && op.seconds > 0 ? op.seconds : 3;
        cur.anim = { s: [s[0], s[1]], seconds };
        return { op: "animate", id: op.id as string, s: [s[0], s[1]], seconds };
      }
      default:
        return "op must be one of add, update, remove, camera, animate";
    }
  }

  private put(obj: SceneObject, anim?: Stored["anim"]): string | null {
    const compiled = compileShape(obj as unknown as Record<string, unknown>);
    if (typeof compiled === "string") return compiled;
    this.objects.set(obj.id, { obj, compiled, anim });
    return null;
  }

  /** The objects as plain data: the page sends them with each turn, so the server knows what is there. */
  snapshot(): SceneObject[] {
    return [...this.objects.values()].map((o) => o.obj);
  }

  /** Puts back objects from a snapshot, skipping any that don't read. */
  restore(objs: unknown) {
    if (Array.isArray(objs)) this.apply(objs.map((o) => ({ ...(o as object), op: "add" })));
  }

  /** The objects in words, for the model: what each is and where, with the numbers that matter. */
  describe(): string {
    return [...this.objects.values()].map(describeOne).join("\n") || "none";
  }
}

/** The object's own fields; an unknown pen falls back to the tutor's blue. */
function clean(op: Record<string, unknown>): SceneObject | string {
  const kind = op.kind as string;
  if (!(KINDS as readonly string[]).includes(kind)) return `kind must be one of ${KINDS.join(", ")}`;
  const out: Record<string, unknown> = { id: op.id, kind };
  for (const k of [...FIELDS[kind]!, "label"]) if (op[k] !== undefined && op[k] !== null) out[k] = op[k];
  if ((COLORS as readonly unknown[]).includes(op.color)) out.color = op.color;
  if (out.label !== undefined && typeof out.label !== "string") delete out.label;
  if (kind === "surface" && out.r !== undefined && out.z !== undefined) return "a surface takes z (a graph) or r (parametric), not both";
  return out as SceneObject;
}

const n = (x: number) => (Math.abs(x) < 5e-3 ? "0" : Number(x.toFixed(2)).toString());
const pt = (p: [number, number, number]) => `(${p.map(n).join(", ")})`;
const vec = (p: [number, number, number]) => `⟨${p.map(n).join(", ")}⟩`;
const src = (v: unknown) => (Array.isArray(v) ? `⟨${v.join(", ")}⟩` : String(v));

function describeOne({ obj, compiled: c, anim }: Stored): string {
  const s = anim?.s[1] ?? 0;
  const tag = obj.label ? ` tagged "${obj.label}"` : "";
  const moving = anim ? `, sweeping s from ${n(anim.s[0])} to ${n(anim.s[1])}` : "";
  const o = obj as unknown as Record<string, unknown>;
  switch (c.kind) {
    case "point":
      return `${obj.id}: point at ${pt(c.at(s))}${tag}${moving}`;
    case "label":
      return `${obj.id}: label "${c.text}" at ${pt(c.at(s))}${moving}`;
    case "vector":
      return `${obj.id}: vector ${vec(c.vec(s))} from ${pt(c.from(s))}${tag}${moving}`;
    case "curve":
      return `${obj.id}: curve r(t) = ${src(o.r)}, t from ${n(c.t[0])} to ${n(c.t[1])}${tag}${moving}`;
    case "level":
      return `${obj.id}: level curve ${String(o.g)} = ${n(c.value)}, drawn at z = ${String(o.z ?? 0)}${tag}${moving}`;
    case "surface":
      return o.z !== undefined
        ? `${obj.id}: surface z = ${String(o.z)} over x in [${(o.x as number[]).map(n).join(", ")}], y in [${(o.y as number[]).map(n).join(", ")}]${tag}${moving}`
        : `${obj.id}: surface r(u, v) = ${src(o.r)}, u in [${c.u.map(n).join(", ")}], v in [${c.v.map(n).join(", ")}]${tag}${moving}`;
    case "field":
      return `${obj.id}: vector field F = ${src(o.F)}${tag}${moving}`;
  }
}

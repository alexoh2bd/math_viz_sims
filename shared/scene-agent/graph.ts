// PROTOTYPE (docs/scene-agent.md): the scene as a graph of objects with ids,
// built and changed by edit_scene ops. Objects belong to the lesson or to the
// tutor; the tutor can only change its own. Applying ops checks each one and
// keeps the good ones, so one bad op never costs the rest, and the errors go
// back to the model in words it can act on.

import { type Box, COLORS, type Compiled, compileShape, KINDS, LIMITS, type Op, outside, type SceneObject } from "./ops.ts";

export type Owner = "lesson" | "tutor";
export type Stored = { obj: SceneObject; owner: Owner; compiled: Compiled; anim?: { s: [number, number]; seconds: number } };

export type GraphContext = {
  box: Box;
  /** Words the tutor's ids may not take: layer names, targets, cue names. */
  reserved: readonly string[];
  /** True when text or an expression would give away the current step's answer. */
  givesAway?: (o: SceneObject) => string | null;
};

/** What one call did: the ops that took effect (normalised), and why each other one didn't. */
export type EditResult = { applied: Op[]; errors: string[] };

const ID = /^[A-Za-z][A-Za-z0-9_]{0,11}$/;
const FIELDS: Record<string, string[]> = {
  point: ["at"],
  vector: ["from", "vec"],
  curve: ["r", "t"],
  surface: ["z", "x", "y", "r", "u", "v"],
  field: ["F", "at_z"],
  label: ["at", "text"],
};
const STYLE = ["color", "label"];

export class SceneGraph {
  readonly objects = new Map<string, Stored>();

  constructor(private readonly ctx: GraphContext) {}

  /** Checks and applies a list of ops in order; returns what took effect and what was refused. */
  apply(raw: unknown, owner: Owner = "tutor"): EditResult {
    const applied: Op[] = [];
    const errors: string[] = [];
    if (!Array.isArray(raw)) return { applied, errors: ["ops must be a list"] };
    if (raw.length > LIMITS.opsPerCall) errors.push(`only the first ${LIMITS.opsPerCall} ops were used`);
    for (const [i, o] of raw.slice(0, LIMITS.opsPerCall).entries()) {
      const op = o as Record<string, unknown> | null;
      const where = `op ${i + 1}${op && typeof op.id === "string" ? ` (${String(op.op)} ${op.id})` : ""}`;
      const err = op && typeof op === "object" ? this.one(op, owner) : "must be an object";
      if (typeof err === "string") errors.push(`${where}: ${err}`);
      else applied.push(err);
    }
    return { applied, errors };
  }

  private one(op: Record<string, unknown>, owner: Owner): Op | string {
    switch (op.op) {
      case "add": {
        const id = op.id;
        if (typeof id !== "string" || !ID.test(id)) return "id must be a short name: a letter, then letters or digits (like T1)";
        if (this.objects.has(id)) return `${id} already exists: use update, or another id`;
        if (this.ctx.reserved.includes(id.toLowerCase()) || id.toLowerCase() === "all") return `${id} is a name the scene already uses; pick another id`;
        if (owner === "tutor" && this.count("tutor") >= LIMITS.objects) return `you already have ${LIMITS.objects} objects: remove some first`;
        const obj = this.clean(op);
        if (typeof obj === "string") return obj;
        return this.put(obj, owner) ?? ({ op: "add", ...obj } as Op);
      }
      case "update": {
        const id = op.id as string;
        const cur = this.objects.get(id);
        if (!cur) return `there is no object ${id}`;
        if (cur.owner !== owner) return `${id} belongs to the lesson; you can't change it`;
        const keys = Object.keys(op).filter((k) => k !== "op" && k !== "id");
        if (!keys.length) return "say what to change";
        if (op.kind !== undefined && op.kind !== cur.obj.kind) return `${id} is a ${cur.obj.kind}; remove it and add a new object to change its kind`;
        const base: Record<string, unknown> = { ...cur.obj };
        // A surface is a graph or parametric: writing one form replaces the other.
        if (op.r !== undefined) delete base.z;
        if (op.z !== undefined) delete base.r;
        const merged = this.clean({ ...base, ...op, kind: cur.obj.kind });
        if (typeof merged === "string") return merged;
        return this.put(merged, owner, cur.anim) ?? { op: "update", ...merged };
      }
      case "remove": {
        const id = op.id;
        if (id === "all") {
          for (const [k, v] of this.objects) if (v.owner === owner) this.objects.delete(k);
          return { op: "remove", id: "all" };
        }
        const cur = typeof id === "string" ? this.objects.get(id) : undefined;
        if (!cur) return `there is no object ${String(id)}`;
        if (cur.owner !== owner) return `${String(id)} belongs to the lesson; you can't remove it`;
        this.objects.delete(id as string);
        return { op: "remove", id: id as string };
      }
      case "camera": {
        const pt = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x));
        if (op.look_at === undefined && op.from === undefined) return "camera needs look_at, from, or both";
        if (op.look_at !== undefined && !pt(op.look_at)) return "look_at must be [x, y, z] numbers";
        if (op.from !== undefined && !pt(op.from)) return "from must be [x, y, z] numbers";
        const { x, y, z } = this.ctx.box;
        const size = Math.max(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
        const at = (op.look_at as number[] | undefined) ?? [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
        if (op.from) {
          const d = Math.hypot(...(op.from as number[]).map((c, i) => c - at[i]!));
          if (d < size * 0.3 || d > size * 4) return `from must be between ${(size * 0.3).toFixed(1)} and ${(size * 4).toFixed(1)} away from what it looks at`;
        }
        return { op: "camera", look_at: op.look_at as [number, number, number] | undefined, from: op.from as [number, number, number] | undefined };
      }
      case "animate": {
        const cur = this.objects.get(op.id as string);
        if (!cur) return `there is no object ${String(op.id)}`;
        const s = op.s as unknown;
        if (!Array.isArray(s) || s.length !== 2 || !s.every((v) => typeof v === "number" && Number.isFinite(v))) return "s must be [from, to]";
        const seconds = typeof op.seconds === "number" ? op.seconds : 3;
        if (!(seconds > 0 && seconds <= LIMITS.maxSeconds)) return `seconds must be between 0 and ${LIMITS.maxSeconds}`;
        // Every value it passes through must stay in the scene.
        for (let k = 0; k <= 8; k++) {
          const why = outside(cur.compiled, s[0] + ((s[1] - s[0]) * k) / 8, this.ctx.box);
          if (why) return `at s = ${(s[0] + ((s[1] - s[0]) * k) / 8).toFixed(2)} ${why}`;
        }
        cur.anim = { s: [s[0], s[1]], seconds };
        return { op: "animate", id: op.id as string, s: [s[0], s[1]], seconds };
      }
      default:
        return `op must be one of add, update, remove, camera, animate`;
    }
  }

  /** The object's own fields, checked; style fields only from the known pens. */
  private clean(op: Record<string, unknown>): SceneObject | string {
    const kind = op.kind as string;
    if (!(KINDS as readonly string[]).includes(kind)) return `kind must be one of ${KINDS.join(", ")}`;
    const out: Record<string, unknown> = { id: op.id, kind };
    for (const k of [...FIELDS[kind]!, ...STYLE]) if (op[k] !== undefined && op[k] !== null) out[k] = op[k];
    if (out.color !== undefined && !(COLORS as readonly string[]).includes(out.color as string)) return `color must be one of ${COLORS.join(", ")}`;
    if (out.label !== undefined && (typeof out.label !== "string" || out.label.length > LIMITS.labelLength)) return `label must be a text of at most ${LIMITS.labelLength} characters`;
    if (kind === "surface" && out.r !== undefined && out.z !== undefined) return "a surface takes z (a graph) or r (parametric), not both";
    return out as SceneObject;
  }

  private put(obj: SceneObject, owner: Owner, anim?: Stored["anim"]): string | null {
    const compiled = compileShape(obj as unknown as Record<string, unknown>);
    if (typeof compiled === "string") return compiled;
    const why = outside(compiled, anim?.s[0] ?? 0, this.ctx.box);
    if (why) return why;
    if (owner === "tutor") {
      const spoiler = this.ctx.givesAway?.(obj);
      if (spoiler) return spoiler;
    }
    this.objects.set(obj.id, { obj, owner, compiled, anim });
    return null;
  }

  count(owner: Owner) {
    return [...this.objects.values()].filter((o) => o.owner === owner).length;
  }

  /** The tutor's objects as plain data: the client sends them with each turn, so the server can check updates against them. */
  snapshot(owner: Owner = "tutor"): SceneObject[] {
    return [...this.objects.values()].filter((o) => o.owner === owner).map((o) => o.obj);
  }

  /** Puts back objects from a snapshot, skipping any that no longer check out. */
  restore(objs: unknown, owner: Owner = "tutor") {
    if (!Array.isArray(objs)) return;
    this.apply(objs.slice(0, LIMITS.objects).map((o) => ({ ...(o as object), op: "add" })), owner);
  }

  /** The objects in words, for the model: what each is and where, with the numbers that matter. */
  describe(owner?: Owner): string {
    const lines = [...this.objects.values()].filter((o) => !owner || o.owner === owner).map((o) => describeOne(o));
    return lines.length ? lines.join("\n") : "none";
  }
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
    case "surface":
      return o.z !== undefined
        ? `${obj.id}: surface z = ${String(o.z)} over x in [${(o.x as number[]).map(n).join(", ")}], y in [${(o.y as number[]).map(n).join(", ")}]${tag}${moving}`
        : `${obj.id}: surface r(u, v) = ${src(o.r)}, u in [${c.u.map(n).join(", ")}], v in [${c.v.map(n).join(", ")}]${tag}${moving}`;
    case "field":
      return `${obj.id}: vector field F = ${src(o.F)}${tag}${moving}`;
  }
}

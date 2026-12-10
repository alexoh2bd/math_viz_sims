# The tutor changing the scene: `edit_scene`

Each lesson still sets up its own starting scene: its scene kind, the layers,
targets and tools for each step, and its `onEnter`/`onSolved` scripts. On top of
that, the tutor can change the scene whenever it decides a picture would help,
with one tool, `edit_scene`. It doesn't replace the cues (`[[highlight …]]`,
`[[view top]]`, `[[set_param …]]`); those still point at and move the lesson's
own objects.

## What the tutor couldn't do before

The tutor acted only through each scene kind's fixed cue vocabulary
(`shared/scenes/*.ts`) and one tool, `ask_in_scene`. For example:

- In stokes-hoop (a `flow` scene) it could not draw r′(t) as an arrow sweeping
  round the hoop, or the wind at four points of the hoop. Asked for the wind at
  a few points, the model fell back on `[[run_bead]]`.
- It could not draw the normal at one point, or the curl at the probe.
  `[[highlight normals]]` pulses all of them.
- It could not look from underneath. There are three preset views; asked to
  look from underneath, the model used `[[view top]]`.
- It could not draw a surface from a formula: no scene kind has one.
- It could not refer back to "the arrow I drew", because marks have no ids and
  fade on every reply.

## The tool

```ts
type Num = number | string;            // a number, or an expression: "cos(t)", "x*z", "2*pi"
type Vec = [Num, Num, Num];

type Shape =
  | { kind: "point"; at: Vec }
  | { kind: "vector"; from: Vec; vec: Vec }   // vec may use x, y, z: the point it starts from
  | { kind: "curve"; r: Vec; t: [number, number] }
  | { kind: "level"; g: Num; value: number; z?: Num }  // g(x, y) = value, traced by the page, drawn at height z
  | { kind: "surface"; z: Num; x: [number, number]; y: [number, number] }
  | { kind: "surface"; r: Vec; u: [number, number]; v: [number, number] }
  | { kind: "field"; F: Vec; at_z?: number }
  | { kind: "label"; at: Vec; text: string };
type SceneObject = Shape & { id: string; color?: "pen" | "coral" | "x" | "y" | "z" | "ink"; label?: string };

type Op =
  | ({ op: "add" } & SceneObject)
  | { op: "update"; id: string; /* any of the object's fields */ }
  | { op: "remove"; id: string /* or "all" */ }
  | { op: "camera"; look_at?: [number, number, number]; from?: [number, number, number] }
  | { op: "animate"; id: string; s: [number, number]; seconds: number }; // sweeps s in the object's expressions
```

The model calls `edit_scene({ ops: [...] })`. The schema is flat (one object
type with every field optional), which cheap models fill more reliably than a
union.

## Getting drawings right

A drawing that is valid but wrong is worse than none. The fixes are better
primitives and context, not checks:

- **Don't make the model solve for curves.** A contour has to be solved for
  (x²/2 + y² = 1.5) before it can be written as r(t). The model got that wrong
  every time: an ellipse centred on the hiker, a circle of radius 3.2, a formula
  in y that was refused. `level` takes g(x, y) = c as the maths states it, and
  the page traces it with marching squares (`shared/edit-scene/level.ts`). Since
  then, contours have come out right 6 times out of 6.
- **One coordinate system.** The field kind draws heights squashed
  (× `heightScale`). Drawings are squashed the same way, and the prompt says to
  write heights as they are in the maths. When the factor was shown to the
  model, it either forgot it or applied it twice. Now z = 3r² sits exactly on
  the lesson's solid (4 out of 4).
- **Say how to draw common shapes.** The tool description shows a disk as a
  parametric surface. Before, a "solid over a smaller circle" was drawn over a
  square.

The page sends the scene's state every turn, and the lesson's geometry (F, the
surfaces, the curve, the box) is in the prompt. A `read_scene` tool would add a
round trip without telling the model anything new: nothing changes during a
turn except through its own edits, and the result of `edit_scene` reports
those.

## How it works

- **Server (`server/tutor.ts`).** `edit_scene` is the tutor's second tool,
  beside `ask_in_scene`, in the same turn loop. The page sends the objects
  already drawn with each turn. The server applies the call's ops to a copy of
  them (`shared/edit-scene/graph.ts`) and streams the ops that worked as an
  `edit` event. The tool result tells the model what didn't work and what is
  drawn now. As with tasks, a reply that has already been written isn't asked
  for again.
- **Page (`client/src/drawings.ts`).** It applies the same ops to its own copy,
  draws each object in three.js on top of the lesson's scene, runs animations
  and moves the camera. The objects are added to the scene description the tutor
  reads ("drawn by you"), so it can refer back to them, change them or remove
  them. They clear when the step changes, like the step's own layers do.
- **Prompt.** One short paragraph says what the tutor can do, to speak first
  and draw in the same reply, and the existing rule: never draw the answer.

### What is checked

Only what drawing needs:
- the op and the kind are known ones;
- the expressions compile in the object's own variables, with no other names,
  no assignment and no code;
- `update`, `remove` and `animate` name an object that exists.

An unknown colour falls back to the tutor's blue. Each bad op is explained to
the model, and the rest of the call still happens.

There are no caps on how many ops or objects, no bounding box, no limits on
length or duration, and no separate spoiler check on drawings: the tutor's
written replies aren't policed for spoilers either, only told. The prototype
had all of these. They were dropped as constraints nobody had shown were needed.
Add one back if it turns out to be.

### Tutor moves aren't the learner's

Changes the tutor or the lesson make through `scene.apply()` are now marked as
driven, including the bead's lap and rain drops they set going. So they are no
longer logged or told to the tutor as the learner's moves, and they no longer
make the learner's guess or finish their task. A step answered in the scene is
only solved by the learner's own move. Before this fix, `[[flip_normals]]` or
`[[set_param 1.5]]` from the tutor solved stokes-hoop's "Which way is up?" and
"Any net at all" for the learner.

## No agent framework

A turn is one streamed completion, tool calls handled by our own code, and at
most two more rounds when the model hasn't written anything yet. The hard parts
are specific to this app:
- the SAY/WRITE/NOTE stream with cues in place;
- timing marks to the voice;
- two providers (OpenRouter, and ChatGPT through its own client).

A library would take over the loop, which is the easy part, and get in the way
of the rest.

## Measured (prototype, cheap tutor model, 55 turns)

- **First spoken word:** 444 ms median, against 415 ms without the tool. Drawing
  in the same reply doesn't hold up the voice. "Draw first, then speak" took
  796 ms and didn't draw better.
- **How often it drew:** in 27 of 55 turns, mostly when invited: 23 of 35
  invited turns, 4 of 20 ordinary ones.
- **Valid ops:** 87% were valid first time. The prototype's main errors are
  handled now: the op list sent as a string is read leniently, `t` works as the
  animated value, and long labels are no longer refused.
- **Wrong drawings:** about 1 drawing in 7 was valid but wrong. The causes found
  since then are fixed: contours (now `level`), heights in field scenes, and
  disks (see "Getting drawings right"). In a live batch of 17 turns across
  stokes-hoop, cubic-swirl, island-hike, saddle-hill, net-flux and ice-cream:
  - before these fixes, every drawing of a contour, a disk or a height in a
    field scene was wrong;
  - after them, every drawing checked was right: the wind on the hoop, dS, a
    taller dome, the cone and the sphere, contours, and the bowl over a smaller
    disk and out to r = 1.5.
- **Cost:** about 1.5¢ for about 110 calls.

## Not done

- Lesson-owned objects as ops: today's scene kinds rebuilt from these
  primitives, so lessons could mix them. Worth it only if lessons need to mix
  kinds.
- Timing drawings to the voice. They appear when the tool call arrives, at the
  end of the text stream, while the SAY line is usually still being spoken. A
  `[[show id]]` cue would pin each one to a word if that turns out to matter.
- The ChatGPT provider hasn't been tried with `edit_scene`.

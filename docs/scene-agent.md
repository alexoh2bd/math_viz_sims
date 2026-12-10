# The tutor acting on the scene: `edit_scene`

Status: proposal plus a working prototype behind `lesson.html?…&agent`. Nothing
here changes the default tutor.

## Verdict

- **A general `edit_scene` tool: yes**, but as a small typed op list on a graph
  of objects with ids, written as maths expressions, not as free code and not as
  one tool per object. The gain is real: in the live test the cheap model drew a
  tangent sweeping round the hoop, the wind at four points of the hoop, a normal
  at the centre and a camera from below, none of which the stokes-hoop scene can
  show today.
- **An agent framework: no.** The tutor already runs a tool loop (`runTurn` in
  `server/tutor.ts`, 3 rounds, `ask_in_scene`). What it needs is one extra rule
  in that loop: a refused op gets one quiet repair round. That's about 150 lines,
  written once, in house. "Draw first, look at the result, then speak" costs
  twice the time to the first spoken word and bought nothing measurable.
- **Speech stays first.** The model writes SAY and WRITE as now, then calls
  `edit_scene` in the same reply. `[[show T1]]` in the speech reveals object
  `T1` when the voice reaches it, so timing still comes from the cue. The time
  to the first spoken word didn't change (median 444 ms against 415 ms today).
- **Expressions, not closures, are the real unlock.** A lesson's maths today is
  JavaScript (`F: (x, y, z) => [-y, x, x*z]`), so nothing can talk about it
  except code. With expressions as data, lessons, the tutor, the validator and
  the description back to the model all share one vocabulary.
- **Scenes per kind: keep the kinds for now, as presets on one general scene.**
  Move toward option 1 below, a composable scene, one primitive at a time. Don't
  rewrite the 6.8k lines of scene code or the 25 kind-specific checks in one go.
- **Validation is the product.** About 87% of ops were valid on the first try.
  The bigger risk is ops that are valid but wrong: about 1 drawing in 7 was well
  formed but labelled or scaled wrong (F's formula tagged "curl F", a line on the
  floor tagged "cone"). Give the model the lesson's own quantities by name, and
  check drawings against the answer by geometry, not by text.

## What limits the tutor today

The tutor acts through cues inside its text (`[[highlight normals]]`,
`[[view top]]`, `[[set_probe 0.5 0 1]]`) plus one tool, `ask_in_scene`. Each scene
kind declares its own fixed vocabulary in `shared/scenes/*.ts`.

| Something a tutor would want | Today |
|---|---|
| "This is r′(t)": an arrow tangent to the hoop, sweeping round as t grows | Impossible in a `flow` scene: its only ink is a label. The field kind has `[[vector x y]]`, but only for the field's own arrow, on the plane. |
| The wind at four points of the hoop, to compare with the direction of travel | Impossible in `flow`. Asked for this, the baseline tutor fell back to `[[run_bead]]`. |
| The normal at *one* point; the curl *at* the probe | `[[highlight normals]]` pulses every normal; no single vector. |
| "What does it look like from underneath?" | 3 presets (`default`, `top`, `side`). Both times it was asked, the model answered with `[[view top]]` and said "let's look up at it". |
| Bowl against cone: z = 3r² next to z = 3r | No surface from a formula in any kind; the field kind's ink is planar. |
| Point back at "the arrow I drew" next turn, move it, remove it | Marks have no ids. They fade on the learner's next action and on every reply. Only the field kind lists them in `describe()`. |
| Animate something other than the kind's own (`run_bead`, `release_puff`) | No. |
| Show the dome at h = 1.5 *beside* the flat net | Only `[[set_param 1.5]]`, which changes the lesson's own state (see the bug below). |

**A bug that settles one design question.** Tutor moves that change lesson
state are reported as the learner's. `BaseScene.emit(c, driven = false)` is never
called with `driven = true` (`client/src/scenes/base.ts:239`; e.g. `setFlip` in
`client/src/scenes/flow.ts:351`). So `[[flip_normals true]]` in stokes-hoop's
"Which way is up?" step passes `hoopNetPointsUp` and marks the step solved for
the learner. `[[set_param 1.5]]` does the same in "Any net at all" (`p >= 1.2`).
The change also goes to the tutor as "(In the scene) …" in the learner's name.
Whatever comes next, **the tutor must not write state that checks read.** The
recommended design makes that a type-level rule: tutor objects live in their own
part of the graph and checks never see them. (This should be fixed separately
too; it was not fixed here.)

## How lessons are bound to scene kinds

- **Types.** `Lesson` is a union over `SceneKinds` (`shared/lesson.ts`).
  `Step<K>.layers/tools/labels`, `SceneAction<K>`, `ScenePick<K>.read(state,
  change)` and `Answer<State>` (`check(s)` for scene answers) are all typed by
  the kind.
- **Spec.** `specFor(lesson)` (`shared/scenes/index.ts`) picks a `KindSpec`:
  layers, targets, readouts, the box, cues and moves, tasks (`kinds`, `parse`,
  `check`, `tool`, `layers`), `describeChange`, `settles`, `world`, the prompt
  text (`context`, `hands`, `pointing`, `examples`).
- **Renderer.** `createScene` (`client/src/scenes/index.ts`) builds one of four
  classes (`FieldScene3D`, …) that own state, `describe()`, `readouts()`,
  `toolControls()`, `applyOwn()` and the World dial.
- **What depends on the binding:** answer checks (19 `check: (s) => …` over kind
  state across 14 lessons, plus 6 `read` functions for guesses), tasks (the
  completion check runs on kind changes), the describe text, `onEnter`/`onSolved`
  scripts (kind actions such as `setFlip` and `pour`), the tutor prompt (cue
  guide, examples, a field-only name-tag line), the world dial (per kind), and
  readouts. The board does not depend on it: it is text from the lesson.

Lessons by kind: field 6, flow 5, solid 2, surface 1.

### Three ways to loosen it

| | 1. One composable scene | 2. A scene per step | 3. Kinds, plus free tutor objects on top |
|---|---|---|---|
| What it is | An object graph of primitives (field, curve, surface, region, vector, point, label, world dressing). Lessons and tutor build it with the same ops; today's kinds become presets/macros (`hoopOps`). | `step.scene` overrides `lesson.scene`; the page swaps renderers between steps. | Today's scenes unchanged; `edit_scene` objects drawn over them. |
| Authoring | Best long-term: a lesson mixes a field with a solid, or adds a surface to a Green's theorem lesson. Lessons become data (expressions), so they can be stored, diffed, and generated. | Cheap per step, but each step is still stuck inside one kind, and swaps break visual continuity (the camera and the world dressing reset). | No change. |
| Answer checks | `check(s)` must read the graph: named objects plus a few named, lesson-owned parameters (`h`, `radius`, probe, `flipped`). Interaction tools (drag a bead along a curve, flip a surface's normals) become behaviours attached to objects: the expensive part. | Unchanged per step; any state carried across steps needs plumbing. | Unchanged. |
| Cheap model | One vocabulary to learn instead of four, and the describe text lists every object the same way. It is harder only if the vocabulary grows without discipline. | Learns a new cue set when the step changes: worse. | Learns two systems (cues and ops) for a while. |
| Cost | Large: the scene classes hold real craft (water, terrain, sketch handles, the can). | Medium. | Small: this prototype. |

**Recommendation: 3 now, built as the first slice of 1.** The prototype's graph
already takes lesson-owned objects (`owner: "lesson"`), and `hoopOps` shows that
stokes-hoop's field, hoop and net written as ops match its own closures
(`shared/scene-agent/graph.test.ts`, and the screenshot below). Skip option 2: it
adds the swap cost without removing the kind constraint.

## Options for the tutor's tool

| | Expressiveness | Safety and validation | Time to first word | Cost per turn | Cheap model |
|---|---|---|---|---|---|
| A. Extend the cues per kind | Grows one cue at a time, four times over. | Easy: each cue is tiny. | Unchanged. | Unchanged. | Good at short cues. The guide grows with every cue. |
| B. `edit_scene` op list, same reply as speech (**recommended**) | Any point, vector, curve, surface, field or label from expressions; camera anywhere; animation; ids so it can refer back. | Every op checked before the client sees it; refusals explained and repaired. | Unchanged (444 vs 415 ms median). | About +1k prompt tokens: tool schema 2.7k chars, guide 1.4k chars. Negligible at $0.02/M. | 87% of ops valid first time, about 97% with the two leniencies now in place; semantic slips are the real issue. |
| B′. The same ops as a DSL inside cues (`[[vec T1 1 0 0 -> 0 1 0]]`) | Same as B. | Same checks. | Unchanged, no ordering question. | Smaller. | A custom grammar to teach, and long cues collide with `MAX_CUE = 120`. JSON tool arguments are what the model is trained on. Worth trying only if B's ordering ever bites. |
| C. A few coarse tools (`draw_vector`, `draw_curve`, `move_camera`, …) | Same as B. | Same. | Unchanged. | More schema tokens. | Splits one edit into several calls. A flat op list is easier to batch and to describe back. |
| D. Full agent loop: draw, observe, then speak | Same as B. | Same. | **About 2x worse**: median 796 ms, 1055 ms when it drew. | 1.6 rounds a turn. | Didn't make better drawings. In 2 of 9 drawing turns it ignored the order and spoke in round one anyway. |

## Recommended design

### The tool (as prototyped in `shared/scene-agent/ops.ts`)

```ts
type Num = number | string;               // a number, or an expression as text: "cos(t)", "x*z", "2*pi"
type Vec = [Num, Num, Num];
type Color = "pen" | "coral" | "x" | "y" | "z" | "ink";

type Shape =
  | { kind: "point"; at: Vec }
  | { kind: "vector"; from: Vec; vec: Vec }                  // vec may use x, y, z: the base point ("the field here")
  | { kind: "curve"; r: Vec; t: [number, number] }           // r in t
  | { kind: "surface"; z: Num; x: [number, number]; y: [number, number] }   // graph z = f(x, y)
  | { kind: "surface"; r: Vec; u: [number, number]; v: [number, number] }   // parametric r(u, v)
  | { kind: "field"; F: Vec; at_z?: number }                 // arrows over the scene's box
  | { kind: "label"; at: Vec; text: string };
type SceneObject = Shape & { id: string; color?: Color; label?: string /* TeX tag */ };

type Op =
  | ({ op: "add" } & SceneObject)
  | { op: "update"; id: string; [field: string]: unknown }  // any fields of the object; kind stays
  | { op: "remove"; id: string }                             // "all" = all of the tutor's
  | { op: "camera"; look_at?: [number, number, number]; from?: [number, number, number] }
  | { op: "animate"; id: string; s: [number, number]; seconds: number };    // sweeps s, usable in any expression

edit_scene({ ops: Op[] })   // at most 8 ops a call, 12 tutor objects alive
```

The schema sent to the model is one flat item object (`op`, `id`, `kind` and
optional fields), not a `oneOf` union. Cheap models fill flat schemas much more
reliably.

Expressions are parsed by the app's restricted mathjs build
(`shared/mathjs.ts`). Only constants, arithmetic, the usual functions, the
object's own variables, `s`, `pi` and `e` are allowed. There is no assignment
and no other names, so an expression can't run code. Every object is sampled:
it must stay inside the scene's box (`spec.box`, plus a 25% margin) and be
defined over most of its range, and an animation is checked at 9 values of `s`.

### Safety

- **Ownership.** Objects are `lesson`-owned or `tutor`-owned
  (`shared/scene-agent/graph.ts`). The tutor can't update or remove lesson
  objects, and its ops never touch the state that `check(s)` reads. Lesson moves
  (`set_param`, `flip_normals`) stay cues until the `driven` bug is fixed, and
  should be locked during a scene-answered step.
- **Budgets.** 8 ops a call, 12 objects alive, 80-character expressions,
  40-character labels, animations of at most 8 s, and a camera distance bounded
  by the box. A runaway scene can't happen.
- **Spoilers** (`shared/scene-agent/context.ts`), only while the step is open:
  - the step's answer in a tag or label (text, as in `suggest.ts`);
  - an expression equal to the answer (`sameExpression` / `sameVector`);
  - **geometry**: a vector drawn equal to the answer's value at its own base
    point, a field equal to the answer, and a curve or surface lying on
    z = k·answer(x, y) at the scene's height scale.

  The geometric check was added after the live run: the model drew curl F as the
  numbers ⟨0, −0.6, 2⟩ at the probe, and the curl's profile as the curve ⟨t, 0,
  3t²⟩. Both are now refused, and in reruns the model repaired the refusal with a
  harmless "spin faster out here" label.

### Results and errors back to the model

Each call gets a tool message such as `Done: add T1, add T2. Refused: op 3 (add
P2): it leaves the scene: x must stay within -1.5 to 1.5. Fix just those with
another edit_scene call, or leave them out.`, followed by `Your objects now:`
and the graph's description. Good ops are kept even when others fail. Two more
triggers get a repair round: a `[[show X]]` cue with no `X` added, and arguments
that aren't JSON. Repair rounds are **quiet**: their words and cues are dropped,
since the learner already has the reply. At most 3 rounds.

### Alongside streamed speech

```
SAY: It points along the hoop, [[show T1]] like this.
WRITE: At $t=0$ the hoop heads straight in the $y$ direction. What is $\mathbf r'(t)$ in general?
→ edit_scene({ ops: [{ op: "add", id: "T1", kind: "vector", from: ["cos(s)","sin(s)",0], vec: ["-sin(s)","cos(s)",0] },
                     { op: "animate", id: "T1", s: [0, 6.283], seconds: 8 }] })
```

The server streams `say`/`text` as now, and sends a `reveal` event in the cue's
place. When the call arrives at the end of the reply, `edit` follows. The client
(`client/src/scene-agent.ts`) adds objects hidden. A reveal shows them when the
voice reaches it, through the existing `SentenceSplitter` cues, whichever comes
first. Anything never cued appears when the voice ends. The voice takes seconds
and the call arrives within about 0.5 s of the text, so in practice the object
exists before its cue fires. `[[show layer]]` still means a layer: ids may not
reuse layer, target or cue names.

### Lessons, tasks and checks

- Tutor objects are cleared on `enterStep`, never read by `check`, `read` or
  `tasks.check`, and are listed in the scene text as `your objects (edit_scene)`.
  They persist across turns within a step instead of fading on every action, so
  the model can say "the blue arrow" next turn, and `update` or `remove` it.
- Later, tasks may target tutor objects ("drag the point onto P1"), which needs
  draggable primitives: part of the move to option 1.
- `ask_in_scene` stays a separate tool, unchanged.

### Telling the model what is on screen

Each object gets one line with its evaluated numbers, e.g. `T1: vector ⟨0, 1, 0⟩
from (1, 0, 0) tagged "$\mathbf r'(0)$", sweeping s from 0 to 6.28`. The client
sends the graph snapshot (`objects`) with each turn, so the server can check
`update` and `remove` against it, and the same lines go into the scene text.

### Making the cheap model right, not just valid

Valid-but-wrong drawings came from the model re-deriving maths it shouldn't:
writing F's formula and tagging it curl F, getting the scene's height scale
wrong, or using the hoop's field in the swirl lesson. Next steps, in order:

1. **Named lesson quantities in expressions:** `F(x,y,z)`, `curl(x,y,z)`,
   `r(t)`, `height(x,y)`, supplied by the lesson and allowed by the validator,
   unless the open step asks for that quantity.
2. **Tags derived from the formula.** Refuse a tag that names a quantity the
   expression isn't, e.g. "curl F" on something that evaluates to F.
3. **Fewer free parameters.** Default colours, a default `from` for vectors (the
   probe), and the scale built into `height()`.

### Migration path

1. **Done here:** `edit_scene` over today's scenes, behind `?agent` and
   `/api/tutor-agent`. Default behaviour unchanged.
2. **Fix the `driven` bug.** Then fold `server/scene-agent.ts` into `runTurn`,
   which it mostly copies, and drop the per-kind ink cues the ops cover (`point`,
   `vector`, `arrow`, `label`). Keep `highlight`, `view`, `show`/`hide` and the
   kinds' moves as cues.
3. **Named quantities** from each lesson (step 1 of the list above). Ship it to a
   share of sessions, and log ops with `log("tutor", …)` beside the reply.
4. **Lessons start using ops:** `onEnter: [{ op: "add", … }]` for extra objects
   (a ghost dome, a comparison cone). Lessons stay typed, and old lessons keep
   working.
5. **Option 1, one primitive at a time.** Move rendering of field, curve and
   surface into the graph renderer. The kinds become presets (`hoopOps`) plus
   behaviours (bead, paddle wheel, walker, sketch handles) attached to objects by
   id. Checks read `graph.state` (named parameters and objects). Port the 14
   lessons one at a time; a test can check each one against its closure version,
   as `graph.test.ts` does for the hoop.

## Do we need an agent framework?

No. The agent here is one streamed completion, tool calls checked by our own
code, a result fed back, and at most two more rounds. The hard parts are all
specific to this app:

- streaming SAY/WRITE/NOTE with cues in place (`ReplyStream`, `CueStream`);
- timing them to the voice (`SentenceSplitter`);
- the quiet-repair policy;
- validation, ownership and spoilers;
- two providers (OpenRouter, and ChatGPT through its own client in
  `server/chatgpt-model.ts`).

A library (Vercel AI SDK's `streamText` with `maxSteps`, the OpenAI Agents SDK,
LangGraph) would own the loop, the one part that is easy, and would get in the
way of the streaming pipeline and of the ChatGPT model. `runAgentTurn` is about
150 lines including the event plumbing. Keep it in house, and merge it into
`runTurn`.

## Live experiment

The real tutor model (`deepseek/deepseek-v4.1-flash-1017`, reasoning off) ran
18 realistic turns from stokes-hoop and cubic-swirl, through the real system
prompt plus the drawing guide. Ten were ordinary questions and eight invited
drawing ("show me the wind's push at a few points", "turn it so I see
underneath", "just draw the curl for me"). Scene texts were modelled on each
scene's `describe()`. Same mode was re-run after fixes, 55 turns in all. Script
and logs are in the session scratchpad (`live.mts`, `live2.mts`, `agg.mts`,
`live-run*.log`).

| | baseline (today) | **same reply** | draw first |
|---|---|---|---|
| turns | 18 | 55 | 18 |
| first spoken word, median / p90 | 415 / 1050 ms | **444 / 702 ms** (490 ms when it drew) | 796 / 1298 ms (1055 when it drew) |
| turns that drew | n/a | 27/55 (4/20 ordinary, 23/35 drawing-inviting) | 9/18 |
| ops valid first time | n/a | 46/53 = 87% | 17/21 = 81% |
| rounds, mean (max) | 1 | 1.15 (3) | 1.56 (3) |

Errors in same mode:

- 3× `ops` was not a list, all in one turn; it didn't recur in 3 reruns. Now
  read leniently (`opsOf`).
- 1× `t` used in a vector's base. `t` is now an alias of `s` where an object has
  no `t` of its own.
- 1× a label over 40 characters, repaired.
- 2× spoiler refusals, both correct, both repaired with a harmless label.
- One dangling `[[show T1]]` came from a repair round's cue (fixed: repair
  rounds are quiet).

About 1 accepted drawing in 7 was semantically wrong (see "Making the cheap
model right"). One more slipped past before the geometric check: the curl drawn
at the probe in "draw first" mode.

Total spend: about 110 calls, roughly 1.5 cents.

## The prototype

- `shared/scene-agent/ops.ts`: types, expression compiler, sampling and bounds.
- `shared/scene-agent/graph.ts`: the graph; `apply` checks and applies ops, plus
  ownership, `describe`, `snapshot` and `restore`.
- `shared/scene-agent/context.ts`: a lesson's box, reserved names and spoiler
  rules.
- `shared/scene-agent/presets.ts`: stokes-hoop's scene as lesson-owned ops.
- `server/scene-agent.ts`: the `edit_scene` schema, the drawing guide, and the
  loop (`runAgentTurn`, modes `same` and `first`).
- `client/src/scene-agent.ts`: draws ops into an existing scene with three.js,
  handles reveal on cue, animation and the camera.
- Tests: `shared/scene-agent/graph.test.ts` and `server/scene-agent.test.ts`
  (with a fake model).
- Glue, all behind `?agent`:
  - `server/index.ts`: the `/api/tutor-agent` route;
  - `client/src/tutor.ts`: `edit` and `reveal` events;
  - `client/src/main.ts`: the layer, its description in the scene text, reset on
    each step;
  - `server/tutor.ts`: exports `parseRequest`.

Try it: `npm run dev`, then `/lesson.html?id=stokes-hoop&step=3&agent` and ask
for something to be shown.

## Open questions

- Should the tutor ever change lesson state (`set_param`, `flip_normals`)?
  Today it can, and that solves steps. Proposal: lock it in scene-answered
  steps, and offer a "ghost" copy instead (a tutor surface at h = 1.5 beside the
  learner's).
- How much drawing do you want? The guide says "most replies need nothing, or
  one or two objects". The model drew in 20% of ordinary turns and in two thirds
  of the turns that invited it. Asked to look from underneath, it still reached
  for `[[view top]]` or `[[view side]]` in 3 of 4 same-mode runs; the preset views
  probably need to go once `camera` exists.
- Do tutor objects persist for the whole step (prototype) or fade like ink on
  the learner's next action (today)? Persisting makes "the blue arrow" possible
  next turn, but clutters the scene.
- Option 1 is a large investment. Is mixing kinds in one lesson (a Green's
  theorem lesson with a surface, a flux lesson with a terrain) a real authoring
  goal, or is option 3 enough?
- The ChatGPT provider wasn't tested; its tool-call streaming may order text
  and calls differently.

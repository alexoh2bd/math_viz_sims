import type { LessonOfKind } from "../lesson.ts";
import type { FlowScene } from "../scenes/flow.ts";

const DEG = Math.PI / 180;

export const risingAirScene: FlowScene = {
  kind: "flow",
  F: (x, y, z) => [-y, x, z],
  Ftex: "\\langle -y,\\ x,\\ z \\rangle",
  fluxOf: "F",
  patches: [],
  probe: [0.8, 0.3, 1],
  extent: 1.6,
  zRange: [0, 2.4],
  arrowScale: 0.14,
};

export const risingAir: LessonOfKind<"flow"> = {
  id: "rising-air",
  title: "Spin and spread",
  topic: "Curl and divergence",
  section: "16.5",
  hook: "Warm air swirls up from a fire. How fast does it spin, and is it spreading out?",
  audience:
    "a talented high-school student: confident with single-variable calculus, but partial derivatives, vector fields, curl and divergence are probably new",
  intro: "Here's air swirling up over a fire. Let's measure how it spins and whether it spreads out.",
  reflect: {
    prompt: "Before you go: in your own words, what does the curl tell you about the air, and what does the divergence tell you?",
    say: "One last thing, in your own words.",
  },
  problem:
    "Over a campfire, air swirls round and rises, faster the higher it goes. Its velocity is $\\mathbf F(x, y, z) = \\langle -y,\\ x,\\ z \\rangle$. Find $\\operatorname{curl}\\mathbf F$ and $\\operatorname{div}\\mathbf F$, and say what each one means for the air.",
  outro:
    "$\\operatorname{curl}\\mathbf F = \\langle 0, 0, 2\\rangle$: everywhere, the air turns about a vertical axis, and a paddle wheel spins at half that, 1 radian per second. $\\operatorname{div}\\mathbf F = 1$: every bit of air is expanding, as warming air does.",
  recap: [
    "Compute $\\operatorname{curl}\\mathbf F = \\nabla\\times\\mathbf F$ and read it as turning: it points along the fastest wheel's axis, and the wheel spins at half its length.",
    "Tell turning from speed: air further out can move faster yet turn at the same rate.",
    "Compute $\\operatorname{div}\\mathbf F = \\nabla\\cdot\\mathbf F$ and read it as spreading out: positive means a puff of air grows.",
    "Rule out a gradient field from its curl: every $\\nabla f$ has $\\nabla\\times(\\nabla f) = \\mathbf 0$.",
  ],
  background:
    "For a vector field $\\mathbf F = \\langle P, Q, R\\rangle$, think of $\\mathbf F$ as the velocity of a fluid: at each point, the arrow says which way and how fast the fluid moves there.\n\n" +
    "Two questions about a fluid near a point: is it turning, and is it spreading out or bunching up? The curl and the divergence answer them. Both are made from partial derivatives of $P$, $Q$ and $R$, so they can change from point to point.",
  scene: risingAirScene,
  steps: [
    {
      id: "wheel",
      title: "Find the fastest spin",
      intro: "Put a tiny paddle wheel in the air and see which way it turns.",
      prompt:
        "A tiny paddle wheel sits in the air at the probe. The air pushes its blades round. Turn and tilt its axis until it spins as fast as it can, counterclockwise as you look down at it from the tip of its axis.",
      goal: "Find by experiment that the wheel spins fastest with its axis along curl F, here straight up.",
      hints: [
        "Watch the spin readout as you tilt. Is the air going round a horizontal axis anywhere, or a vertical one?",
        "Look at the arrows from above: the air goes round the $z$-axis.",
      ],
      insight: "It spins fastest with its axis straight up, at 1 radian per second. That direction is the direction of $\\operatorname{curl}\\mathbf F$.",
      say: "Straight up. That's the way it turns.",
      result: "A wheel spins fastest, 1 radian per second, with its axis straight up: the direction of $\\operatorname{curl}\\mathbf F$.",
      explain:
        "A paddle wheel at a point turns because the fluid pushes one side of it harder than the other. How fast it turns depends on which way its axis points.\n\n" +
        "The curl of $\\mathbf F$ is a vector that sums this up: it points along the axis where the wheel turns fastest (counterclockwise, by the right-hand rule), and its length measures how fast.",
      layers: ["field", "probe", "wheel"],
      tools: ["axis"],
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "spin", on: true }],
      answer: { kind: "scene", check: (s) => (s.axis[2] > Math.cos(8 * DEG) ? { ok: true } : { ok: false }) },
      onSolved: [{ type: "highlight", target: "wheel" }],
    },
    {
      id: "curl",
      title: "Compute the curl",
      intro: "Now compute it.",
      prompt:
        "Compute $\\operatorname{curl}\\mathbf F = \\nabla\\times\\mathbf F = \\left\\langle \\dfrac{\\partial R}{\\partial y} - \\dfrac{\\partial Q}{\\partial z},\\ \\dfrac{\\partial P}{\\partial z} - \\dfrac{\\partial R}{\\partial x},\\ \\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y} \\right\\rangle$ for $\\mathbf F = \\langle -y,\\ x,\\ z\\rangle$. Type it as <a, b, c>.",
      goal: "Compute curl F = ⟨0, 0, 2⟩ from the definition, and see it matches the wheel's best axis.",
      hints: [
        "Here $P = -y$, $Q = x$, $R = z$. Most of the partial derivatives are $0$.",
        "The last component is $\\frac{\\partial Q}{\\partial x} - \\frac{\\partial P}{\\partial y} = 1 - (-1)$.",
      ],
      insight: "$\\operatorname{curl}\\mathbf F = \\langle 0, 0, 2\\rangle$: straight up, as the wheel found. The wheel spins at half of its length.",
      say: "Straight up, just as the wheel found.",
      result: "$\\operatorname{curl}\\mathbf F = \\langle 0, 0, 2\\rangle$ everywhere.",
      explain:
        "The curl is easiest to remember as a determinant: $\\nabla\\times\\mathbf F = \\begin{vmatrix} \\mathbf i & \\mathbf j & \\mathbf k \\\\ \\partial_x & \\partial_y & \\partial_z \\\\ P & Q & R \\end{vmatrix}$, expanded along the top row like a cross product.\n\n" +
        "Each component compares two partial derivatives. The $\\mathbf k$-component, $Q_x - P_y$, measures turning in the $xy$-plane, about a vertical axis.",
      layers: ["field", "probe", "wheel"],
      tools: [],
      answer: {
        kind: "vector",
        vars: ["x", "y", "z"],
        target: ["0", "0", "2"],
        misconceptions: [
          { expr: ["0", "0", "0"], feedback: "Check the last component: it's $\\frac{\\partial Q}{\\partial x} - \\frac{\\partial P}{\\partial y}$, and $P = -y$.", mistake: "Drops the minus sign in $P = -y$, so $\\partial P/\\partial y$ cancels $\\partial Q/\\partial x$", say: "Watch that minus sign." },
          { expr: ["0", "0", "-2"], feedback: "Close: the order is $\\frac{\\partial Q}{\\partial x} - \\frac{\\partial P}{\\partial y}$, not the other way round.", mistake: "Subtracts in the wrong order: $\\partial P/\\partial y - \\partial Q/\\partial x$", say: "Flip it." },
          { expr: ["0", "0", "1"], feedback: "That's how fast the wheel spins. The curl is twice that.", mistake: "Gives the wheel's spin rate, which is half the curl", say: "That's the wheel's speed." },
        ],
      },
      onSolved: [{ type: "readout", name: "curl", on: true }],
    },
    {
      id: "half",
      title: "Faster out there?",
      intro: "Now move the wheel around.",
      prompt:
        "Far from the $z$-axis, the air moves faster. Move the probe out and back (keep the axis up). How does the wheel's spin change?",
      goal: "See that curl measures turning, not speed: the wheel spins at |curl F|/2 = 1 everywhere, though the air is faster further out.",
      hints: ["Move the probe and watch the spin readout, not the arrows.", "Every point of the air goes round once in the same time, like a turntable."],
      insight: "The spin stays at 1 radian per second everywhere: half of $|\\operatorname{curl}\\mathbf F| = 2$. Like a turntable, the air further out moves faster but turns at the same rate.",
      say: "Same spin, near or far.",
      result: "The spin is 1 radian per second everywhere, half of $|\\operatorname{curl}\\mathbf F| = 2$: curl measures turning, not speed.",
      explain:
        "For a fluid turning rigidly, like a turntable at angular speed $\\omega$, the velocity is $\\omega\\langle -y, x, 0\\rangle$ and the curl is $\\langle 0, 0, 2\\omega\\rangle$. So the curl is twice the angular speed, wherever you are.\n\n" +
        "A field can be fast without curl (a straight, steady wind) and slow with it. The curl is about turning, not speed.",
      layers: ["field", "probe", "wheel"],
      tools: ["probe", "axis"],
      onEnter: [{ type: "readout", name: "spin", on: true }, { type: "readout", name: "curl", on: true }, { type: "setAxis", az: 0, tilt: 0 }],
      answer: {
        kind: "choice",
        correct: "same",
        options: [
          { id: "faster", label: "It spins faster further out", feedback: "The air is faster out there, but move the probe and watch the spin readout.", mistake: "Confuses how fast the air moves with how fast it turns", say: "Watch the spin, not the arrows." },
          { id: "same", label: "Always half of $|\\operatorname{curl}\\mathbf F|$" },
          { id: "equal", label: "Always equal to $|\\operatorname{curl}\\mathbf F|$", feedback: "Compare the spin readout with the curl's length.", mistake: "Thinks a wheel spins at the full $|\\operatorname{curl}\\mathbf F|$, not half of it", say: "Compare the two readouts." },
        ],
      },
    },
    {
      id: "div",
      title: "Is it spreading out?",
      intro: "Now the other question: is the air spreading out?",
      prompt: "Compute $\\operatorname{div}\\mathbf F = \\nabla\\cdot\\mathbf F = \\dfrac{\\partial P}{\\partial x} + \\dfrac{\\partial Q}{\\partial y} + \\dfrac{\\partial R}{\\partial z}$.",
      goal: "Compute div F = 0 + 0 + 1 = 1: the swirl contributes nothing; the rising part does.",
      hints: ["$P = -y$ doesn't change with $x$.", "Only $R = z$ changes in its own direction."],
      insight: "$\\operatorname{div}\\mathbf F = 0 + 0 + 1 = 1$. The swirl adds nothing; the rising part, faster higher up, stretches the air.",
      say: "The rising part spreads it out.",
      result: "$\\operatorname{div}\\mathbf F = 1$: the swirl adds nothing, and the rising part spreads the air out.",
      explain:
        "Divergence measures how much a fluid spreads out from a point: the net rate at which it flows out of a tiny box around the point, per unit volume. Positive means more flows out than in (a source, or expanding fluid); negative means it bunches up.\n\n" +
        "$\\frac{\\partial P}{\\partial x}$ asks whether the $x$-speed grows as you go in the $x$ direction: if it does, the fluid ahead runs away from the fluid behind.",
      layers: ["field", "probe"],
      tools: ["probe"],
      onEnter: [{ type: "readout", name: "F", on: true }],
      answer: {
        kind: "expression",
        vars: ["x", "y", "z"],
        target: "1",
        misconceptions: [
          { expr: "0", feedback: "The swirl adds nothing, true. But what about $\\frac{\\partial R}{\\partial z}$?", mistake: "Leaves out $\\partial R/\\partial z$, counting only the swirl", say: "What about the rising part?" },
          { expr: "z", feedback: "That's $R$ itself. Divergence takes $\\frac{\\partial R}{\\partial z}$.", mistake: "Uses $R$ itself instead of $\\partial R/\\partial z$", say: "Differentiate it first." },
          { expr: "-y+x+z", feedback: "That adds up the components. Divergence adds up their partial derivatives.", mistake: "Adds the components without differentiating", say: "One step short." },
        ],
      },
      onSolved: [{ type: "readout", name: "div", on: true }],
    },
    {
      id: "puff",
      title: "Watch a puff",
      intro: "Let's watch some air do it.",
      prompt: "Release a puff of air at the probe and let the flow carry it for a second. Does its volume grow, shrink or stay the same? Predict first, then watch.",
      goal: "See divergence as expansion: a small puff of air grows in volume where div F > 0.",
      hints: ["$\\operatorname{div}\\mathbf F = 1 > 0$: is more air leaving a small region than entering it?", "Release the puff and read its volume."],
      insight: "It grows: by about $e^{1} \\approx 2.7$ in one second, since $\\operatorname{div}\\mathbf F = 1$. Air spreading out is positive divergence.",
      say: "Watch it swell.",
      result: "A puff of air grows by about $e \\approx 2.7$ in one second: positive divergence is expanding air.",
      layers: ["field", "probe", "puff"],
      tools: ["probe", "puff"],
      onEnter: [{ type: "readout", name: "puff", on: true }, { type: "readout", name: "div", on: true }],
      answer: {
        kind: "choice",
        correct: "grow",
        options: [
          { id: "grow", label: "It grows" },
          { id: "shrink", label: "It shrinks", feedback: "Is $\\operatorname{div}\\mathbf F$ positive or negative here? Release a puff and see.", mistake: "Reads positive divergence as air bunching up", say: "Positive or negative?" },
          { id: "same", label: "It keeps its volume", feedback: "That would be $\\operatorname{div}\\mathbf F = 0$. Release a puff and watch.", mistake: "Treats the flow as if its divergence were $0$", say: "Watch the volume readout." },
        ],
      },
    },
    {
      id: "gradient",
      title: "Could it be a gradient?",
      intro: "One last question.",
      prompt: "Could this air flow be the gradient of some function, $\\mathbf F = \\nabla f$?",
      goal: "Use the theorem that a conservative field has zero curl: curl F ≠ 0, so F is not a gradient.",
      hints: ["What is $\\operatorname{curl}(\\nabla f)$ for any $f$ with continuous second partial derivatives?"],
      insight: "No. Every gradient has zero curl, $\\nabla\\times(\\nabla f) = \\mathbf 0$, and this $\\mathbf F$ has curl $\\langle 0, 0, 2\\rangle$. Air going round in circles can't be running downhill on any $f$.",
      say: "Circles can't run downhill.",
      result: "$\\mathbf F$ is not a gradient: every $\\nabla f$ has zero curl, and $\\operatorname{curl}\\mathbf F \\neq \\mathbf 0$.",
      explain:
        "If $\\mathbf F = \\nabla f = \\langle f_x, f_y, f_z\\rangle$, the components of its curl are differences like $f_{zy} - f_{yz}$, which are $0$ by Clairaut's theorem. So a gradient field has no curl.\n\n" +
        "On all of space the converse holds too: a field with zero curl is a gradient (conservative).",
      layers: ["field", "probe", "wheel"],
      tools: [],
      answer: {
        kind: "choice",
        correct: "no",
        options: [
          { id: "yes", label: "Yes", feedback: "What is the curl of a gradient field?", mistake: "Misses that every gradient field has zero curl", say: "Think about the curl." },
          { id: "no", label: "No: its curl isn't $\\mathbf 0$" },
          { id: "div", label: "No: its divergence isn't $0$", feedback: "Gradients can have divergence: $\\nabla\\cdot\\nabla f$ is the Laplacian. What do they never have?", mistake: "Thinks a gradient must have zero divergence; it's the curl that must be $\\mathbf 0$", say: "Right answer, wrong reason." },
        ],
      },
    },
  ],
};

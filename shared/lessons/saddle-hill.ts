import type { LessonOfKind } from "../lesson.ts";

export const saddleHill: LessonOfKind<"field"> = {
  id: "saddle-hill",
  title: "Up, down and back where you started",
  topic: "Line integrals",
  section: "16.3",
  hook: "Climb, descend and end where you started: what does a field add up to round a loop?",
  audience:
    "a talented high-school student: confident with single-variable calculus, but partial derivatives, vector fields and line integrals are probably new",
  intro: "These arrows bend round, but do they push you round?",
  reflect: {
    prompt: "Before you go: in your own words, why does a walk all the way round come out at zero in this field?",
    say: "One last thing, in your own words.",
  },
  outro:
    "That's the whole problem: $\\mathbf F = (y,\\ x)$ is the slope of the hill $f = xy$, so the running total is how far you've climbed, and $\\oint_C y\\,dx + x\\,dy = 0$ round any loop.",
  recap: [
    "Spot a field with no curl: paddle wheels don't turn anywhere.",
    "Read a line integral of a slope field as the change in height: end minus start.",
    "Explain why any closed loop in a slope field has circulation 0.",
  ],
  problem:
    "The arrows of $\\mathbf F = (y,\\ x)$ sweep in and out around the centre. Find the circulation counter-clockwise round the unit circle $C$, $\\oint_C y\\,dx + x\\,dy$, and watch how the running total gets there.",
  scene: {
    kind: "field",
    field: {
      P: (_x, y) => y,
      Q: (x) => x,
      tex: "(y,\\ x)",
    },
    surface: "the curl surface",
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.3,
    extent: 2.5,
  },
  steps: [
    {
      id: "spin",
      title: "Does it spin?",
      predict: {
        prompt: "The arrows sweep round the centre, in from two sides and out to the other two. Drop tiny paddle wheels in this field. What will they do?",
        say: "Quick guess first.",
        options: [
          { id: "centre", label: "Spin fastest near the centre", reveal: "You guessed the centre, but no wheel turns anywhere, not even there." },
          { id: "out", label: "Spin fastest far out", reveal: "Far out the arrows are longer, but no wheel turns anywhere." },
          { id: "still", label: "Not spin at all", reveal: "You called it: no wheel turns anywhere." },
        ],
      },
      intro: "Let's test it.",
      prompt: "Now test your guess. Drop a wheel near the centre and another well away from it, outside the circle.",
      goal: "See that no paddle wheel turns anywhere: the field's arrows bend, but it has no twist (zero curl).",
      hints: [
        "One wheel close to the middle, one well outside the circle.",
        "Look at the arrows on either side of a wheel. Do the pushes on opposite sides balance?",
      ],
      insight:
        "No wheel turns anywhere. The arrows bend, but at every point the pushes on opposite sides of a wheel balance. A field can curve without twisting.",
      say: "Not a flicker.",
      result: "No paddle wheel turns anywhere in $(y,\\ x)$.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F = (y,\\ x)$" },
      onEnter: [{ type: "camera", view: "top" }],
      answer: {
        kind: "scene",
        check: (s) =>
          s.probes.some((p) => Math.hypot(p.x, p.y) < 0.5) && s.probes.some((p) => Math.hypot(p.x, p.y) > 1.1) ? { ok: true } : { ok: false },
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Check it with the formula.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $\\mathbf F = (P, Q)$, so here $P = y$ and $Q = x$. ($\\partial Q/\\partial x$ means: differentiate $Q$ in $x$, holding $y$ fixed.) What is the curl?",
      goal: "Compute curl = 1 − 1 = 0, confirming the still wheels.",
      hints: [
        "$\\partial Q/\\partial x$: differentiate $Q = x$ in $x$. $\\partial P/\\partial y$: differentiate $P = y$ in $y$.",
        "Both are 1. The curl subtracts them.",
      ],
      insight:
        "The curl is $1 - 1 = 0$ everywhere, just as the wheels showed. So by Green's theorem the circulation round $C$ is the volume under a flat surface at height 0: zero.",
      say: "Zero, everywhere.",
      result: "The curl of $(y,\\ x)$ is $0$ everywhere, so Green's theorem gives circulation $0$.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$" },
      answer: {
        kind: "number",
        target: 0,
        tolerance: 0.001,
        misconceptions: [
          { value: 2, feedback: "That's $\\partial Q/\\partial x + \\partial P/\\partial y$. The curl subtracts them.", mistake: "Adds $\\partial P/\\partial y$ instead of subtracting it", say: "Subtract, don't add." },
          { value: 1, feedback: "That's $\\partial Q/\\partial x$ on its own. Now subtract $\\partial P/\\partial y$.", mistake: "Stops at $\\partial Q/\\partial x$, leaves out $\\partial P/\\partial y$", say: "That's half of it." },
        ],
      },
    },
    {
      id: "walk",
      title: "Walk round",
      predict: {
        prompt:
          "The circulation round $C$ is 0. As you walk round, a running total adds up $\\mathbf F \\cdot d\\mathbf r$: the push along your path times each small step. What will the running total do along the way?",
        say: "Picture the walk.",
        options: [
          { id: "flat", label: "Stay at 0 the whole way", reveal: "It doesn't stay at 0: it rises and falls twice before landing back on 0." },
          { id: "updown", label: "Go up and down, end at 0", reveal: "You called it: up, down, up, down, and back to 0." },
          { id: "drift", label: "Climb all the way, then jump back", reveal: "No jump: it rises and falls smoothly, twice, and ends at 0." },
        ],
      },
      intro: "Walk it and watch the total.",
      prompt: "Press Walk round C and watch the running total as the walker goes round.",
      goal: "See the running total rise and fall (the field helps, then hinders) and return to exactly 0 after a full lap.",
      hints: ["Press Walk round C under the scene and watch the running total, not just the end."],
      insight:
        "The total rises to $0.5$, falls back to 0 at the top, dips to $-0.5$, and so on twice round, ending at exactly 0. Where the field points along your path it helps, where it points against you it hinders, and over a lap it all cancels.",
      say: "Up, down, back to zero.",
      result: "The running total rises and falls twice and ends at exactly $0$.",
      layers: ["arrows", "region", "boundary", "walker"],
      tools: ["walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "boundary" },
      ],
      answer: {
        kind: "scene",
        check: (s) => (s.walk.laps >= 1 ? { ok: true } : { ok: false }),
      },
    },
    {
      id: "height",
      title: "The hidden hill",
      intro: "Here's the secret of this field.",
      prompt:
        "This field is the slope of a hill whose height is $f(x, y) = xy$: its arrows point uphill, longer where it's steeper. So the running total is just how far you've climbed: $f$ where you are minus $f$ where you started. What does the running total read at the point $\\left(\\tfrac{1}{\\sqrt2},\\ \\tfrac{1}{\\sqrt2}\\right)$, an eighth of the way round?",
      goal: "Use the potential: the line integral from (1, 0) to (1/√2, 1/√2) is f(end) − f(start) = 1/2 − 0 = 1/2.",
      hints: [
        "You started at $(1, 0)$, where $f = 1 \\cdot 0 = 0$.",
        "At $\\left(\\tfrac{1}{\\sqrt2},\\ \\tfrac{1}{\\sqrt2}\\right)$, $f = \\tfrac{1}{\\sqrt2} \\cdot \\tfrac{1}{\\sqrt2}$.",
      ],
      insight:
        "The total there is $\\tfrac12 - 0 = \\tfrac12$, the highest point of the lap. A full lap ends where it started, at the same height, so the total is 0: that's why every loop in this field has circulation 0.",
      say: "Half. You've climbed a half.",
      result: "Running total $=$ height climbed $= f(\\text{end}) - f(\\text{start})$, so $\\tfrac12$ at the eighth point.",
      layers: ["arrows", "region", "boundary", "walker"],
      tools: ["walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "readout", name: "circulation", on: true },
        { type: "mark", mark: { kind: "point", at: [Math.SQRT1_2, Math.SQRT1_2] } },
      ],
      answer: {
        kind: "number",
        target: 0.5,
        tolerance: 0.005,
        misconceptions: [
          { value: Math.SQRT2, feedback: "That's $x + y$ there. The height of the hill is $xy$.", mistake: "Adds the coordinates instead of multiplying them", say: "Multiply, don't add." },
          { value: 0, feedback: "The total is 0 after a full lap, but an eighth of the way round you're partway up the hill.", mistake: "Thinks the running total is 0 all the way round", say: "Not yet: you're partway up." },
          { value: 1, feedback: "Check the product $\\tfrac{1}{\\sqrt2} \\cdot \\tfrac{1}{\\sqrt2}$: what is $\\sqrt2 \\cdot \\sqrt2$?", mistake: "Slips multiplying $\\tfrac{1}{\\sqrt2} \\cdot \\tfrac{1}{\\sqrt2}$", say: "Check the product." },
        ],
      },
    },
    {
      id: "bigger",
      title: "A bigger circle",
      predict: {
        prompt: "Now make $C$ twice as big. How does the highest point of the running total change?",
        say: "Predict first.",
        options: [
          { id: "same", label: "It stays the same", reveal: "It grows: on the bigger circle you reach higher ground." },
          { id: "x2", label: "It doubles", reveal: "More than double: both $x$ and $y$ double, so $xy$ grows four times." },
          { id: "x4", label: "It grows 4 times", reveal: "You called it: $x$ and $y$ both double, so the height $xy$ grows four times." },
        ],
      },
      intro: "Work it out, then walk it.",
      prompt:
        "On a circle of radius 2, what's the highest the running total reaches? Work it out, then drag the radius to 2 and walk to check.",
      goal: "Transfer the potential idea: the highest point on the radius-2 circle is (√2, √2), where xy = 2; the lap total is still 0.",
      hints: [
        "The highest point is still an eighth of the way round, now at $(\\sqrt2,\\ \\sqrt2)$.",
        "The total there is $f = xy$ at that point, minus $f = 0$ at the start $(2, 0)$.",
      ],
      insight:
        "The highest total is $\\sqrt2 \\cdot \\sqrt2 = 2$, four times as high. But a full lap still comes back to 0: it doesn't matter how big the loop is, only that it ends where it started.",
      say: "Two. And still zero round the lap.",
      result: "On the radius-2 circle the total peaks at $2$, and a full lap still gives $0$.",
      layers: ["arrows", "region", "boundary", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$" },
      onEnter: [{ type: "readout", name: "circulation", on: true }],
      answer: {
        kind: "number",
        target: 2,
        tolerance: 0.005,
        misconceptions: [
          { value: 1, feedback: "That doubles it. Both $x$ and $y$ double, so their product grows four times.", mistake: "Scales the height with $R$ instead of $R^2$", say: "Bigger than that." },
          { value: 4, feedback: "That's $R^2$. Where on the bigger circle is the highest point, and what is $xy$ there?", mistake: "Uses $R^2$ instead of $xy$ at the highest point", say: "Check the point." },
          { value: 0.5, feedback: "That's the unit circle. On the bigger circle you climb higher.", mistake: "Doesn't rescale the point to the new radius", say: "Higher ground now." },
          { value: 0, feedback: "A full lap gives 0, but the question is the highest the total reaches on the way.", mistake: "Gives the lap total, not the highest running total", say: "The highest, not the end." },
        ],
      },
      onSolved: [{ type: "setRadius", value: 2 }],
    },
  ],
};

import type { LessonOfKind } from "../lesson.ts";

/** Water speed: fastest (3) along the line y = 1, slower to either side. */
const speed = (y: number) => 3 - (y - 1) ** 2 / 4;

export const riverShear: LessonOfKind<"field"> = {
  id: "river-shear",
  title: "Can a straight river spin a wheel?",
  topic: "Curl",
  section: "16.5",
  hook: "Every current in a straight river points downstream. Can it still spin a paddle wheel?",
  audience:
    "a talented high-school student: confident with single-variable calculus, but partial derivatives, vector fields and line integrals are probably new",
  intro: "Every arrow points straight ahead. Can this river turn a wheel?",
  reflect: {
    prompt: "Before you go: in your own words, how can water flowing in straight lines still turn a paddle wheel?",
    say: "One last thing, in your own words.",
  },
  outro:
    "That's the whole problem: the river has curl $\\tfrac{y-1}{2}$ even though it flows in straight lines, and $\\oint_C \\mathbf F \\cdot d\\mathbf r = -\\tfrac{\\pi}{2}$ round the unit circle.",
  recap: [
    "Tell speed from spin: a wheel turns when the flow differs across it, not when the flow is fast.",
    "Compute the curl of a flow with only one component.",
    "Read a negative curl as a clockwise twist.",
    "Find the volume under a tilted plane over a disk: its height at the centre times the area.",
  ],
  problem:
    "A river flows to the right, fastest along the line $y = 1$: $\\mathbf F = \\left(3 - \\tfrac{(y-1)^2}{4},\\ 0\\right)$. Every arrow points straight ahead. Can it turn a paddle wheel, and what is its circulation counter-clockwise round the unit circle $C$?",
  scene: {
    kind: "field",
    field: {
      P: (_x, y) => speed(y),
      Q: () => 0,
      tex: "\\left(3 - \\tfrac{(y-1)^2}{4},\\ 0\\right)",
    },
    surface: "the tilted plane",
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.6,
    extent: 2.5,
  },
  steps: [
    {
      id: "spin",
      title: "Speed or spin?",
      predict: {
        prompt:
          "The water is fastest along the line $y = 1$, at the top of the circle, and slower further from it. Where would a paddle wheel spin fastest?",
        say: "Quick guess first.",
        options: [
          { id: "fast", label: "On the fastest line", reveal: "You guessed the fastest line, but a wheel there doesn't turn at all." },
          { id: "away", label: "Away from the fastest line", reveal: "You called it: the wheel on the fastest line stays still, and the ones away from it turn." },
          { id: "nowhere", label: "Nowhere: the water flows straight", reveal: "Straight water can still turn a wheel: the ones away from the fastest line do turn." },
        ],
      },
      intro: "Let's test it.",
      prompt:
        "Now test your guess. Drop one wheel on the fastest line $y = 1$ (the top of the circle) and another below the $x$-axis, and watch which way each turns.",
      goal: "See that a wheel on the line of fastest flow doesn't turn, while wheels where the speed changes across them do: curl measures how the flow differs from one side to the other, not how fast it is.",
      hints: [
        "One wheel right at the top of the circle, one in the bottom half.",
        "A wheel turns when the water on one side of it moves faster than the water on the other side. Which wheel has that?",
      ],
      insight:
        "The wheel on the fastest line stays still: the water above and below it moves equally fast. Lower down, the water above a wheel is faster than the water below it, so the wheel is dragged round clockwise. Speed doesn't turn a wheel; a difference in speed across it does.",
      say: "Fast water, no spin.",
      result: "Wheels turn where the speed changes across them, not where the water is fastest.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F$" },
      onEnter: [{ type: "camera", view: "top" }],
      answer: {
        kind: "scene",
        check: (s) => (s.probes.some((p) => Math.abs(p.y - 1) < 0.15) && s.probes.some((p) => p.y < 0) ? { ok: true } : { ok: false }),
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Now put a formula on it.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $\\mathbf F = (P, Q)$. Here $P = 3 - \\tfrac{(y-1)^2}{4}$ and $Q = 0$. ($\\partial P/\\partial y$ means: differentiate $P$ in $y$, holding $x$ fixed.) Type the curl as a formula in $x$ and $y$.",
      goal: "Compute curl = −∂P/∂y = (y − 1)/2: zero on the fastest line, negative (clockwise) below it, positive above it.",
      hints: [
        "$Q = 0$, so $\\partial Q/\\partial x = 0$. Everything comes from $-\\partial P/\\partial y$.",
        "Differentiating $\\tfrac{(y-1)^2}{4}$ in $y$ gives $\\tfrac{2(y-1)}{4}$. Mind the two minus signs.",
      ],
      insight:
        "The curl is $\\tfrac{y-1}{2}$. It's zero on the fastest line $y = 1$, negative below it (clockwise, like your wheel) and positive above it. Drawn as height it's a tilted plane, and over the whole unit disk it sits below the floor.",
      say: "A tilted plane, under the floor.",
      result: "The river's curl is $\\tfrac{y-1}{2}$: zero on $y = 1$, negative below it.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$" },
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "(y - 1)/2",
        misconceptions: [
          { expr: "(1 - y)/2", feedback: "Right size, wrong sign. The curl is $0 - \\partial P/\\partial y$, and $P$ has a minus sign of its own: did both survive?", mistake: "Loses the minus in $-\\partial P/\\partial y$", say: "So close. Watch the sign." },
          { expr: "0", feedback: "Straight arrows can still twist: $\\partial Q/\\partial x$ is 0, but $\\partial P/\\partial y$ isn't.", mistake: "Thinks straight flow has no curl; leaves out $\\partial P/\\partial y$", say: "Not quite. Look at P." },
          { expr: "(y - 1)/4", feedback: "Check the power rule: the derivative of $(y-1)^2$ is $2(y-1)$.", mistake: "Power-rule slip: drops the factor 2 from $(y-1)^2$", say: "Check the power rule." },
          { expr: "3 - (y - 1)^2/4", feedback: "That's $P$ itself. Differentiate it in $y$ first.", mistake: "Gives the field component, not its derivative", say: "One step short." },
        ],
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "label", on: "solid", text: "$z = \\operatorname{curl} \\mathbf F = \\tfrac{y-1}{2}$" },
      ],
    },
    {
      id: "volume",
      title: "Add up the twist",
      predict: {
        prompt:
          "Walking counter-clockwise round $C$, you go left against the water along the top and right with it along the bottom. Overall, does the river push you along, hold you back, or come out even?",
        say: "Which wins, top or bottom?",
        options: [
          { id: "with", label: "Pushes me along", reveal: "The top wins, and there you're walking against the fastest water, so overall it holds you back." },
          { id: "against", label: "Holds me back", reveal: "You called it: you fight fast water at the top and get help from slower water at the bottom, so it holds you back." },
          { id: "even", label: "Comes out even", reveal: "Not even: the water at the top is faster than at the bottom, so the fight beats the help." },
        ],
      },
      intro: "Now find it exactly.",
      prompt:
        "By Green's theorem, the circulation round $C$ is the volume under the curl surface over the disk, counting volume below the floor as negative. Find the circulation round $C$.",
      goal: "Find the signed volume under the tilted plane (y − 1)/2 over the unit disk: its average height is its height at the centre, −1/2, so the volume is −1/2 × π = −π/2.",
      hints: [
        "The plane tilts evenly: what it gains above the centre it loses below. So its average height over the disk is its height at the centre.",
        "At the centre the curl is $\\tfrac{0-1}{2} = -\\tfrac12$. Multiply by the area of the disk.",
      ],
      insight:
        "Volume $= -\\tfrac12 \\times \\pi = -\\tfrac{\\pi}{2} \\approx -1.571$. The minus sign says the river holds you back: the clockwise twist inside wins.",
      say: "Negative: it holds you back.",
      result: "Circulation $= -\\tfrac12 \\times \\pi = -\\tfrac{\\pi}{2}$.",
      layers: ["arrows", "region", "boundary", "solid"],
      tools: [],
      labels: { region: "$D$", solid: "$z = \\tfrac{y-1}{2}$" },
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "number",
        target: -Math.PI / 2,
        tolerance: 0.005,
        misconceptions: [
          { value: Math.PI / 2, feedback: "Right size. Check the sign: the whole plane is below the floor over the disk.", mistake: "Drops the sign of a negative curl", say: "Right size. Check the sign." },
          { value: -0.5, feedback: "That's the height at the centre. Multiply by the area of the disk.", mistake: "Gives the average curl, not curl times area", say: "Now times the area." },
          { value: -Math.PI, feedback: "Check the curl at the centre: put $y = 0$ into $\\tfrac{y-1}{2}$.", mistake: "Uses $y - 1$ for the curl, losing the $\\tfrac12$", say: "Check the height at the centre." },
          { value: 0, feedback: "It would cancel if the plane crossed the floor at the centre of the disk, but it crosses at $y = 1$, the top of the circle.", mistake: "Assumes a tilted plane always cancels over a disk", say: "Not even. Look where it crosses the floor." },
        ],
      },
      onSolved: [{ type: "readout", name: "volume", on: true }],
    },
    {
      id: "walk",
      title: "Check it the long way",
      intro: "Let's walk it.",
      prompt: "Now add up $\\mathbf F \\cdot d\\mathbf r$ directly by walking once round $C$. Press Walk round C and watch the running total.",
      goal: "See the line integral computed directly agrees with the volume, −π/2: the running total drops on the top half (against fast water) and only partly recovers on the bottom half.",
      hints: ["Press Walk round C under the scene and let the walker get all the way round."],
      insight:
        "The walk gives $-1.571$ too. The total drops a long way on the top half, against the fast water, and the slower water along the bottom only wins part of it back.",
      say: "Same number.",
      result: "Walking round $C$ gives $\\oint_C \\mathbf F \\cdot d\\mathbf r = -\\tfrac{\\pi}{2}$ too.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "boundary" },
      ],
      answer: {
        kind: "scene",
        check: (s) => (s.walk.laps >= 1 ? { ok: true } : { ok: false }),
      },
    },
    {
      id: "double",
      title: "Double the circle",
      predict: {
        prompt: "If the radius of $C$ doubles, how does the circulation change?",
        say: "Predict first.",
        options: [
          { id: "x2", label: "2 times as much", reveal: "More than twice: the area grows four times, and the plane's height at the centre stays $-\\tfrac12$." },
          { id: "x4", label: "4 times as much", reveal: "You called it: four times, because the area grows four times and the height at the centre doesn't change." },
          { id: "x16", label: "16 times as much", reveal: "Not sixteen: the plane's average height stays $-\\tfrac12$, so only the area matters: four times." },
          { id: "zero", label: "It becomes zero", reveal: "Part of the plane rises above the floor now, but not enough: its average is still $-\\tfrac12$, so four times as much." },
        ],
      },
      intro: "Work it out, then check.",
      prompt: "What is the circulation round a circle of radius 2? Work it out, then drag the radius to check.",
      goal: "Reason that the plane's average over any disk centred at the origin is its centre value −1/2, so the circulation is −πR²/2, which is −2π at R = 2.",
      hints: [
        "The bigger disk is still centred at the origin, so the plane's average height over it is still its height at the centre.",
        "Average height $-\\tfrac12$, area $\\pi \\cdot 2^2 = 4\\pi$.",
      ],
      insight:
        "Circulation $= -\\tfrac12 \\times \\pi R^2$, so at $R = 2$ it's $-2\\pi \\approx -6.283$. The top of the bigger circle pokes above the fastest line into counter-clockwise twist, but the clockwise part below still wins.",
      say: "Minus two pi.",
      result: "Circulation $= -\\tfrac{\\pi R^2}{2}$: $-2\\pi$ at radius 2.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$", solid: "$z = \\tfrac{y-1}{2}$" },
      answer: {
        kind: "number",
        target: -2 * Math.PI,
        tolerance: 0.005,
        misconceptions: [
          { value: 2 * Math.PI, feedback: "Right size. Check the sign: the plane's average height is still negative.", mistake: "Drops the sign of a negative curl", say: "Right size. Check the sign." },
          { value: -Math.PI, feedback: "That's twice as much. The area grows four times when the radius doubles.", mistake: "Scales the area with $R$ instead of $R^2$", say: "Check the area." },
          { value: -8 * Math.PI, feedback: "That's sixteen times. The plane's average height doesn't change; only the area grows.", mistake: "Scales by $R^4$ as if the curl grew with $r^2$", say: "Too big. Only the floor grows." },
          { value: 0, feedback: "Part of the plane is above the floor now, but its average over the disk is still its height at the centre, $-\\tfrac12$.", mistake: "Assumes the positive and negative parts cancel", say: "Not even. Find the average height." },
        ],
      },
      onSolved: [
        { type: "setRadius", value: 2 },
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "solid" },
      ],
    },
  ],
};

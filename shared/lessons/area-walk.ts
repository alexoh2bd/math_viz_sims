import type { LessonOfKind } from "../lesson.ts";

export const areaWalk: LessonOfKind<"field"> = {
  id: "area-walk",
  title: "Measure an area by walking round it",
  topic: "Green's theorem",
  section: "16.4",
  hook: "A surveyor walks once round a field and reads off its area.",
  audience:
    "a talented high-school student: confident with single-variable calculus, but partial derivatives, vector fields and line integrals are probably new",
  intro: "This field turns like a record. Let's walk round it.",
  reflect: {
    prompt: "Before you go: in your own words, how can a walk around the edge of a region tell you its area?",
    say: "One last thing, in your own words.",
  },
  outro:
    "That's the whole problem: $\\oint_C -y\\,dx + x\\,dy = 2\\pi R^2$, twice the area inside $C$. Halve the field and the walk measures the area itself.",
  recap: [
    "Spot a constant curl from paddle wheels that all spin at the same rate.",
    "Compute a curl $\\partial Q/\\partial x - \\partial P/\\partial y$ for a simple field.",
    "Use Green's theorem: when the curl is constant, the circulation is curl times area.",
    "Build a field whose circulation measures area, like a surveyor.",
  ],
  problem:
    "The field $\\mathbf F = (-y,\\ x)$ turns like a spinning record. Find its circulation counter-clockwise around the circle $C$ of radius 1, $\\oint_C -y\\,dx + x\\,dy$, and find out what it has to do with the area inside $C$.",
  scene: {
    kind: "field",
    field: {
      P: (_x, y) => -y,
      Q: (x) => x,
      tex: "(-y,\\ x)",
    },
    surface: "the lid",
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.3,
    extent: 2.5,
  },
  steps: [
    {
      id: "spin",
      title: "Where does it spin?",
      predict: {
        prompt:
          "The arrows get longer further out: the field moves faster there, like the outside of a spinning record. Drop tiny paddle wheels in it. Where would they spin fastest?",
        say: "Quick guess first.",
        options: [
          { id: "centre", label: "Near the centre", reveal: "You guessed the centre, but the centre wheel spins exactly as fast as the outer one." },
          { id: "edge", label: "Near the edge", reveal: "Faster arrows out there, but the wheels spin at exactly the same rate." },
          { id: "same", label: "The same everywhere", reveal: "You called it: every wheel spins at the same rate." },
          { id: "none", label: "They don't spin", reveal: "They do spin, and all at the same rate." },
        ],
      },
      intro: "Let's test it.",
      prompt: "Now test your guess. Click inside the circle to drop a wheel near the centre and another near the edge, and compare how fast they turn.",
      goal: "See that every paddle wheel spins at the same rate: the field's twist (curl) is the same everywhere, even though the field is faster further out.",
      hints: [
        "One wheel close to the middle, one close to the circle.",
        "A wheel turns because the flow on one side of it is faster than on the other. Is that difference bigger out at the edge?",
      ],
      insight:
        "Every wheel spins at the same rate. Further out the field is faster, but what turns a wheel is the difference between its two sides, and that is the same everywhere. That local twist is called the curl.",
      say: "Same speed. Surprised?",
      result: "Every paddle wheel spins at the same rate: the curl is the same everywhere.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F = (-y,\\ x)$" },
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "scene",
        check: (s) =>
          s.probes.some((p) => Math.hypot(p.x, p.y) < 0.35 * s.radius) && s.probes.some((p) => Math.hypot(p.x, p.y) > 0.7 * s.radius)
            ? { ok: true }
            : { ok: false },
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Now put a number on it.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $\\mathbf F = (P, Q)$, so here $P = -y$ and $Q = x$. ($\\partial Q/\\partial x$ means: differentiate $Q$ in $x$, holding $y$ fixed.) What is the curl?",
      goal: "Compute the scalar curl ∂Q/∂x − ∂P/∂y = 1 − (−1) = 2, a constant, matching the identical wheels.",
      hints: [
        "$\\partial Q/\\partial x$: differentiate $Q = x$ with respect to $x$.",
        "$\\partial P/\\partial y$: differentiate $P = -y$ with respect to $y$. Then subtract it.",
      ],
      insight:
        "The curl is $1 - (-1) = 2$ at every point. Drawn as a height over the disk, it's a flat lid at height 2: a cylinder.",
      say: "Two, everywhere. A flat lid.",
      result: "The curl of $(-y,\\ x)$ is $2$ at every point.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F$" },
      answer: {
        kind: "number",
        target: 2,
        tolerance: 0.001,
        misconceptions: [
          { value: 0, feedback: "That's $\\partial Q/\\partial x + \\partial P/\\partial y$. The curl subtracts $\\partial P/\\partial y = -1$.", mistake: "Adds $\\partial P/\\partial y$ instead of subtracting it", say: "Watch the sign." },
          { value: 1, feedback: "That's $\\partial Q/\\partial x$ on its own. Now subtract $\\partial P/\\partial y$.", mistake: "Stops at $\\partial Q/\\partial x$, leaves out $\\partial P/\\partial y$", say: "That's half of it." },
          { value: -2, feedback: "Right size, wrong sign. The wheels turn counter-clockwise, so the curl is positive.", mistake: "Subtracts in the wrong order: $\\partial P/\\partial y - \\partial Q/\\partial x$", say: "Flip it." },
        ],
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "label", on: "solid", text: "$z = \\operatorname{curl} \\mathbf F = 2$" },
      ],
    },
    {
      id: "volume",
      title: "Turn it into a volume",
      intro: "Now the trick.",
      prompt:
        "Green's theorem says the circulation around $C$ equals the volume under the curl surface over the disk inside $C$. Here that's a cylinder of height 2 on the unit disk. What is its volume?",
      goal: "Use Green's theorem with constant curl: volume = 2 × area of the unit disk = 2π.",
      hints: [
        "A cylinder's volume is the area of its base times its height.",
        "The base is the unit disk, area $\\pi \\cdot 1^2$.",
      ],
      insight: "Volume $= 2 \\times \\pi = 2\\pi \\approx 6.283$. When the curl is constant, the volume is just curl times area.",
      say: "So the circulation should be two pi.",
      result: "Volume under the curl surface $= 2 \\times \\pi = 2\\pi$.",
      layers: ["arrows", "region", "boundary", "solid"],
      tools: [],
      labels: { region: "$D$", solid: "$z = 2$" },
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "number",
        target: 2 * Math.PI,
        tolerance: 0.005,
        misconceptions: [
          { value: Math.PI, feedback: "That's the area of the base. The cylinder is 2 tall.", mistake: "Finds the area of the disk, forgets the height (the curl)", say: "That's just the floor." },
          { value: 4 * Math.PI, feedback: "That's the circumference times the height: the area of the cylinder's wall, not its volume.", mistake: "Uses the circumference $2\\pi r$ instead of the area $\\pi r^2$", say: "That's the wall, not the volume." },
          { value: 2, feedback: "That's the height. Multiply by the area of the base.", mistake: "Gives the curl, not curl times area", say: "Now times the area." },
        ],
      },
      onSolved: [{ type: "readout", name: "volume", on: true }],
    },
    {
      id: "walk",
      title: "Check it the long way",
      predict: {
        prompt: "Now walk once round $C$ counter-clockwise. On the circle, which way does the field point compared with the way you're walking?",
        say: "Look at the arrows on the circle.",
        options: [
          { id: "along", label: "Along my path", reveal: "You called it: the field points exactly along your path, all the way round." },
          { id: "against", label: "Against my path", reveal: "It's with you, not against you: the field turns counter-clockwise, the same way you walk." },
          { id: "across", label: "Across my path", reveal: "Not across: on the circle the field points exactly along your path." },
          { id: "mixed", label: "Sometimes along, sometimes against", reveal: "It's along your path the whole way round, never against it." },
        ],
      },
      intro: "Walk it and see.",
      prompt:
        "Add up $\\mathbf F \\cdot d\\mathbf r$ directly: at each small step, the push along your path times the distance moved. Press Walk round C and watch the running total.",
      goal: "See the line integral computed directly agrees with the volume: on the unit circle F is tangent with length 1, so the total is the circumference, 2π.",
      hints: ["Press Walk round C under the scene and let the walker get all the way round."],
      insight:
        "The walk gives $6.283 = 2\\pi$ too. On the unit circle the field points along your path with strength 1, so each step adds its own length: the total is the circumference, $2\\pi$.",
      say: "Same number.",
      result: "Walking round $C$ gives $\\oint_C \\mathbf F \\cdot d\\mathbf r = 2\\pi$ too.",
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
        prompt: "If the radius of $C$ doubles, how many times bigger does the circulation get?",
        say: "Predict first.",
        options: [
          { id: "x2", label: "2 times", reveal: "More than twice: the radius doubles, but the area inside it grows four times." },
          { id: "x4", label: "4 times", reveal: "You called it: four times, because the area grows four times and the curl stays 2." },
          { id: "x8", label: "8 times", reveal: "Not eight: the curl doesn't grow here, only the area, which grows four times." },
          { id: "x16", label: "16 times", reveal: "That was the cubic swirl, whose curl grew outward. Here the curl stays 2, so it's four times." },
        ],
      },
      intro: "Work it out, then check.",
      prompt: "What is the circulation round a circle of radius 2? Work it out, then drag the radius to check.",
      goal: "Reason that with constant curl the circulation is 2 × area = 2πR², so at R = 2 it is 8π (4 times as much).",
      hints: [
        "The curl is still 2 everywhere. What's the area of a disk of radius 2?",
        "Area $= \\pi \\cdot 2^2 = 4\\pi$. Multiply by the curl.",
      ],
      insight:
        "Circulation $= 2 \\times \\pi R^2 = 2\\pi R^2$, so at $R = 2$ it's $8\\pi \\approx 25.13$. Whatever the radius, the circulation is twice the area inside.",
      say: "Eight pi. Watch it grow.",
      result: "Circulation $= 2\\pi R^2$, twice the area inside $C$.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$", solid: "$z = 2$" },
      answer: {
        kind: "number",
        target: 8 * Math.PI,
        tolerance: 0.005,
        misconceptions: [
          { value: 4 * Math.PI, feedback: "That's the area of the new disk. Remember the curl is 2.", mistake: "Gives the area, forgets to multiply by the curl", say: "That's just the floor." },
          { value: 32 * Math.PI, feedback: "That scales by 16, as the cubic swirl did. Here only the area grows, not the curl.", mistake: "Scales by $R^4$ as if the curl grew with $r^2$", say: "Too big. Only the floor grows." },
          { value: 16 * Math.PI, feedback: "That's 8 times the old $2\\pi$. The curl stays 2 here; only the area grows.", mistake: "Scales by 8, as if the curl doubled along with the radius", say: "Only the floor grows." },
        ],
      },
      onSolved: [
        { type: "setRadius", value: 2 },
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "region" },
      ],
    },
    {
      id: "survey",
      title: "A field that measures area",
      intro: "Last one: be the surveyor.",
      prompt:
        "A surveyor can't fly over a field, but she can walk round its fence. Which field would make the walk give the area inside $C$ exactly, not twice it?",
      goal: "Transfer: circulation = curl × area, so a field with curl 1, such as (−y/2, x/2), makes the walk measure area.",
      hints: [
        "The circulation is curl times area. What curl would make it equal the area?",
        "Work out the curl of each option and look for 1.",
      ],
      insight:
        "$(-\\tfrac{y}{2},\\ \\tfrac{x}{2})$ has curl $\\tfrac12 + \\tfrac12 = 1$, so its circulation is the area. Any field with curl 1 works, even $(0,\\ x)$: the area inside any loop is $\\oint x\\,dy$. That's how a planimeter measures the area of a map.",
      say: "That's the surveyor's trick.",
      result: "A field with curl 1, like $(-\\tfrac{y}{2},\\ \\tfrac{x}{2})$, makes the walk measure area.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "choice",
        correct: "half",
        options: [
          { id: "half", label: "(−y/2, x/2)" },
          {
            id: "double",
            label: "(−2y, 2x)",
            feedback: "That field has curl 4, so its walk gives four times the area. You want a smaller curl, not a bigger one.",
            mistake: "Doubles the field instead of halving it",
            say: "Other way: smaller.",
          },
          {
            id: "swap",
            label: "(y, x)",
            feedback: "Its curl is $1 - 1 = 0$, so a walk round any circle gives 0.",
            mistake: "Doesn't check the curl of the new field",
            say: "Work out its curl.",
          },
          {
            id: "out",
            label: "(x, y)",
            feedback: "That field points straight outward, across your path, so the walk gives 0. Its curl is 0.",
            mistake: "Confuses an outward field with a turning one",
            say: "That one never pushes you along.",
          },
        ],
      },
    },
  ],
};

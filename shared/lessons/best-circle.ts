import type { LessonOfKind } from "../lesson.ts";

/** How strongly the field turns at distance r from the centre: counter-clockwise inside r = √2, clockwise outside. */
const turn = (x: number, y: number) => 2 - x * x - y * y;

export const bestCircle: LessonOfKind<"field"> = {
  id: "best-circle",
  title: "The circle with the most circulation",
  topic: "Green's theorem",
  section: "16.4",
  hook: "A swirl that turns back far out: which loop catches the most of it?",
  audience:
    "a talented high-school student: confident with single-variable calculus (including finding a maximum), but partial derivatives, vector fields and double integrals are probably new",
  intro: "This swirl slows down and turns back further out. Which circle catches the most of it?",
  reflect: {
    prompt: "Before you go: in your own words, why is the circulation biggest exactly where the curl is zero?",
    say: "One last thing, in your own words.",
  },
  outro:
    "That's the whole problem: the circulation round a circle of radius $R$ is $2\\pi R^2(2 - R^2)$, largest at $R = 1$, where it's $2\\pi$, and back to zero at $R = \\sqrt2$.",
  recap: [
    "Tell the way a flow goes round from the way it twists: a wheel can turn against the flow carrying it.",
    "Compute a curl that changes sign, and read it from a surface that dips below the floor.",
    "Find the best region by asking what growing it adds at the rim.",
    "Add up a round region in rings, with area $2\\pi r\\,dr$ each.",
  ],
  problem:
    "Near the centre, $\\mathbf F = \\left(-y(2 - x^2 - y^2),\\ x(2 - x^2 - y^2)\\right)$ swirls counter-clockwise; far out it turns back. Of all circles $C$ centred at the origin, which has the largest circulation $\\oint_C \\mathbf F \\cdot d\\mathbf r$, and how big is it?",
  scene: {
    kind: "field",
    field: {
      P: (x, y) => -y * turn(x, y),
      Q: (x, y) => x * turn(x, y),
      tex: "\\left(-y(2 - x^2 - y^2),\\ x(2 - x^2 - y^2)\\right)",
    },
    surface: "the dome",
    region: { radius: 1, radiusRange: [0.4, 1.6] },
    heightScale: 0.25,
    extent: 2,
  },
  steps: [
    {
      id: "spin",
      title: "Which way do the wheels turn?",
      predict: {
        prompt:
          "At radius 1.2, just outside the circle, the water still goes round counter-clockwise, but slower than further in. Drop a paddle wheel there. Which way will it turn?",
        say: "Quick guess first.",
        options: [
          { id: "ccw", label: "Counter-clockwise, with the water", reveal: "You guessed with the water, but it turns clockwise, against the way the water carries it." },
          { id: "cw", label: "Clockwise", reveal: "You called it: clockwise, against the way the water carries it." },
          { id: "still", label: "It won't turn", reveal: "It does turn, and clockwise, against the water." },
        ],
      },
      intro: "Let's test it.",
      prompt:
        "Now test your guess. Drop one wheel near the centre and one at about radius 1.2, just outside the circle, and compare which way they turn.",
      goal: "See that the centre wheel turns counter-clockwise but a wheel at radius 1.2 turns clockwise, even though the water there still flows counter-clockwise: the curl changes sign.",
      hints: [
        "One wheel close to the middle, one a little outside the circle.",
        "A wheel turns when the water on one side moves faster than on the other. Out at 1.2, is the water faster on the wheel's inner side or its outer side?",
      ],
      insight:
        "The centre wheel turns counter-clockwise, but the one at 1.2 turns clockwise. Out there the water slows down so quickly as you go outward that its inner side is dragged forward harder than its outer side, which turns it backwards. The twist, the curl, changes sign.",
      say: "Against the flow!",
      result: "Wheels turn counter-clockwise near the centre and clockwise further out: the curl changes sign.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F$" },
      onEnter: [{ type: "camera", view: "top" }],
      answer: {
        kind: "scene",
        check: (s) =>
          s.probes.some((p) => Math.hypot(p.x, p.y) < 0.4) && s.probes.some((p) => Math.hypot(p.x, p.y) > 1.05 && Math.hypot(p.x, p.y) < 1.35)
            ? { ok: true }
            : { ok: false },
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Now find where it changes sign.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $\\mathbf F = (P, Q)$. Multiplied out, $P = -2y + x^2y + y^3$ and $Q = 2x - x^3 - xy^2$. ($\\partial Q/\\partial x$ means: differentiate $Q$ in $x$, holding $y$ fixed.) Type the curl as a formula in $x$ and $y$.",
      goal: "Compute curl = (2 − 3x² − y²) − (−2 + x² + 3y²) = 4 − 4x² − 4y² = 4 − 4r²: positive inside r = 1, zero on it, negative outside.",
      hints: [
        "$\\partial Q/\\partial x = 2 - 3x^2 - y^2$. Now find $\\partial P/\\partial y$ the same way.",
        "$\\partial P/\\partial y = -2 + x^2 + 3y^2$. Subtract it from $\\partial Q/\\partial x$.",
      ],
      insight:
        "The curl is $4 - 4x^2 - 4y^2 = 4 - 4r^2$, where $r$ is the distance from the centre. It's positive inside $r = 1$, zero on the unit circle and negative outside. Drawn as height, it's a dome that dips below the floor past the unit circle.",
      say: "A dome, dipping below the floor.",
      result: "The curl is $4 - 4r^2$: positive inside $r = 1$, negative outside.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$" },
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "4 - 4x^2 - 4y^2",
        misconceptions: [
          { expr: "2y^2 - 2x^2", feedback: "Check the sign: the curl subtracts $\\partial P/\\partial y$.", mistake: "Adds $\\partial P/\\partial y$ instead of subtracting it", say: "So close. Watch the sign." },
          { expr: "4x^2 + 4y^2 - 4", feedback: "Right size, wrong sign. The centre wheel turns counter-clockwise, so the curl there should be positive.", mistake: "Subtracts in the wrong order: $\\partial P/\\partial y - \\partial Q/\\partial x$", say: "Flip it." },
          { expr: "2 - 3x^2 - y^2", feedback: "That's $\\partial Q/\\partial x$. Now subtract $\\partial P/\\partial y$.", mistake: "Stops at $\\partial Q/\\partial x$, leaves out $\\partial P/\\partial y$", say: "That's half of it." },
        ],
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "label", on: "solid", text: "$z = \\operatorname{curl} \\mathbf F = 4 - 4r^2$" },
      ],
    },
    {
      id: "grow",
      title: "Find the best circle",
      predict: {
        prompt: "Start with a small circle and let it grow. By Green's theorem, its circulation is the volume under the dome inside it, counting below the floor as negative. What does the circulation do as $C$ grows?",
        say: "Picture it growing.",
        options: [
          { id: "up", label: "Keeps growing", reveal: "It grows at first, but once the rim reaches the part of the dome below the floor, it shrinks." },
          { id: "updown", label: "Grows, then shrinks", reveal: "You called it: it grows, then shrinks." },
          { id: "down", label: "Keeps shrinking", reveal: "It grows at first: near the centre the dome is above the floor." },
          { id: "same", label: "Stays the same", reveal: "It changes: it grows, then shrinks." },
        ],
      },
      intro: "Drag it and watch the volume.",
      prompt: "Drag the radius and watch the volume under the dome. At what radius is the circulation largest?",
      goal: "Find that the circulation is largest at R = 1, where the curl at the rim is zero: growing C adds a thin ring at the rim, which adds while the rim's curl is positive and subtracts once it's negative.",
      hints: [
        "Growing $C$ a little adds a thin ring at its edge. When does that ring add to the total, and when does it take away?",
        "The ring adds while the curl at the rim is positive. Where does $4 - 4r^2$ become zero?",
      ],
      insight:
        "Largest at $R = 1$, exactly where the curl is zero. Growing the circle adds a thin ring at the rim: while the rim's curl is positive that ring adds, once it's negative the ring subtracts. Not where the water is fastest (that's $r \\approx 0.82$): where the twist runs out.",
      say: "Right where the twist runs out.",
      result: "The circulation is largest at $R = 1$, where the curl at the rim is zero.",
      layers: ["arrows", "region", "boundary", "solid"],
      tools: ["radius"],
      labels: { boundary: "$C$", solid: "$z = 4 - 4r^2$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "volume", on: true },
      ],
      answer: {
        kind: "number",
        target: 1,
        tolerance: 0.02,
        misconceptions: [
          { value: Math.sqrt(2 / 3), feedback: "That's where the water moves fastest. Watch the volume instead: does it keep growing past there?", mistake: "Picks where the flow is fastest, not where the twist runs out", say: "Fastest water, not the most twist." },
          { value: Math.SQRT2, feedback: "By then the circulation has fallen back to zero. It peaks earlier.", mistake: "Picks where the circulation returns to zero", say: "Too far out." },
          { value: 1.6, feedback: "That's the biggest circle, but past $R = 1$ the rim adds negative twist.", mistake: "Assumes a bigger region always gives more", say: "Bigger isn't better here." },
        ],
      },
      onSolved: [{ type: "setRadius", value: 1 }],
    },
    {
      id: "max",
      title: "How big is it?",
      intro: "Now exactly.",
      prompt:
        "The largest circulation is the volume under the dome over the unit disk $D$, written $\\iint_D (4 - 4r^2)\\,dA$: add up height times area. Slice it into rings to see it, then work it out.",
      goal: "Evaluate ∫₀¹ (4 − 4r²)·2πr dr = 2π(2 − 1) = 2π.",
      hints: [
        "A ring at radius $r$ and width $dr$ has height $4 - 4r^2$ and length $2\\pi r$.",
        "So add up $(4 - 4r^2) \\cdot 2\\pi r\\,dr$ from $r = 0$ to $r = 1$.",
        "That is $2\\pi \\int_0^1 (4r - 4r^3)\\,dr$.",
      ],
      insight: "Volume $= \\int_0^1 (4 - 4r^2) \\cdot 2\\pi r\\,dr = 2\\pi(2 - 1) = 2\\pi \\approx 6.283$.",
      say: "Two pi: the most you can get.",
      result: "The largest circulation is $\\int_0^1 (4 - 4r^2)\\,2\\pi r\\,dr = 2\\pi$.",
      layers: ["arrows", "region", "boundary", "solid", "rings"],
      tools: ["rings"],
      labels: { region: "$D$", solid: "$z = 4 - 4r^2$" },
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "number",
        target: 2 * Math.PI,
        tolerance: 0.005,
        misconceptions: [
          { value: (16 * Math.PI) / 3, feedback: "Did the area element include the extra $r$? A ring at radius $r$ is $2\\pi r$ long.", mistake: "Leaves out the $r$ in $dA = r\\,dr\\,d\\theta$", say: "Check the ring's length." },
          { value: 4 * Math.PI, feedback: "That's the height at the centre times the area. The dome is lower everywhere else.", mistake: "Uses the peak height for the whole disk", say: "The dome isn't flat." },
          { value: (4 * Math.PI) / 3, feedback: "Check the powers: integrating $4r^3$ gives $r^4$.", mistake: "Power-rule slip integrating $r^3$", say: "Close. Check the power." },
        ],
      },
      onSolved: [{ type: "readout", name: "volume", on: true }],
    },
    {
      id: "zero",
      title: "Back to nothing",
      intro: "Last one: keep growing.",
      prompt:
        "On a circle of radius $R$ the field points along your path with strength $R(2 - R^2)$, so the circulation is that times the circumference: $2\\pi R^2(2 - R^2)$. At what radius does it fall back to zero? Work it out, then drag the radius and walk to check.",
      goal: "Solve 2πR²(2 − R²) = 0 for R > 0: R = √2, where the negative twist outside r = 1 cancels the positive twist inside, and where the field on C is zero.",
      hints: [
        "A product is zero when one of its factors is. $R$ isn't zero, so look at $2 - R^2$.",
        "$2 - R^2 = 0$ means $R^2 = 2$.",
      ],
      insight:
        "$R = \\sqrt2 \\approx 1.414$. The clockwise twist in the ring from 1 to $\\sqrt2$ exactly cancels the counter-clockwise twist inside. And look at the arrows: on that circle the water stands still, so of course a walk round it collects nothing.",
      say: "Root two, where the water stands still.",
      result: "The circulation is back to $0$ at $R = \\sqrt2$, where the water on $C$ stands still.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "number",
        target: Math.SQRT2,
        tolerance: 0.005,
        misconceptions: [
          { value: 2, feedback: "That's $R^2$, not $R$.", mistake: "Stops at $R^2 = 2$", say: "That's R squared." },
          { value: 1.4, feedback: "Close. Pin it down exactly: when is $2 - R^2 = 0$?", mistake: "Reads it off the slider instead of solving exactly", say: "Close. Exactly?" },
          { value: 1, feedback: "That's where the curl is zero and the circulation is largest. It takes a while longer to fall back to zero.", mistake: "Confuses where the curl is zero with where the circulation is zero", say: "That's the peak." },
        ],
      },
      onSolved: [{ type: "setRadius", value: Math.SQRT2 }, { type: "highlight", target: "boundary" }],
    },
  ],
};

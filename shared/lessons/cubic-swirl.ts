import type { LessonOfKind } from "../lesson.ts";
import { walkedOnce } from "../scenes/field.ts";

export const cubicSwirl: LessonOfKind<"field"> = {
  id: "cubic-swirl",
  title: "Circulation of a cubic swirl",
  topic: "Green's theorem",
  section: "16.4",
  hook: "How hard does a whirlpool push you as you swim once around it?",
  intro: "We're going to find how hard this swirling field pushes you around the unit circle.",
  outro: "That's the whole problem: $\\oint_C -y^3\\,dx + x^3\\,dy = \\tfrac{3\\pi}{2}$.",
  problem:
    "Find the circulation of $\\mathbf F = (-y^3,\\ x^3)$ counter-clockwise around the unit circle $C$: $\\oint_C -y^3\\,dx + x^3\\,dy$.",
  background:
    "A vector field $\\mathbf F = (P, Q)$ gives an arrow at every point: think of the velocity of water in a whirlpool.\n\n" +
    "The circulation of $\\mathbf F$ around a closed curve $C$ is the line integral $\\oint_C \\mathbf F \\cdot d\\mathbf r = \\oint_C P\\,dx + Q\\,dy$: walk once around $C$ and add up how much the flow pushes you along at each step. Pushes with you count positive, against you negative.\n\n" +
    "Computing it directly means parametrizing $C$. Green's theorem gives another way in, through the region inside.",
  scene: {
    kind: "field",
    field: {
      P: (_x, y) => -(y ** 3),
      Q: (x) => x ** 3,
      tex: "(-y^3,\\ x^3)",
    },
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.35,
    extent: 2.5,
  },
  steps: [
    {
      id: "spin",
      title: "Where does it spin?",
      intro: "Let's start with feel, not formulas: drop a few paddle wheels and watch how they turn.",
      prompt:
        "Click inside the circle to drop paddle wheels. Each spins at the rate the field twists right there. Try a few spots: where do they spin fastest?",
      goal: "See that the field twists more strongly away from the centre: the twist (curl) grows with distance.",
      hints: [
        "Drop one wheel near the middle and one near the edge, then compare them.",
        "Look at the arrows on either side of a wheel. The bigger the difference between them, the harder the wheel is pushed round.",
      ],
      insight: "The twist is zero at the centre and grows toward the edge. That twist has a name: the curl.",
      explain:
        "A paddle wheel turns when the flow pushes harder on one side of it than the other. If the flow along the top of the wheel is slower than along the bottom, the wheel turns.\n\n" +
        "So the spin depends on how the field changes from point to point, not on how fast it is. A fast but uniform current carries a wheel along without turning it.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "choice",
        correct: "edge",
        options: [
          { id: "centre", label: "Near the centre", feedback: "Drop a wheel right at the centre and watch it: it barely turns." },
          { id: "edge", label: "Near the edge" },
          { id: "same", label: "The same everywhere", feedback: "Compare a wheel near the middle with one near the edge." },
          { id: "none", label: "They don't spin", feedback: "Try a wheel close to the circle and watch it for a few seconds." },
        ],
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Now let's put a number on that twist.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $P = -y^3$ and $Q = x^3$. Type the curl as a formula in $x$ and $y$.",
      goal: "Compute the scalar curl ∂Q/∂x − ∂P/∂y = 3x² + 3y² and connect it to the spin rates seen in the wheels.",
      hints: [
        "Start with $\\partial Q/\\partial x$: differentiate $x^3$ with respect to $x$.",
        "$\\partial P/\\partial y$ is $-3y^2$. Subtracting a negative adds it.",
      ],
      insight:
        "The curl is $3x^2 + 3y^2 = 3r^2$. Drawn as height it makes a bowl: flat in the middle, steep at the rim, just like the wheels.",
      explain:
        "The scalar curl of $\\mathbf F = (P, Q)$ is $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$.\n\n" +
        "Why this combination: $\\partial Q/\\partial x$ asks whether the upward push gets stronger as you move right, which turns a wheel counter-clockwise. $\\partial P/\\partial y$ asks whether the rightward push gets stronger as you move up, which turns it clockwise. The curl is the difference: the net counter-clockwise spin, equal to twice the wheel's angular speed.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "3x^2 + 3y^2",
        misconceptions: [
          { expr: "3x^2 - 3y^2", feedback: "Check the sign: $\\partial P/\\partial y = -3y^2$, and you subtract it." },
          { expr: "3x^2", feedback: "That's $\\partial Q/\\partial x$. Now subtract $\\partial P/\\partial y$." },
          { expr: "-3x^2 - 3y^2", feedback: "Right size, wrong sign. The wheels spin counter-clockwise, so the curl should be positive." },
          { expr: "x^3 + y^3", feedback: "Those are the components, not their derivatives yet." },
        ],
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "annotate", at: [1, 0, 3 * 0.35], text: "height = curl = 3r²" },
      ],
    },
    {
      id: "volume",
      title: "Turn it into a volume",
      intro: "Here's the trick of Green's theorem: the circulation is a volume.",
      prompt:
        "Green's theorem says the circulation around $C$ equals the volume under this bowl, over the disk: $\\iint_D 3r^2\\,dA$. Slice the solid into rings to see it, then work out the volume.",
      goal: "Set up the double integral in polar form, ∫₀¹ 3r²·2πr dr, and evaluate it to 3π/2.",
      hints: [
        "One ring at radius $r$ and width $dr$ has height $3r^2$ and length $2\\pi r$.",
        "So one ring's volume is $3r^2 \\cdot 2\\pi r\\,dr$. Add the rings from $r = 0$ to $r = 1$.",
        "That is $\\int_0^1 6\\pi r^3\\,dr$.",
      ],
      insight: "Volume $= \\int_0^1 3r^2 \\cdot 2\\pi r\\,dr = \\tfrac{3\\pi}{2} \\approx 4.712$.",
      explain:
        "Green's theorem: for a curve $C$ traversed counter-clockwise around a region $D$, $\\oint_C P\\,dx + Q\\,dy = \\iint_D \\left(\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}\\right) dA$.\n\n" +
        "Why it's true: cut $D$ into tiny squares. The circulation round each square is about its curl times its area. Add up all the squares: every inside edge is walked twice, once each way, so those pushes cancel. Only the outer edge, $C$, is left.\n\n" +
        "For a disk, polar coordinates are natural: $dA = r\\,dr\\,d\\theta$. A thin ring at radius $r$ has length $2\\pi r$, which is where the extra $r$ comes from.",
      layers: ["arrows", "region", "boundary", "solid", "rings"],
      tools: ["rings"],
      onEnter: [{ type: "camera", view: "default" }],
      answer: {
        kind: "number",
        target: (3 * Math.PI) / 2,
        tolerance: 0.005,
        misconceptions: [
          { value: 2 * Math.PI, feedback: "Did the area element include the extra $r$? A ring at radius $r$ is $2\\pi r$ long." },
          { value: Math.PI, feedback: "That's the area of the disk. The bowl's height isn't 1." },
          { value: 3 * Math.PI, feedback: "Close. Check the power: integrating $r^3$ gives $r^4/4$." },
        ],
      },
      onSolved: [{ type: "readout", name: "volume", on: true }],
    },
    {
      id: "walk",
      title: "Check it the long way",
      intro: "Let's check it the long way, by walking the circle.",
      prompt:
        "Now add up $\\mathbf F \\cdot d\\mathbf r$ directly by walking once around $C$. Press Walk and watch the running total.",
      goal: "See the line integral computed directly agrees with the volume: both are 3π/2.",
      hints: ["Press Walk under the scene and let the walker get all the way round."],
      insight: "The walk gives 4.712 too. Green's theorem turned a hard line integral into an easy volume.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["walk"],
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "boundary" },
      ],
      answer: { kind: "scene", check: walkedOnce },
    },
    {
      id: "double",
      title: "Double the circle",
      intro: "Last one: what happens if the circle gets bigger?",
      prompt:
        "If the radius of $C$ doubles, how many times larger does the circulation get? Predict first, then drag the radius to check.",
      goal: "Reason that circulation scales as R⁴ (area × R², rim height × R²), so doubling R multiplies it by 16.",
      hints: [
        "Two things grow when the circle grows: the area of the disk, and the height of the bowl at its rim.",
        "The area scales with $R^2$. The curl $3r^2$ at the rim scales with $R^2$ as well.",
      ],
      insight: "The circulation is $\\tfrac{3\\pi}{2}R^4$, so doubling $R$ multiplies it by $2^4 = 16$.",
      explain:
        "Scaling arguments are a quick check on any integral. If every length in a region grows by a factor $k$, areas grow by $k^2$. If the thing you integrate also depends on position, it changes too, and the two factors multiply.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      onEnter: [
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "number",
        target: 16,
        tolerance: 0.01,
        misconceptions: [
          { value: 4, feedback: "The area grows 4 times, but the bowl also gets taller at the rim." },
          { value: 2, feedback: "More than that: both the disk and the bowl grow." },
          { value: 8, feedback: "Area ×4 and rim height ×4. What do those multiply to?" },
        ],
      },
      onSolved: [{ type: "setRadius", value: 2 }, { type: "highlight", target: "solid" }],
    },
  ],
};

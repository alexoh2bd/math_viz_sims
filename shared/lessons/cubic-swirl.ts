import type { LessonOfKind } from "../lesson.ts";
import { sketchShape, walkedOnce } from "../scenes/field.ts";

export const cubicSwirl: LessonOfKind<"field"> = {
  id: "cubic-swirl",
  title: "Circulation of a cubic swirl",
  topic: "Green's theorem",
  section: "16.4",
  hook: "How hard does a whirlpool push you as you swim once around it?",
  audience:
    "a talented high-school student: confident with single-variable calculus, but partial derivatives, vector fields and double integrals are probably new",
  intro: "Here's a swirl. Let's see how hard it pushes you round.",
  reflect: {
    prompt: "Before you go: in your own words, why did the volume under the bowl give the same number as walking round the circle?",
    say: "One last thing, in your own words.",
  },
  outro: "That's the whole problem: $\\oint_C -y^3\\,dx + x^3\\,dy = \\tfrac{3\\pi}{2}$.",
  recap: [
    "Read how a field twists from paddle wheels, and compute it as the curl $\\partial Q/\\partial x - \\partial P/\\partial y$.",
    "Swap a circulation round a loop for a volume over the region inside, with Green's theorem.",
    "Add up a round region in rings: a ring at radius $r$ has area $2\\pi r\\,dr$.",
    "Predict how an answer scales before working it out.",
  ],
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
    surface: "the bowl",
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.35,
    extent: 2.5,
    world: {
      start: 1,
      words: { boundary: "the buoy rope", region: "the water inside", arrows: "the current", solid: "how hard the water twists" },
    },
  },
  steps: [
    {
      id: "spin",
      title: "Where does it spin?",
      predict: {
        prompt:
          "This field swirls around the centre: watch the dust it carries. Imagine dropping tiny paddle wheels into it: each one turns as hard as the field twists right there. Tap the plane where you think a wheel would spin fastest.",
        say: "Quick guess first.",
        scene: {
          tools: ["pin"],
          layers: ["pin"],
          how: "Tap the plane, or pick one",
          read: (s, c) => (c.kind === "pin" ? (Math.hypot(c.x, c.y) < 0.5 * s.radius ? "centre" : "edge") : null),
        },
        options: [
          { id: "centre", label: "Near the centre", reveal: "You guessed the centre, but it's the other way round: the middle barely turns." },
          { id: "edge", label: "Near the edge", reveal: "You called it: fastest out at the edge." },
          { id: "same", label: "The same everywhere", reveal: "Not the same everywhere: the outer wheel spins far faster than the inner one." },
          { id: "none", label: "They don't spin", reveal: "They do spin, and fastest near the edge." },
        ],
      },
      intro: "Let's test it.",
      prompt: "Now test your guess. Click inside the circle to drop a wheel near the centre and another near the edge, and compare them.",
      goal: "See that the field twists more strongly away from the centre: the twist (curl) grows with distance.",
      hints: [
        "One wheel close to the middle, one close to the circle.",
        "Look at the arrows on either side of a wheel. The bigger the difference between them, the harder the wheel is pushed round.",
      ],
      insight: "The twist is zero at the centre and grows toward the edge. That twist has a name: the curl.",
      say: "See the difference?",
      result: "Spin is zero at the centre and grows toward the edge: that twist is the curl.",
      explain:
        "A paddle wheel turns when the flow pushes harder on one side of it than the other. If the flow along the top of the wheel is slower than along the bottom, the wheel turns.\n\n" +
        "So the spin depends on how the field changes from point to point, not on how fast it is. A fast but uniform current carries a wheel along without turning it.",
      layers: ["arrows", "flow", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F = (-y^3,\\ x^3)$" },
      onEnter: [{ type: "camera", view: "default" }, { type: "world", value: 1 }],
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
      predict: {
        prompt:
          "The wheels spin faster further out. If we drew the twist as a height above each point of the disk, what shape would it make? Drag the three coral handles to sketch it: the height at the centre, halfway out, and at $C$.",
        say: "Sketch it before we compute it.",
        scene: {
          tools: ["sketch"],
          layers: ["sketch"],
          how: "Drag the handles to sketch it",
          // The twist at C is 3, so that is the scale a sketch is read against.
          read: (_s, c) => (c.kind === "sketch" ? sketchShape(c.heights, 3) : null),
        },
        options: [
          { id: "flat", label: "Flat", reveal: "Not flat: the twist grows outward, so the surface climbs. Compare your sketch with the real surface." },
          { id: "cone", label: "A cone", reveal: "Close: it climbs outward like a cone, but it curves, because the curl grows like $r^2$, not $r$." },
          { id: "bowl", label: "A bowl", reveal: "You called it: a bowl." },
          { id: "dome", label: "A dome", reveal: "Upside down: the twist is smallest in the middle, so it's a bowl, not a dome." },
        ],
      },
      intro: "Now let's get its exact shape.",
      prompt:
        "The twist at a point is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $P = -y^3$ and $Q = x^3$. ($\\partial/\\partial x$ means: differentiate in $x$, holding $y$ fixed.) Type the curl as a formula in $x$ and $y$.",
      goal: "Compute the scalar curl ∂Q/∂x − ∂P/∂y = 3x² + 3y² and connect it to the spin rates seen in the wheels.",
      hints: [
        "Start with $\\partial Q/\\partial x$: differentiate $Q = x^3$ with respect to $x$, as you always would.",
        "$\\partial P/\\partial y$ is $-3y^2$. Subtracting a negative adds it.",
      ],
      insight:
        "The curl is $3x^2 + 3y^2 = 3r^2$, where $r$ is the distance from the centre. Drawn as height it makes a bowl: flat in the middle, steep at the rim, just like the wheels.",
      say: "And there's the bowl.",
      result: "$\\operatorname{curl} \\mathbf F = 3x^2 + 3y^2 = 3r^2$: a bowl.",
      explain:
        "The scalar curl of $\\mathbf F = (P, Q)$ is $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$.\n\n" +
        "Why this combination: $\\partial Q/\\partial x$ asks whether the upward push gets stronger as you move right, which turns a wheel counter-clockwise. $\\partial P/\\partial y$ asks whether the rightward push gets stronger as you move up, which turns it clockwise. The curl is the difference: the net counter-clockwise spin, equal to twice the wheel's angular speed.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F$" },
      onEnter: [{ type: "world", value: 0.4 }],
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "3x^2 + 3y^2",
        misconceptions: [
          { expr: "3x^2 - 3y^2", feedback: "Check the sign: $\\partial P/\\partial y = -3y^2$, and you subtract it.", mistake: "Sign slip: subtracts $3y^2$ instead of adding it", say: "So close. Watch the sign." },
          { expr: "3x^2", feedback: "That's $\\partial Q/\\partial x$. Now subtract $\\partial P/\\partial y$.", mistake: "Stops at $\\partial Q/\\partial x$, leaves out $\\partial P/\\partial y$", say: "That's half of it." },
          { expr: "-3x^2 - 3y^2", feedback: "Right size, wrong sign. The wheels spin counter-clockwise, so the curl should be positive.", mistake: "Subtracts in the wrong order: $\\partial P/\\partial y - \\partial Q/\\partial x$", say: "Flip it." },
          { expr: "x^3 + y^3", feedback: "Those are the components, not their derivatives yet.", mistake: "Adds the components without differentiating", say: "One step short." },
        ],
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "label", on: "solid", text: "$z = \\operatorname{curl} \\mathbf F = 3r^2$" },
      ],
    },
    {
      id: "volume",
      title: "Turn it into a volume",
      predict: {
        prompt:
          "Here's the trick of Green's theorem: the circulation around $C$ equals the volume under this bowl. Before working it out, roughly how big is that volume? Drag the blue level to fill the can with about as much as the bowl holds.",
        say: "Ballpark it first.",
        scene: {
          tools: ["can"],
          layers: ["can"],
          hide: ["rings"],
          how: "Drag the water level",
          read: (_s, c) => (c.kind === "can" ? (c.volume < 2 ? "under2" : c.volume < 4 ? "2to4" : c.volume < 6 ? "4to6" : "over6") : null),
        },
        options: [
          { id: "under2", label: "Under 2", reveal: "Bigger than that: the bowl is 3 tall at the rim, and most of the disk lies out near the rim." },
          { id: "2to4", label: "2 to 4", reveal: "A little low: more of the disk lies near the tall rim than near the flat middle." },
          { id: "4to6", label: "4 to 6", reveal: "Good estimate. It's exactly half the cylinder of height 3 around it." },
          { id: "over6", label: "Over 6", reveal: "Too high: the whole cylinder around the bowl is only $3\\pi \\approx 9.4$, and the bowl fills half of it." },
        ],
      },
      intro: "Now exactly.",
      prompt:
        "The volume under the bowl over the disk $D$ is written $\\iint_D 3r^2\\,dA$: add up height times area over the disk. Slice the solid into rings to see it, then work out the volume.",
      goal: "Set up the double integral in polar form, ∫₀¹ 3r²·2πr dr, and evaluate it to 3π/2.",
      hints: [
        "One ring at radius $r$ and width $dr$ has height $3r^2$ and length $2\\pi r$.",
        "So one ring's volume is $3r^2 \\cdot 2\\pi r\\,dr$. Add the rings from $r = 0$ to $r = 1$.",
        "That is $\\int_0^1 6\\pi r^3\\,dr$.",
      ],
      insight: "Volume $= \\int_0^1 3r^2 \\cdot 2\\pi r\\,dr = \\tfrac{3\\pi}{2} \\approx 4.712$. Poured into the can, it stands at $1.5$: exactly half the bowl's height at the rim.",
      say: "That's the circulation.",
      result: "Volume under the bowl $= \\tfrac{3\\pi}{2} \\approx 4.712$.",
      explain:
        "Green's theorem: for a curve $C$ traversed counter-clockwise around a region $D$, $\\oint_C P\\,dx + Q\\,dy = \\iint_D \\left(\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}\\right) dA$.\n\n" +
        "Why it's true: cut $D$ into tiny squares. The circulation round each square is about its curl times its area. Add up all the squares: every inside edge is walked twice, once each way, so those pushes cancel. Only the outer edge, $C$, is left.\n\n" +
        "For a disk, polar coordinates are natural: $dA = r\\,dr\\,d\\theta$. A thin ring at radius $r$ has length $2\\pi r$, which is where the extra $r$ comes from.",
      layers: ["arrows", "region", "boundary", "solid", "rings"],
      tools: ["rings"],
      labels: { region: "$D$", solid: "$z = 3r^2$" },
      onEnter: [{ type: "camera", view: "default" }, { type: "world", value: 0 }],
      answer: {
        kind: "number",
        target: (3 * Math.PI) / 2,
        tolerance: 0.005,
        misconceptions: [
          { value: 2 * Math.PI, feedback: "Did the area element include the extra $r$? A ring at radius $r$ is $2\\pi r$ long.", mistake: "Leaves out the $r$ in $dA = r\\,dr\\,d\\theta$", say: "Check the ring's length." },
          { value: Math.PI, feedback: "That's the area of the disk. The bowl's height isn't 1.", mistake: "Finds the area of the disk, not the volume under the bowl", say: "That's just the floor." },
          { value: 3 * Math.PI, feedback: "Close. Check the power: integrating $r^3$ gives $r^4/4$.", mistake: "Power-rule slip integrating $r^3$", say: "Close. Check the power." },
        ],
      },
      onSolved: [{ type: "readout", name: "volume", on: true }, { type: "pour" }],
    },
    {
      id: "walk",
      title: "Check it the long way",
      intro: "Let's check it the long way.",
      prompt:
        "Now add up $\\mathbf F \\cdot d\\mathbf r$ directly by walking once around $C$. Press Walk and watch the running total.",
      goal: "See the line integral computed directly agrees with the volume: both are 3π/2.",
      hints: ["Press Walk under the scene and let the walker get all the way round."],
      insight: "The walk gives 4.712 too. Green's theorem turned a hard line integral into an easy volume.",
      say: "Same number.",
      result: "Walking round $C$ gives $\\oint_C \\mathbf F \\cdot d\\mathbf r = \\tfrac{3\\pi}{2}$ too.",
      layers: ["arrows", "flow", "region", "boundary", "solid", "walker"],
      tools: ["walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "boundary" },
        { type: "world", value: 1 },
      ],
      answer: { kind: "scene", check: walkedOnce },
    },
    {
      id: "double",
      title: "Double the circle",
      intro: "Last one. Predict first.",
      prompt:
        "If the radius of $C$ doubles, how many times larger does the circulation get? Predict first, then drag the radius to check.",
      goal: "Reason that circulation scales as R⁴ (area × R², rim height × R²), so doubling R multiplies it by 16.",
      hints: [
        "Two things grow when the circle grows: the area of the disk, and the height of the bowl at its rim.",
        "The area scales with $R^2$. The curl $3r^2$ at the rim scales with $R^2$ as well.",
      ],
      insight: "The circulation is $\\tfrac{3\\pi}{2}R^4$, so doubling $R$ multiplies it by $2^4 = 16$.",
      say: "Sixteen times. Watch it grow.",
      result: "Circulation $= \\tfrac{3\\pi}{2}R^4$: doubling $R$ multiplies it by 16.",
      explain:
        "Scaling arguments are a quick check on any integral. If every length in a region grows by a factor $k$, areas grow by $k^2$. If the thing you integrate also depends on position, it changes too, and the two factors multiply.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$", solid: "$z = 3r^2$" },
      onEnter: [
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
        { type: "world", value: 0.4 },
      ],
      answer: {
        kind: "number",
        target: 16,
        tolerance: 0.01,
        misconceptions: [
          { value: 4, feedback: "The area grows 4 times, but the bowl also gets taller at the rim.", mistake: "Scales the area only ($\\times 4$), not the curl", say: "That's only the floor." },
          { value: 2, feedback: "More than that: both the disk and the bowl grow.", mistake: "Thinks it scales with $R$ ($\\times 2$)", say: "Bigger than that." },
          { value: 8, feedback: "Area ×4 and rim height ×4. What do those multiply to?", mistake: "Adds the two $\\times 4$ factors instead of multiplying", say: "Nearly. Multiply, don't add." },
        ],
      },
      onSolved: [{ type: "setRadius", value: 2 }, { type: "highlight", target: "solid" }],
    },
  ],
};

import type { LessonOfKind } from "../lesson.ts";
import { angleBetween, gradient, gradientHeading, headingNear, slopeAt, type SurfaceScene } from "../scenes/surface.ts";

const island: SurfaceScene = {
  kind: "surface",
  f: (x, y) => 4 - (x * x) / 2 - y * y,
  tex: "4 - \\tfrac{x^2}{2} - y^2",
  domain: { x: [-3.2, 3.2], y: [-2.6, 2.6] },
  start: { x: 1, y: -1, heading: 0 },
  world: { start: 1 },
  sea: true,
  contours: [0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  units: "hundreds of metres",
};

const UP = gradientHeading(island, 1, -1); // ≈ 116.6°
const SUMMIT = 135; // the heading from (1, −1) straight to the summit

export const islandHike: LessonOfKind<"surface"> = {
  id: "island-hike",
  title: "The steepest way up",
  topic: "Partial derivatives and the gradient",
  section: "14.6",
  hook: "You're hiking on an island. Which way climbs fastest, and where does the rain run?",
  audience:
    "a first-year university student: comfortable with single-variable derivatives and the dot product, but functions of two variables, partial derivatives and gradients are probably new",
  intro: "You're hiking on an island. Let's work out which way is the steepest climb from where you stand.",
  reflect: {
    prompt: "Before you go: in your own words, why does the gradient point the steepest way up, and why does the rain cross the contours at right angles?",
    say: "One last thing, in your own words.",
  },
  problem:
    "The height of an island above the sea is $f(x, y) = 4 - \\tfrac{x^2}{2} - y^2$, in hundreds of metres, with $x$ pointing east and $y$ north. " +
    "You're standing at $(1, -1)$. Which way is the steepest climb, how steep is it, and which way will the rain run?",
  outro:
    "At $(1, -1)$: $f_x = -1$ and $f_y = 2$, so $\\nabla f = (-1, 2)$. The steepest climb is along $\\nabla f$, with slope $|\\nabla f| = \\sqrt 5 \\approx 2.24$, and the rain runs along $-\\nabla f$, crossing every contour at right angles.",
  recap: [
    "Read steepness from a contour map: lines closer together mean steeper ground.",
    "Compute a partial derivative such as $f_x = -x$ by holding the other variable fixed.",
    "Find the steepest climb: along the gradient $\\nabla f$, with slope $|\\nabla f|$.",
    "Explain why rain runs along $-\\nabla f$, crossing the contours at right angles.",
  ],
  background:
    "A function of two variables $z = f(x, y)$ is a surface: above each point $(x, y)$ of the map, the ground is at height $f(x, y)$.\n\n" +
    "A level curve, or contour, is where $f(x, y) = k$ for one height $k$: a path along which you neither climb nor descend. Hiking maps draw these.\n\n" +
    "The slope of a path is rise over run: how much height you gain per unit of horizontal distance. Negative means downhill.",
  scene: island,
  steps: [
    {
      id: "map",
      title: "Read the map",
      intro: "First, the map. From above, the contour lines tell you how steep the ground is.",
      prompt:
        "Each contour line joins points at one height, every 50 m. Tap the island to draw straight walks from the summit down to the sea: each white dot is a contour crossed. Heading down from the summit, which walk is steeper: due east or due north?",
      goal: "Read steepness from contour spacing: lines closer together mean a steeper slope. North is steeper because the lines are closer together in the y direction.",
      hints: [
        "Both walks drop the same 400 m from the summit to the sea. Which one does it over a shorter distance?",
        "Count how far apart the contour lines are along the x axis, then along the y axis.",
      ],
      insight: "North is steeper: the contours are packed closer together that way, so the same drop happens over less distance.",
      say: "Closer lines, steeper ground.",
      result: "Due north is steeper: the contours are closer together that way.",
      explain:
        "A contour line is a level curve $f(x, y) = k$. If contours are drawn at equal steps in height, then wherever they bunch up, the height changes by the same amount over a shorter distance. That is steeper ground.\n\n" +
        "Where they spread out, the ground is gentle. A summit or a pit shows as small closed loops; flat ground has no lines at all.",
      layers: ["terrain", "contours", "sea", "hiker", "route"],
      tools: ["route"],
      // A walk drawn due east or west answers "east", due north or south "north"; the learner locks in the one they mean.
      pick: {
        how: "Tap the island to draw walks",
        lockIn: true,
        read: (_s, c) => {
          if (c.kind !== "route") return null;
          const near = (a: number) => angleBetween(c.degrees, a) <= 35;
          return near(90) || near(270) ? "north" : near(0) || near(180) ? "east" : null;
        },
      },
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "elevation", on: true }, { type: "world", value: 0.5 }],
      answer: {
        kind: "choice",
        correct: "north",
        options: [
          {
            id: "east",
            label: "Due east",
            feedback: "Look at the spacing of the contour lines along each axis. Where are they closest?",
            mistake: "Reads widely spaced contours as steep ground",
            say: "Look at the spacing.",
          },
          { id: "north", label: "Due north" },
          {
            id: "same",
            label: "Both the same",
            feedback: "The island isn't round: it's longer east to west than north to south. Does that change the steepness?",
            mistake: "Assumes the slope is the same in every direction, ignoring the contour spacing",
            say: "The island isn't round.",
          },
        ],
      },
      onSolved: [{ type: "camera", view: "default" }],
    },
    {
      id: "east",
      title: "Walk east",
      intro: "Now let's put a number on the slope. Start by walking due east.",
      prompt:
        "Stand at $(1, -1)$ and walk due east: $x$ changes while $y$ stays at $-1$. The slope of that walk is the partial derivative $\\dfrac{\\partial f}{\\partial x}$. Type $\\dfrac{\\partial f}{\\partial x}$ as a formula in $x$ and $y$.",
      goal: "Compute f_x = −x by treating y as a constant, and see it as the slope of the slice of the surface along y = 1.",
      hints: [
        "Walking east, $y$ is fixed, so $y^2$ is just a constant. What is its derivative with respect to $x$?",
        "Differentiate $4 - \\tfrac{x^2}{2}$ with respect to $x$.",
      ],
      insight: "$\\dfrac{\\partial f}{\\partial x} = -x$. At $(1, -1)$ that's $-1$: walking east you drop 1 m for every metre you go.",
      say: "Downhill, going east.",
      result: "$f_x = -x$, which is $-1$ at $(1, -1)$: walking east goes downhill.",
      explain:
        "The partial derivative of $f$ with respect to $x$ at $(a, b)$ is $f_x(a, b) = \\lim_{h \\to 0} \\dfrac{f(a + h, b) - f(a, b)}{h}$.\n\n" +
        "Geometrically: slice the surface with the vertical plane $y = b$. The slice is a curve, $z = f(x, b)$, and $f_x(a, b)$ is the slope of its tangent line at $x = a$.\n\n" +
        "To compute it, treat every variable except $x$ as a constant and differentiate as usual.",
      layers: ["terrain", "contours", "sea", "hiker", "east"],
      tools: [],
      onEnter: [{ type: "setPoint", x: 1, y: -1 }, { type: "camera", view: "side" }, { type: "highlight", target: "east" }, { type: "world", value: 0.3 }],
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "-x",
        misconceptions: [
          { expr: "x", feedback: "Check the sign. Walking east from $(1, -1)$, are you going up or down?", mistake: "Sign slip: drops the minus in front of $\\tfrac{x^2}{2}$", say: "Check the sign." },
          { expr: "-x - 2y", feedback: "Walking east, $y$ doesn't change, so treat it as a constant: its derivative is $0$.", mistake: "Differentiates $y^2$ too, instead of holding $y$ constant", say: "What stays fixed?" },
          { expr: "-2y", feedback: "That's the slope walking north. Walking east, which variable changes?", mistake: "Differentiates with respect to $y$ instead of $x$", say: "Wrong direction." },
          { expr: "4 - x^2/2 - 1", feedback: "That's the height along the path: the slice itself. Now find its slope.", mistake: "Gives the height along the slice, not its slope", say: "That's the height, not the slope." },
          { expr: "-x/2", feedback: "Close. What is the derivative of $\\tfrac{x^2}{2}$?", mistake: "Derivative slip: differentiates $\\tfrac{x^2}{2}$ to $\\tfrac{x}{2}$", say: "Close. Check the derivative." },
        ],
      },
      onSolved: [{ type: "readout", name: "east", on: true }],
    },
    {
      id: "north",
      title: "Walk north",
      intro: "Now turn and walk due north.",
      prompt:
        "From $(1, -1)$, walk due north instead: now $y$ changes and $x$ stays at $1$. What is the slope $\\dfrac{\\partial f}{\\partial y}$ at $(1, -1)$? Type the number.",
      goal: "Compute f_y = −2y, so f_y(1, −1) = 2: uphill, and twice as steep as east, matching the map.",
      hints: [
        "Now $x$ is the constant. Differentiate $-y^2$ with respect to $y$.",
        "$\\dfrac{\\partial f}{\\partial y} = -2y$. Put in $y = -1$.",
      ],
      insight: "$\\dfrac{\\partial f}{\\partial y} = -2y$, which is $2$ at $(1, -1)$: uphill, towards the middle of the island, and twice as steep as walking east, just as the map said.",
      say: "Uphill, and twice as steep.",
      result: "$f_y = -2y$, which is $2$ at $(1, -1)$: uphill, twice as steep as walking east.",
      layers: ["terrain", "contours", "sea", "hiker", "east", "north"],
      tools: [],
      onEnter: [{ type: "setPoint", x: 1, y: -1 }, { type: "readout", name: "east", on: true }, { type: "highlight", target: "north" }, { type: "world", value: 0.3 }],
      answer: {
        kind: "number",
        target: 2,
        tolerance: 0.01,
        misconceptions: [
          { value: -2, feedback: "Check the sign. Walking north from $(1, -1)$ takes you towards the middle of the island: up or down?", mistake: "Sign slip putting $y = -1$ into $-2y$", say: "Check the sign." },
          { value: -1, feedback: "That's the slope east. Walking north, $y$ changes: differentiate with respect to $y$.", mistake: "Gives the slope east, $f_x$, instead of $f_y$", say: "That's the other way." },
          { value: 1, feedback: "What is the derivative of $y^2$? Then put in $y = -1$.", mistake: "Derivative slip: differentiates $y^2$ to $y$", say: "Check the derivative." },
        ],
      },
      onSolved: [{ type: "readout", name: "north", on: true }],
    },
    {
      id: "steepest",
      title: "Find the steepest way up",
      intro: "Due east and due north aren't the only ways to walk. Which way climbs fastest?",
      prompt:
        "Turn the hiker: drag the tip of its arrow, or use the heading slider. The ring round the hiker paints the slope ahead in every direction you turn through, coral uphill and teal downhill. The slope ahead is the directional derivative $D_{\\mathbf u} f = f_x\\cos\\theta + f_y\\sin\\theta$, for the direction $\\mathbf u = (\\cos\\theta, \\sin\\theta)$. Find the heading that climbs most steeply.",
      goal: "Discover by turning that the steepest climb is at θ ≈ 117°, the direction of ∇f = (−1, 2), and that it does not point at the summit (135°).",
      hints: [
        "Watch the slope-ahead readout as you turn. Where does it peak?",
        "East is downhill and north is uphill, so the steepest climb points somewhere between north and west: θ between 90° and 180°.",
        "Try the direction of the vector $(f_x, f_y) = (-1, 2)$.",
      ],
      insight: `The steepest climb is at $\\theta \\approx ${UP.toFixed(0)}°$: the direction of $\\nabla f = (f_x, f_y) = (-1, 2)$, the gradient. It doesn't point at the summit, which is at ${SUMMIT}°.`,
      say: "There it is. Not quite the summit.",
      result: `The steepest climb is along $\\nabla f = (-1, 2)$, at $\\theta \\approx ${UP.toFixed(0)}°$, not towards the summit.`,
      explain:
        "The directional derivative $D_{\\mathbf u} f(a, b)$ is the slope you walk at when you head in the direction of the unit vector $\\mathbf u = (u_1, u_2)$: the rate of change of $f$ along the line through $(a, b)$ in that direction.\n\n" +
        "For a differentiable $f$ it is built from the two partial derivatives: $D_{\\mathbf u} f = f_x\\,u_1 + f_y\\,u_2$. Collect the partials into one vector, the gradient $\\nabla f = (f_x, f_y)$, and this is a dot product: $D_{\\mathbf u} f = \\nabla f \\cdot \\mathbf u$.",
      layers: ["terrain", "contours", "sea", "hiker", "heading"],
      tools: ["heading"],
      onEnter: [{ type: "setPoint", x: 1, y: -1 }, { type: "camera", view: "default" }, { type: "readout", name: "heading", on: true }, { type: "world", value: 0.7 }],
      answer: { kind: "scene", check: (s) => ({ ok: Math.hypot(s.x - 1, s.y + 1) < 0.05 && headingNear(s, UP, 6) }) },
      onSolved: [
        { type: "setHeading", degrees: UP },
        { type: "showLayer", layer: "gradient", on: true },
        { type: "readout", name: "gradient", on: true },
      ],
    },
    {
      id: "how-steep",
      title: "How steep is steepest?",
      intro: "So the gradient points the steepest way up. How steep is that climb?",
      prompt: "What is the slope of the steepest climb from $(1, -1)$? Type the number, exactly or as a decimal.",
      goal: "The maximum of D_u f is |∇f| = √5 ≈ 2.236, because ∇f · u = |∇f| cos α is largest when α = 0.",
      hints: [
        "$D_{\\mathbf u} f = \\nabla f \\cdot \\mathbf u = |\\nabla f|\\,|\\mathbf u|\\cos\\alpha$, where $\\alpha$ is the angle between them. What is $|\\mathbf u|$, and when is $\\cos\\alpha$ largest?",
        "It's the length of $\\nabla f = (-1, 2)$.",
      ],
      insight: "The steepest slope is $|\\nabla f| = \\sqrt{1 + 4} = \\sqrt 5 \\approx 2.24$: steeper than walking east or north.",
      say: "Steeper than either way alone.",
      result: "The steepest slope is $|\\nabla f| = \\sqrt 5 \\approx 2.24$.",
      explain:
        "The dot product of two vectors is $\\mathbf a \\cdot \\mathbf b = |\\mathbf a|\\,|\\mathbf b|\\cos\\alpha$, where $\\alpha$ is the angle between them.\n\n" +
        "In $D_{\\mathbf u} f = \\nabla f \\cdot \\mathbf u$, only the direction of $\\mathbf u$ is yours to choose; its length is always 1.",
      layers: ["terrain", "contours", "sea", "hiker", "heading", "gradient"],
      tools: ["heading"],
      onEnter: [{ type: "readout", name: "east", on: true }, { type: "readout", name: "north", on: true }, { type: "world", value: 0.3 }],
      answer: {
        kind: "number",
        target: Math.sqrt(5),
        tolerance: 0.002,
        misconceptions: [
          {
            value: 3,
            feedback: "Adding the sizes of the slopes east and north doesn't give the slope in between. How long is the vector $(-1, 2)$?",
            mistake: "Adds the sizes of $f_x$ and $f_y$ instead of finding the length of $\\nabla f$",
            say: "Not added. Think length.",
          },
          {
            value: 1,
            feedback: "Adding the slopes east and north doesn't give the slope in between. How long is the vector $(-1, 2)$?",
            mistake: "Adds $f_x$ and $f_y$ instead of finding the length of $\\nabla f$",
            say: "Not added. Think length.",
          },
          { value: 5, feedback: "That's the length squared.", mistake: "Forgets the square root: gives $|\\nabla f|^2$", say: "Nearly. One more step." },
          { value: 2, feedback: "That's the slope north. The steepest way is steeper still.", mistake: "Takes the steeper of $f_x$ and $f_y$ as the steepest slope", say: "Steeper still." },
          { value: -Math.sqrt(5), feedback: "Right size, but climbing is uphill: the slope is positive.", mistake: "Gives the steepest descent instead of the steepest climb", say: "Uphill is positive." },
        ],
      },
      onSolved: [{ type: "readout", name: "heading", on: true }],
    },
    {
      id: "rain",
      title: "Where does the rain go?",
      intro: "Last one: it starts to rain.",
      prompt:
        "Rain runs the steepest way down, along $-\\nabla f$: watch it stream off the island, and tap to drop more. Now turn the hiker to walk along the contour line through your spot, neither climbing nor dropping. How does that direction sit against the rain?",
      goal: "Find the level direction (slope ahead 0) and see that it is perpendicular to ∇f, so the rain, running along −∇f, crosses every contour at right angles.",
      hints: [
        "Turn until the slope-ahead readout is $0$: on the ring, that's where coral turns to teal.",
        "Along a contour line the height doesn't change, so the slope in that direction is $0$. What does $\\nabla f \\cdot \\mathbf u = 0$ say about the angle between them?",
      ],
      insight:
        "Level ground is at right angles to the rain. Along a contour $f$ stays the same, so $\\nabla f \\cdot \\mathbf u = 0$: the gradient is perpendicular to the level curve through every point. The rain runs along $-\\nabla f$, so it always crosses the contours straight on.",
      say: "Straight across, every time.",
      result: "Rain runs along $-\\nabla f$, crossing every contour at right angles.",
      explain:
        "Rain is pulled straight down, and the ground pushes back; what's left over moves the water along the ground, the steepest way down. That is the direction where $D_{\\mathbf u} f$ is most negative: $\\mathbf u$ pointing along $-\\nabla f$.\n\n" +
        "The same idea runs through physics: heat flows along minus the gradient of temperature, and a ball rolls along minus the gradient of height.",
      layers: ["terrain", "contours", "sea", "hiker", "gradient", "rain", "streams", "heading"],
      tools: ["heading", "rain"],
      onEnter: [{ type: "setPoint", x: 1, y: -1 }, { type: "camera", view: "top" }, { type: "readout", name: "heading", on: true }, { type: "rain", x: 1, y: -1 }, { type: "world", value: 1 }],
      answer: {
        kind: "scene",
        check: (s) => {
          const [fx, fy] = gradient(island, s.x, s.y);
          return { ok: Math.hypot(s.x - 1, s.y + 1) < 0.05 && Math.abs(slopeAt(island, s.x, s.y, s.heading)) < 0.06 * Math.hypot(fx, fy) };
        },
      },
    },
  ],
};

import type { LessonOfKind } from "../lesson.ts";
import type { SolidScene } from "../scenes/solid.ts";

const TAU = 2 * Math.PI;

const bowl: SolidScene = {
  kind: "solid",
  coords: "cyl",
  order: [
    { v: "theta", lo: () => 0, hi: () => TAU, loTex: "0", hiTex: "2\\pi" },
    { v: "r", lo: () => 0, hi: (_, h) => Math.sqrt(h), loTex: "0", hiTex: "\\sqrt h" },
    {
      v: "z",
      lo: ({ r = 0 }) => r * r,
      hi: (_, h) => h,
      loTex: "r^2",
      hiTex: "h",
      loName: "the bowl",
      hiName: "the water's surface",
    },
  ],
  param: { name: "the water level h", tex: "h", value: 4, range: [0.5, 4.5] },
  ranges: { theta: [0, TAU], r: [0, 2.6], z: [-0.4, 5.6] },
  skewer: { theta: 0.5, r: 1.2 },
  palette: { enter: 0xa8cbe6, exit: 0x8fbade, side: 0xa8cbe6, cut: 0xcfe2f1 },
  props: [
    {
      // The bowl itself, z = x² + y², up to its rim at height 5.
      at: (a, b) => {
        const r = a * Math.sqrt(5), t = TAU * b;
        return [r * Math.cos(t), r * Math.sin(t), r * r];
      },
      color: 0xd8d2c8,
      opacity: 0.25,
    },
  ],
  extent: 3,
};

export const waterBowl: LessonOfKind<"solid"> = {
  id: "water-bowl",
  title: "How much water is in the bowl?",
  topic: "Triple integrals in cylindrical coordinates",
  section: "15.7",
  hook: "A bowl shaped like a paraboloid, filled with water. How much water is in it?",
  audience:
    "a university student partway through multivariable calculus: happy with double integrals in polar coordinates, but triple integrals and cylindrical coordinates are probably new",
  intro: "Here's a bowl of water. We're going to find out exactly how much water it holds.",
  reflect: {
    prompt: "Before you go: in your own words, how did pushing straws through the water give the bounds of the integral, and where did the extra $r$ come from?",
    say: "One last thing, in your own words.",
  },
  problem:
    "A bowl has the shape of the paraboloid $z = x^2 + y^2$, and it's filled with water up to height $z = 4$. Find the volume of the water.",
  outro:
    "The water's volume is $\\int_0^{2\\pi}\\int_0^2\\int_{r^2}^4 r\\,dz\\,dr\\,d\\theta = 8\\pi \\approx 25.1$. In general, at depth $h$ it's $\\tfrac{\\pi h^2}{2}$.",
  recap: [
    "Find the inner bounds of a triple integral by pushing a line through the solid: here $r^2 \\le z \\le 4$.",
    "Find the solid's shadow by setting its top and bottom surfaces equal: here the disk $r \\le 2$.",
    "Explain the extra $r$ in $dV = r\\,dz\\,dr\\,d\\theta$: an arc at radius $r$ is $r\\,d\\theta$ long.",
    "Predict how a volume scales: half the depth leaves a quarter of the water.",
  ],
  background:
    "A triple integral $\\iiint_E f\\,dV$ adds up $f$ over a solid region $E$; with $f = 1$ it gives the volume of $E$.\n\n" +
    "To compute one, you describe $E$ with bounds: the innermost variable runs between two surfaces, the next between two curves, the outermost between two numbers. Finding those bounds is usually the hard part, and it's a matter of seeing the solid.\n\n" +
    "Cylindrical coordinates $(r, \\theta, z)$ use polar coordinates in the $xy$-plane and keep $z$: $x = r\\cos\\theta$, $y = r\\sin\\theta$, $z = z$. They suit anything round about the $z$-axis.",
  scene: bowl,
  steps: [
    {
      id: "straw",
      title: "Push a straw in",
      intro: "Start with a single straw pushed straight down into the water.",
      prompt:
        "The skewer is a straw pushed straight down into the water, at distance $r$ from the middle. It enters at the water's surface, $z = 4$, and stops when it hits the bowl. Move it with the sliders. At what height does it hit the bowl? Type it in terms of $r$.",
      goal: "Find the inner bounds r² ≤ z ≤ 4 from where a vertical line enters and leaves the solid, and write the bowl as z = r².",
      hints: [
        "Try a few values of $r$ and watch where the straw stops. At $r = 1$? At $r = 2$?",
        "The bowl is $z = x^2 + y^2$. In cylindrical coordinates, what is $x^2 + y^2$?",
      ],
      insight: "The straw runs from the bowl, $z = r^2$, up to the surface, $z = 4$. Those are the bounds on $z$: $r^2 \\le z \\le 4$.",
      say: "Bowl at the bottom, surface on top.",
      result: "Each straw runs from the bowl, $z = r^2$, up to the surface: $r^2 \\le z \\le 4$.",
      explain:
        "For the innermost integral, imagine a line through the solid in the direction of that variable, here a vertical line. It enters the solid through one surface and leaves through another. Those two surfaces, written as functions of the outer variables, are the bounds.\n\n" +
        "In cylindrical coordinates, $x^2 + y^2 = r^2\\cos^2\\theta + r^2\\sin^2\\theta = r^2$.",
      layers: ["solid", "props", "skewer"],
      tools: ["skewer"],
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "skewer", on: true }],
      answer: {
        kind: "expression",
        vars: ["r"],
        target: "r^2",
        misconceptions: [
          { expr: "sqrt(r)", feedback: "Check with the slider: at $r = 2$, how high does the straw stop?", mistake: "Inverts the bowl: writes $z = \\sqrt r$ instead of $z = r^2$", say: "Try the slider." },
          { expr: "4 - r^2", feedback: "That's how deep the water is above the bowl there. The question is the height where the straw stops.", mistake: "Gives the water's depth above the bowl, not the height where the straw stops", say: "That's the depth, not the height." },
          { expr: "r", feedback: "Check with the slider: at $r = 2$, the straw stops at height 4, not 2.", mistake: "Takes the bowl as a cone, $z = r$, instead of $z = r^2$", say: "Check it with the slider." },
        ],
      },
      onSolved: [{ type: "highlight", target: "enter" }],
    },
    {
      id: "edge",
      title: "How wide is the water?",
      intro: "Now slide the straw outward.",
      prompt:
        "Slide the straw outward. Past some distance it misses the water entirely. What's the largest $r$ where the straw still gets wet?",
      goal: "The water's shadow on the xy-plane is the disk r ≤ 2, where the bowl reaches the surface: r² = 4.",
      hints: [
        "The straw is in water as long as the bowl is below the surface: $r^2 \\le 4$.",
        "The water's edge is where the bowl meets the surface.",
      ],
      insight: "The water reaches out to $r = 2$, where the bowl meets the surface: $r^2 = 4$. Seen from above, it's the disk $0 \\le r \\le 2$, $0 \\le \\theta \\le 2\\pi$.",
      say: "Out to where the bowl meets the surface.",
      result: "The water reaches $r = 2$: from above it's the disk $0 \\le r \\le 2$.",
      explain:
        "After the inner bounds, the remaining bounds describe the solid's shadow: its projection onto the $xy$-plane. Every straw that gets wet passes through the shadow, and every point of the shadow has a straw.\n\n" +
        "The shadow's edge is where the top and bottom surfaces meet, so set them equal.",
      layers: ["solid", "props", "skewer", "shadow"],
      tools: ["skewer"],
      onEnter: [{ type: "readout", name: "skewer", on: true }, { type: "highlight", target: "shadow" }],
      answer: {
        kind: "number",
        target: 2,
        tolerance: 0.01,
        misconceptions: [
          { value: 4, feedback: "That's the height of the surface. How far out is the bowl at height 4?", mistake: "Mixes up the water's height, $z = 4$, with its radius", say: "That's a height, not a distance." },
          { value: Math.sqrt(5), feedback: "That's the rim of the bowl, but the water stops lower.", mistake: "Uses the bowl's rim, $r = \\sqrt 5$, instead of the water's edge", say: "The water stops lower." },
          { value: 16, feedback: "If $r^2 = 4$, what is $r$?", mistake: "Squares instead of taking the square root in $r^2 = 4$", say: "Square root, not square." },
        ],
      },
    },
    {
      id: "box",
      title: "Why the extra r?",
      intro: "Now the little box that the integral adds up.",
      prompt:
        "The integral adds up small boxes $dV$, each between $r$ and $r + dr$, $\\theta$ and $\\theta + d\\theta$, $z$ and $z + dz$. Move the straw out and back and watch the box. How long are its three edges?",
      goal: "See that the box's arc edge has length r dθ, so dV = r dz dr dθ: boxes far from the axis are bigger, like the outside of a merry-go-round.",
      hints: [
        "Watch the curved edge as you move the straw outward. Does it stay the same length?",
        "On a merry-go-round, a horse on the outside travels further each turn than one near the middle. An arc of angle $d\\theta$ at radius $r$ is how long?",
      ],
      insight: "The arc at radius $r$ is $r\\,d\\theta$ long, so $dV = dr \\cdot r\\,d\\theta \\cdot dz = r\\,dz\\,dr\\,d\\theta$. That $r$ is the extra $r$ in cylindrical coordinates.",
      say: "Further out, bigger boxes.",
      result: "$dV = r\\,dz\\,dr\\,d\\theta$: the box's arc edge is $r\\,d\\theta$ long.",
      explain:
        "Arc length on a circle of radius $r$ is $s = r\\theta$, with $\\theta$ in radians. So a change $d\\theta$ in angle moves you $r\\,d\\theta$ along the circle.\n\n" +
        "That's why the same $d\\theta$ sweeps out more space far from the axis than near it.",
      layers: ["solid", "props", "skewer", "element"],
      tools: ["skewer"],
      onEnter: [{ type: "readout", name: "element", on: true }, { type: "highlight", target: "element" }],
      answer: {
        kind: "choice",
        correct: "rdtheta",
        options: [
          {
            id: "plain",
            label: "$dr$, $d\\theta$, $dz$",
            feedback: "Move the straw out: does the curved edge stay the same length?",
            mistake: "Leaves out the $r$ in $dV$: treats the angle $d\\theta$ as a length",
            say: "Watch the curved edge.",
          },
          { id: "rdtheta", label: "$dr$, $r\\,d\\theta$, $dz$" },
          {
            id: "rdr",
            label: "$r\\,dr$, $r\\,d\\theta$, $dz$",
            feedback: "Moving the straw out, watch the edge that points outward. Does it grow?",
            mistake: "Puts an extra $r$ on the radial edge: writes $r\\,dr$ for $dr$",
            say: "Watch the outward edge.",
          },
        ],
      },
    },
    {
      id: "volume",
      title: "Add it all up",
      intro: "Now put the pieces together.",
      prompt:
        "So the water's volume is $V = \\int_0^{2\\pi}\\int_0^2\\int_{r^2}^4 r\\,dz\\,dr\\,d\\theta$. Sweep $\\theta$ round to watch the slices fill the bowl, then evaluate the integral.",
      goal: "Evaluate the iterated integral: ∫ r(4 − r²) dr from 0 to 2 is 4, times 2π gives 8π.",
      hints: [
        "Inside first: $\\int_{r^2}^4 r\\,dz = r(4 - r^2)$.",
        "Then $\\int_0^2 (4r - r^3)\\,dr = 8 - 4$.",
        "Finally the $\\theta$ integral multiplies by $2\\pi$.",
      ],
      insight: "$\\int_0^2 r(4 - r^2)\\,dr = 4$, and $\\theta$ goes once round, so $V = 2\\pi \\cdot 4 = 8\\pi \\approx 25.1$.",
      say: "That's all the water.",
      result: "The water's volume is $V = 8\\pi \\approx 25.1$.",
      explain:
        "An iterated integral is worked from the inside out: integrate with respect to the innermost variable, treating the others as constants, then put in its bounds; repeat.\n\n" +
        "When nothing depends on $\\theta$, the $\\theta$ integral just multiplies by the angle swept: $2\\pi$ for a full turn.",
      layers: ["solid", "props", "sheet"],
      tools: ["sweep"],
      onEnter: [{ type: "setSweep", value: 0.25 }],
      answer: {
        kind: "number",
        target: 8 * Math.PI,
        tolerance: 0.002,
        misconceptions: [
          { value: (32 * Math.PI) / 3, feedback: "Did you include the $r$ from $dV$? The integrand is $r$, not $1$.", mistake: "Leaves out the $r$ in $dV = r\\,dz\\,dr\\,d\\theta$", say: "Don't forget the extra factor." },
          { value: 16 * Math.PI, feedback: "That's a whole cylinder of radius 2 and height 4. The water's bottom is the bowl, $z = r^2$, not $z = 0$.", mistake: "Integrates $z$ from $0$ instead of from the bowl, $z = r^2$", say: "That's the whole cylinder." },
          { value: 4, feedback: "That's the $r$ integral. Now the $\\theta$ integral.", mistake: "Stops after the $r$ integral, leaving out the factor $2\\pi$", say: "One more integral to go." },
        ],
      },
      onSolved: [{ type: "setSweep", value: 1 }, { type: "readout", name: "volume", on: true }],
    },
    {
      id: "half",
      title: "Half as deep",
      intro: "Last one. Predict first, then check.",
      prompt:
        "If you pour water out until it's half as deep, $h = 2$ instead of $4$, what fraction of the water is left? Predict first, then drag the water level to check.",
      goal: "V(h) = πh²/2, so halving the depth leaves a quarter of the water: the surface shrinks as well as the depth.",
      hints: [
        "Two things shrink when the water drops: its depth, and how wide its surface is.",
        "Redo the integral with $h$ in place of $4$: $r$ goes to $\\sqrt h$.",
      ],
      insight: "$V(h) = \\int_0^{2\\pi}\\int_0^{\\sqrt h} r(h - r^2)\\,dr\\,d\\theta = \\tfrac{\\pi h^2}{2}$, so half the depth leaves a quarter of the water. A bowl half full by depth is only a quarter full.",
      say: "Only a quarter. Watch it drain.",
      result: "$V(h) = \\tfrac{\\pi h^2}{2}$: half the depth leaves a quarter of the water.",
      layers: ["solid", "props"],
      tools: ["param"],
      onEnter: [{ type: "readout", name: "volume", on: true }, { type: "readout", name: "param", on: true }],
      answer: {
        kind: "number",
        target: 0.25,
        tolerance: 0.01,
        misconceptions: [
          { value: 0.5, feedback: "Half the depth, but is the water's surface the same size as before?", mistake: "Takes the volume as proportional to the depth, forgetting the surface shrinks too", say: "The surface shrinks too." },
          { value: 0.125, feedback: "Close in spirit, but check with the slider. Does the volume go as $h^3$?", mistake: "Scales the volume as $h^3$ instead of $h^2$", say: "Check with the slider." },
          { value: 2 * Math.PI, feedback: "That's the volume left. What fraction of $8\\pi$ is it?", mistake: "Gives the volume left, $2\\pi$, not the fraction of $8\\pi$", say: "As a fraction, please." },
        ],
      },
      onSolved: [{ type: "setParam", value: 2 }],
    },
  ],
};

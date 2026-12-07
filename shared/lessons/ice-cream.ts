import type { LessonOfKind } from "../lesson.ts";
import type { SolidScene } from "../scenes/solid.ts";

const TAU = 2 * Math.PI;

const cone: SolidScene = {
  kind: "solid",
  coords: "sph",
  order: [
    { v: "theta", lo: () => 0, hi: () => TAU, loTex: "0", hiTex: "2\\pi" },
    { v: "phi", lo: () => 0, hi: (_, a) => a, loTex: "0", hiTex: "\\alpha", hiName: "the waffle cone" },
    { v: "rho", lo: () => 0, hi: () => 2, loTex: "0", hiTex: "2", loName: "the tip", hiName: "the top of the scoop" },
  ],
  param: { name: "the cone's half-angle α", tex: "\\alpha", value: Math.PI / 4, range: [0.2, Math.PI / 2], angle: true },
  ranges: { theta: [0, TAU], phi: [0, Math.PI / 2], rho: [0, 2.8] },
  skewer: { theta: 0.5, phi: 0.45 },
  palette: { enter: 0xf0bcc6, exit: 0xf0bcc6, side: 0xdcb688, cut: 0xf7d7dd },
  extent: 2.5,
};

export const iceCream: LessonOfKind<"solid"> = {
  id: "ice-cream",
  title: "How much ice cream?",
  topic: "Triple integrals in spherical coordinates",
  section: "15.8",
  hook: "A waffle cone with a round scoop on top. How much ice cream is there?",
  audience:
    "a talented high-school student: confident with single-variable calculus, but multiple integrals and spherical coordinates are probably new",
  intro: "Here's an ice cream cone. Let's find out how much ice cream it holds.",
  reflect: {
    prompt: "Before you go: in your own words, why did spherical coordinates make this solid so easy to describe, and where does the $\\sin\\phi$ in $dV$ come from?",
    say: "One last thing, in your own words.",
  },
  problem:
    "An ice cream cone is the solid inside the cone $z = \\sqrt{x^2 + y^2}$ and inside the sphere $x^2 + y^2 + z^2 = 4$, with its tip at the origin. Find its volume.",
  outro:
    "The volume is $\\int_0^{2\\pi}\\int_0^{\\pi/4}\\int_0^2 \\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta = \\tfrac{16\\pi}{3}\\left(1 - \\tfrac{\\sqrt 2}{2}\\right) \\approx 4.91$.",
  recap: [
    "Describe a solid between a cone and a sphere about the origin in spherical coordinates: here $0 \\le \\rho \\le 2$, $0 \\le \\phi \\le \\tfrac{\\pi}{4}$.",
    "Turn a cone such as $z = \\sqrt{x^2 + y^2}$ into a single angle, $\\phi = \\tfrac{\\pi}{4}$.",
    "Explain why the small box is $dV = \\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta$.",
    "Check an integral against a volume you already know, like a hemisphere's.",
  ],
  background:
    "Spherical coordinates $(\\rho, \\theta, \\phi)$ locate a point by its distance $\\rho$ from the origin and two angles: $\\theta$, the same angle round the $z$-axis as in cylindrical coordinates, and $\\phi$, the tilt down from the positive $z$-axis, from $0$ (straight up) to $\\pi$ (straight down).\n\n" +
    "$x = \\rho\\sin\\phi\\cos\\theta$, $y = \\rho\\sin\\phi\\sin\\theta$, $z = \\rho\\cos\\phi$, and $x^2 + y^2 + z^2 = \\rho^2$.\n\n" +
    "They suit solids built from spheres and cones centred at the origin: a sphere is $\\rho = $ constant, and a cone about the $z$-axis is $\\phi = $ constant.",
  scene: cone,
  steps: [
    {
      id: "ray",
      title: "Shoot a ray from the tip",
      intro: "In spherical coordinates, the skewer is a ray shot out from the tip.",
      prompt:
        "Every bit of the ice cream lies on a ray from the tip. The skewer is one such ray: aim it with $\\phi$, the tilt from straight up, and $\\theta$. Between which distances $\\rho$ from the tip is it inside the ice cream?",
      goal: "The inner bounds in spherical coordinates come from a ray from the origin: here 0 ≤ ρ ≤ 2, whatever the angles.",
      hints: [
        "Where does the ray start? Where does it come out of the ice cream?",
        "The top of the scoop is the sphere $x^2 + y^2 + z^2 = 4$. What is that in $\\rho$?",
      ],
      insight: "Every ray that hits the ice cream runs from the tip, $\\rho = 0$, to the top of the scoop, $\\rho = 2$: so $0 \\le \\rho \\le 2$.",
      say: "Right, all the way to the scoop.",
      result: "Every ray runs from the tip to the top of the scoop: $0 \\le \\rho \\le 2$.",
      explain:
        "In spherical coordinates the innermost variable is usually $\\rho$, so the skewer is a ray from the origin. It leaves the origin and passes out through some surface; write that surface as $\\rho = $ (something in $\\phi$ and $\\theta$).\n\n" +
        "Since $x^2 + y^2 + z^2 = \\rho^2$, a sphere about the origin is just $\\rho = $ its radius.",
      layers: ["solid", "skewer"],
      tools: ["skewer"],
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "skewer", on: true }],
      answer: {
        kind: "choice",
        correct: "zero-two",
        options: [
          { id: "zero-two", label: "From $0$ to $2$" },
          { id: "cos", label: "From $2\\cos\\phi$ to $2$", feedback: "Where does the ray start? Watch the readout as you aim it.", mistake: "Starts the ray at $\\rho = 2\\cos\\phi$ instead of at the tip, $\\rho = 0$", say: "Where does it start?" },
          { id: "root2", label: "From $0$ to $\\sqrt 2$", feedback: "The scoop is the sphere $\\rho^2 = 4$. How far is its surface from the tip?", mistake: "Takes the sphere's radius as $\\sqrt 2$ instead of $2$", say: "Check the radius." },
        ],
      },
    },
    {
      id: "tilt",
      title: "How far can you tilt?",
      intro: "Now tilt the ray away from straight up.",
      prompt:
        "Tilt the ray further and further from straight up by increasing $\\phi$. At some angle it skims the waffle cone, and past that it misses the ice cream. What is that largest $\\phi$? Answer in radians.",
      goal: "The cone z = √(x² + y²) is φ = π/4 in spherical coordinates, so 0 ≤ φ ≤ π/4.",
      hints: [
        "On the cone, $z = \\sqrt{x^2 + y^2}$. What is each side in spherical coordinates?",
        "$z = \\rho\\cos\\phi$ and $\\sqrt{x^2 + y^2} = \\rho\\sin\\phi$. When are they equal?",
      ],
      insight: "On the cone, $\\rho\\cos\\phi = \\rho\\sin\\phi$, so $\\tan\\phi = 1$ and $\\phi = \\tfrac{\\pi}{4}$. The ice cream is $0 \\le \\phi \\le \\tfrac{\\pi}{4}$.",
      say: "That's the edge of the cone.",
      result: "The cone $z = \\sqrt{x^2 + y^2}$ is $\\phi = \\tfrac{\\pi}{4}$, so $0 \\le \\phi \\le \\tfrac{\\pi}{4}$.",
      explain:
        "A cone with its tip at the origin, around the $z$-axis, is made of rays that all make the same angle with the $z$-axis. So in spherical coordinates it is simply $\\phi = $ constant.\n\n" +
        "To find the constant, rewrite the cone's equation using $z = \\rho\\cos\\phi$ and $\\sqrt{x^2 + y^2} = \\rho\\sin\\phi$.",
      layers: ["solid", "skewer"],
      tools: ["skewer"],
      onEnter: [{ type: "readout", name: "skewer", on: true }, { type: "camera", view: "side" }],
      answer: {
        kind: "number",
        target: Math.PI / 4,
        tolerance: 0.005,
        misconceptions: [
          { value: 45, feedback: "That's in degrees. What is it in radians?", mistake: "Gives the angle in degrees, not radians", say: "Right angle, wrong units." },
          { value: Math.PI / 2, feedback: "At $\\phi = \\tfrac{\\pi}{2}$ the ray lies flat. The cone is narrower than that.", mistake: "Takes the flat plane $\\phi = \\tfrac{\\pi}{2}$ as the edge of the cone", say: "The cone is narrower." },
          { value: Math.PI / 3, feedback: "Check with the cone's equation: on it, $z = \\sqrt{x^2 + y^2}$.", mistake: "Gets the cone's angle wrong: misses that $\\rho\\cos\\phi = \\rho\\sin\\phi$ gives $\\tan\\phi = 1$", say: "Check the cone's equation." },
        ],
      },
      onSolved: [{ type: "highlight", target: "side" }],
    },
    {
      id: "box",
      title: "The box near the pole",
      intro: "Now the small box that the integral adds up, in spherical coordinates.",
      prompt:
        "The small box $dV$ has edges $d\\rho$ along the ray and $\\rho\\,d\\phi$ as the ray tilts. Its third edge goes round the $z$-axis as $\\theta$ changes. Tilt the ray towards straight up and watch that edge. How long is it?",
      goal: "The θ edge is an arc of a circle of radius ρ sin φ around the z-axis, so it is ρ sin φ dθ and dV = ρ² sin φ dρ dφ dθ.",
      hints: [
        "On a globe, the circles of latitude shrink towards the North Pole. A degree of longitude near the pole is a short walk.",
        "The edge is an arc of a circle around the $z$-axis. How far is the point from the $z$-axis?",
      ],
      insight:
        "The point is $\\rho\\sin\\phi$ from the $z$-axis, so the edge is $\\rho\\sin\\phi\\,d\\theta$. Then $dV = d\\rho \\cdot \\rho\\,d\\phi \\cdot \\rho\\sin\\phi\\,d\\theta = \\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta$.",
      say: "See it shrink towards the pole?",
      result: "The $\\theta$ edge is $\\rho\\sin\\phi\\,d\\theta$, so $dV = \\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta$.",
      explain:
        "Each edge of the box is how far you move when one coordinate changes a little. Changing $\\rho$ moves you $d\\rho$ along the ray. Changing $\\phi$ swings you along a circle of radius $\\rho$, a distance $\\rho\\,d\\phi$.\n\n" +
        "Changing $\\theta$ swings you round the $z$-axis, along a circle whose radius is your distance from that axis.",
      layers: ["solid", "skewer", "element"],
      tools: ["skewer"],
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "element", on: true }, { type: "highlight", target: "element" }],
      answer: {
        kind: "choice",
        correct: "sin",
        options: [
          { id: "plain", label: "$\\rho\\,d\\theta$", feedback: "Then it would be the same length at every tilt. Tilt the ray up and watch it.", mistake: "Uses $\\rho$ as the radius of the $\\theta$ circle, not the distance $\\rho\\sin\\phi$ from the $z$-axis", say: "Watch it as you tilt." },
          { id: "sin", label: "$\\rho\\sin\\phi\\,d\\theta$" },
          { id: "cos", label: "$\\rho\\cos\\phi\\,d\\theta$", feedback: "Straight up, at $\\phi = 0$, does the edge get longest, or vanish?", mistake: "Mixes up $\\sin\\phi$ and $\\cos\\phi$ for the distance from the $z$-axis", say: "Try it straight up." },
        ],
      },
    },
    {
      id: "volume",
      title: "Add it all up",
      intro: "Now set it up and add it all up.",
      prompt:
        "So $V = \\int_0^{2\\pi}\\int_0^{\\pi/4}\\int_0^2 \\rho^2\\sin\\phi\\,d\\rho\\,d\\phi\\,d\\theta$. Sweep $\\theta$ round to watch the slices build the cone, then evaluate it.",
      goal: "The integral separates: (2π)(1 − cos π/4)(8/3) = (16π/3)(1 − √2/2) ≈ 4.91.",
      hints: [
        "Nothing depends on the other variables, so it's a product of three integrals: $\\int_0^{2\\pi} d\\theta \\cdot \\int_0^{\\pi/4}\\sin\\phi\\,d\\phi \\cdot \\int_0^2 \\rho^2\\,d\\rho$.",
        "$\\int_0^{\\pi/4}\\sin\\phi\\,d\\phi = \\left[-\\cos\\phi\\right]_0^{\\pi/4} = 1 - \\tfrac{\\sqrt 2}{2}$.",
      ],
      insight: "$V = 2\\pi \\cdot \\left(1 - \\tfrac{\\sqrt 2}{2}\\right) \\cdot \\tfrac{8}{3} = \\tfrac{16\\pi}{3}\\left(1 - \\tfrac{\\sqrt 2}{2}\\right) \\approx 4.91$.",
      say: "That's how much ice cream.",
      result: "The ice cream's volume is $V = \\tfrac{16\\pi}{3}\\left(1 - \\tfrac{\\sqrt 2}{2}\\right) \\approx 4.91$.",
      explain:
        "When the bounds are all constants and the integrand is a product of one function of each variable, an iterated integral splits into a product of three single integrals.",
      layers: ["solid", "sheet"],
      tools: ["sweep"],
      onEnter: [{ type: "setSweep", value: 0.25 }],
      answer: {
        kind: "number",
        target: ((16 * Math.PI) / 3) * (1 - Math.SQRT2 / 2),
        tolerance: 0.002,
        misconceptions: [
          { value: (4 * Math.PI ** 2) / 3, feedback: "Did you include the $\\sin\\phi$ from $dV$?", mistake: "Leaves out the $\\sin\\phi$ in $dV$", say: "Check the little box." },
          { value: 2 * Math.PI * (1 - Math.SQRT2 / 2) * 2, feedback: "Did you include the $\\rho^2$ from $dV$?", mistake: "Leaves out the $\\rho^2$ in $dV$", say: "Something's missing from the box." },
          { value: ((16 * Math.PI) / 3) * (Math.SQRT2 / 2), feedback: "Check the $\\phi$ integral: $\\int \\sin\\phi\\,d\\phi = -\\cos\\phi$, and $\\cos 0 = 1$.", mistake: "Gets $\\tfrac{\\sqrt 2}{2}$ for the $\\phi$ integral instead of $1 - \\tfrac{\\sqrt 2}{2}$", say: "Check the limits." },
        ],
      },
      onSolved: [{ type: "setSweep", value: 1 }, { type: "readout", name: "volume", on: true }],
    },
    {
      id: "flat",
      title: "Open the cone",
      intro: "Last one: predict, then check.",
      prompt:
        "Imagine the waffle cone opening wider and wider until it's flat, $\\alpha = \\tfrac{\\pi}{2}$. What would the volume be then? Predict first, then drag $\\alpha$ to check.",
      goal: "With α = π/2 the solid is a hemisphere of radius 2: (16π/3)(1 − 0) = 16π/3, matching ½ · (4/3)π · 2³.",
      hints: [
        "Redo the last integral with $\\tfrac{\\pi}{2}$ as the upper bound on $\\phi$.",
        "What shape is the ice cream when the cone is flat? You may know its volume already.",
      ],
      insight: "$V = \\tfrac{16\\pi}{3}(1 - \\cos\\tfrac{\\pi}{2}) = \\tfrac{16\\pi}{3}$: half of a ball of radius 2, $\\tfrac12 \\cdot \\tfrac43\\pi \\cdot 2^3$. The integral agrees with the formula you already know.",
      say: "Half a ball, just as it should be.",
      result: "With the cone flat, $V = \\tfrac{16\\pi}{3}$: half a ball of radius 2.",
      layers: ["solid"],
      tools: ["param"],
      onEnter: [{ type: "readout", name: "volume", on: true }, { type: "readout", name: "param", on: true }],
      answer: {
        kind: "number",
        target: (16 * Math.PI) / 3,
        tolerance: 0.002,
        misconceptions: [
          { value: (32 * Math.PI) / 3, feedback: "That's a whole ball of radius 2. With the cone flat, is the ice cream a whole ball?", mistake: "Takes the whole ball of radius 2, not the half above the flat cone", say: "Is it a whole ball?" },
          { value: (8 * Math.PI) / 3, feedback: "Check $\\int_0^2 \\rho^2\\,d\\rho$ again.", mistake: "Slips on $\\int_0^2 \\rho^2\\,d\\rho = \\tfrac{8}{3}$", say: "Check that last integral." },
        ],
      },
      onSolved: [{ type: "setParam", value: Math.PI / 2 }],
    },
  ],
};

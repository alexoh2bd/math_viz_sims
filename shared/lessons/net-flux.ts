import type { LessonOfKind } from "../lesson.ts";
import { type FlowScene, normal } from "../scenes/flow.ts";

const TAU = 2 * Math.PI;

export const netScene: FlowScene = {
  kind: "flow",
  F: () => [0, 0, 1],
  Ftex: "\\langle 0,\\ 0,\\ 1 \\rangle",
  fluxOf: "F",
  patches: [
    {
      // A net on a hoop of radius 1, bulging up to height h.
      name: "the net",
      r: (r, t, h) => [r * Math.cos(t), r * Math.sin(t), h * (1 - r * r)],
      u: [0, 1],
      v: [0, TAU],
      uTex: "r",
      vTex: "\\theta",
      // Starts with its normals pointing down: orienting it is the first step.
      orient: -1,
      color: 0xdcd5ea,
    },
  ],
  curve: { name: "the hoop", c: (t) => [Math.cos(t), Math.sin(t), 0] },
  param: { name: "the net's height h", tex: "h", value: 1, range: [0.2, 2] },
  probe: [0.6, -0.6, 1.4],
  extent: 1.5,
  zRange: [0, 2.2],
  arrowScale: 0.25,
};

/** Whether the net's normals point up, at a point in its middle. */
export const netPointsUp = (flipped: boolean, h: number) => normal(netScene.patches[0]!, 0.5, 1, h, flipped)[2] > 0;

export const netFlux: LessonOfKind<"flow"> = {
  id: "net-flux",
  title: "How much air goes through the net?",
  topic: "Surface integrals and flux",
  section: "16.7",
  hook: "Air rises through a net on a hoop. How much gets through, and does the net's shape matter?",
  audience:
    "a university student partway through multivariable calculus: at ease with partial derivatives, cross products and double integrals in polar coordinates, but surface integrals, orientation and flux are probably new",
  intro: "Air is rising through a net. Let's measure how much gets through it each second.",
  reflect: {
    prompt: "Before you go: in your own words, why does the same amount of air go through the net, however tall it bulges?",
    say: "One last thing, in your own words.",
  },
  problem:
    "Air rises at a steady 1 m/s: its velocity is $\\mathbf F = \\langle 0, 0, 1\\rangle$. A net hangs on a hoop of radius 1 m and bulges up into the dome $z = 1 - x^2 - y^2$. How many cubic metres of air go up through the net each second? That's the flux $\\iint_S \\mathbf F\\cdot d\\mathbf S$.",
  outro:
    "The flux is $\\iint_S \\mathbf F\\cdot d\\mathbf S = \\int_0^{2\\pi}\\int_0^1 r\\,dr\\,d\\theta = \\pi \\approx 3.14$ cubic metres a second, whatever the net's shape: all the air that crosses the hoop goes through the net.",
  recap: [
    "Orient a surface by choosing which way its normals point, knowing that flipping them flips the sign of the flux.",
    "Find the normal $\\mathbf r_r\\times\\mathbf r_\\theta$ from a parametrization and check it points the way the surface is oriented.",
    "Turn a flux into a double integral, $\\iint_D \\mathbf F\\cdot(\\mathbf r_r\\times\\mathbf r_\\theta)\\,dA$, and evaluate it.",
    "Explain why every net on the hoop lets the same $\\pi$ of air through.",
  ],
  background:
    "The flux of a vector field $\\mathbf F$ through a surface $S$ is $\\iint_S \\mathbf F\\cdot\\mathbf n\\,dS$: at each bit of surface, the part of $\\mathbf F$ along the unit normal $\\mathbf n$, times the area. For a fluid with velocity $\\mathbf F$, it is the volume crossing $S$ per unit time.\n\n" +
    "Flux needs an orientation: a choice of which side the normals point to. Fluid crossing the way the normals point counts as positive.",
  scene: netScene,
  steps: [
    {
      id: "orient",
      title: "Point the normals up",
      intro: "First, decide which way counts as through.",
      prompt:
        "We want air going up through the net to count as positive, so the net's normals should point up. Right now they point down. Flip them. Watch their colour: coral means air goes through the way they point, blue means against.",
      goal: "Orient the surface: choose the upward normal, so upward flow counts as positive flux.",
      hints: ["Use the flip button and watch the arrows on the net."],
      insight: "Now the normals point up and turn coral: the air goes through the way they point, so the flux will be positive.",
      say: "Coral now. The air goes with them.",
      result: "The net's normals point up, so air rising through it counts as positive flux.",
      explain:
        "A surface is oriented by choosing, continuously, one of the two unit normals at each point. A closed surface's positive orientation points outward; for a graph $z = g(x, y)$, upward is the usual choice.\n\n" +
        "Flipping the orientation flips the sign of the flux.",
      layers: ["field", "surface", "normals", "curve"],
      tools: ["flip"],
      onEnter: [{ type: "camera", view: "default" }, { type: "highlight", target: "normals" }],
      answer: { kind: "scene", check: (s) => (netPointsUp(s.flipped, s.p) ? { ok: true } : { ok: false }) },
    },
    {
      id: "cross",
      title: "The normal vector",
      intro: "Now find the normal vector from the parametrization.",
      prompt:
        "In polar coordinates the net is $\\mathbf r(r, \\theta) = \\langle r\\cos\\theta,\\ r\\sin\\theta,\\ 1 - r^2\\rangle$, with $\\mathbf r_r = \\langle\\cos\\theta, \\sin\\theta, -2r\\rangle$ and $\\mathbf r_\\theta = \\langle -r\\sin\\theta, r\\cos\\theta, 0\\rangle$. Compute $\\mathbf r_r\\times\\mathbf r_\\theta$. Does it point up?",
      goal: "Compute r_r × r_θ = ⟨2r² cos θ, 2r² sin θ, r⟩, which points up (its z-component r ≥ 0), so it matches the chosen orientation.",
      hints: [
        "The $\\mathbf k$-component is $\\cos\\theta\\cdot r\\cos\\theta - \\sin\\theta\\cdot(-r\\sin\\theta)$.",
        "The $\\mathbf i$-component is $\\sin\\theta\\cdot 0 - (-2r)(r\\cos\\theta)$.",
      ],
      insight: "$\\mathbf r_r\\times\\mathbf r_\\theta = \\langle 2r^2\\cos\\theta,\\ 2r^2\\sin\\theta,\\ r\\rangle$. Its $z$-component $r$ is positive, so it points up, the way we chose.",
      say: "It points up, the way we chose.",
      result: "$\\mathbf r_r\\times\\mathbf r_\\theta = \\langle 2r^2\\cos\\theta,\\ 2r^2\\sin\\theta,\\ r\\rangle$, which points up.",
      explain:
        "$\\mathbf r_u\\times\\mathbf r_v$ is perpendicular to both tangent vectors, so it is normal to the surface, and its length is the area factor. So the flux is $\\iint_S \\mathbf F\\cdot d\\mathbf S = \\iint_D \\mathbf F(\\mathbf r(u, v))\\cdot(\\mathbf r_u\\times\\mathbf r_v)\\,dA$, provided $\\mathbf r_u\\times\\mathbf r_v$ points the way the surface is oriented. If it points the other way, use $\\mathbf r_v\\times\\mathbf r_u$.",
      layers: ["field", "surface", "normals", "element"],
      tools: ["point"],
      onEnter: [{ type: "setParam", value: 1 }, { type: "readout", name: "point", on: true }],
      answer: {
        kind: "vector",
        vars: ["r", "theta"],
        target: ["2*r^2*cos(theta)", "2*r^2*sin(theta)", "r"],
        misconceptions: [
          { expr: ["-2*r^2*cos(theta)", "-2*r^2*sin(theta)", "-r"], feedback: "That's $\\mathbf r_\\theta\\times\\mathbf r_r$, pointing down. Swap the order.", mistake: "Crosses in the wrong order, $\\mathbf r_\\theta\\times\\mathbf r_r$, so the normal points down", say: "Flip the order." },
          { expr: ["0", "0", "r"], feedback: "That's right for a flat disk. The net slopes: what do the $-2r$ terms give?", mistake: "Treats the net as a flat disk, dropping the $-2r$ terms", say: "The net isn't flat." },
        ],
      },
      onSolved: [{ type: "readout", name: "partials", on: true }],
    },
    {
      id: "dot",
      title: "What goes through a patch",
      intro: "Now how much air crosses each small patch.",
      prompt: "Compute the integrand $\\mathbf F(\\mathbf r(r, \\theta))\\cdot(\\mathbf r_r\\times\\mathbf r_\\theta)$ for $\\mathbf F = \\langle 0, 0, 1\\rangle$.",
      goal: "F · (r_r × r_θ) = r: only the vertical part of the normal counts for a vertical flow.",
      hints: ["Dotting with $\\langle 0, 0, 1\\rangle$ keeps only the last component."],
      insight: "The integrand is just $r$: for air going straight up, only the vertical part of each patch's normal matters, which is the patch's shadow on the floor.",
      say: "Only the shadow on the floor counts.",
      result: "The integrand is $\\mathbf F\\cdot(\\mathbf r_r\\times\\mathbf r_\\theta) = r$.",
      layers: ["field", "surface", "normals", "element"],
      tools: ["point"],
      answer: {
        kind: "expression",
        vars: ["r", "theta"],
        target: "r",
        misconceptions: [
          { expr: "1", feedback: "Keep the length of $\\mathbf r_r\\times\\mathbf r_\\theta$: $d\\mathbf S = (\\mathbf r_r\\times\\mathbf r_\\theta)\\,dA$, and its last component is $r$.", mistake: "Drops the area factor: uses the direction of $\\mathbf r_r\\times\\mathbf r_\\theta$ but not its length", say: "Keep the patch's size." },
          { expr: "2*r^2*cos(theta)+2*r^2*sin(theta)+r", feedback: "That adds the components. A dot product with $\\langle 0, 0, 1\\rangle$ keeps only one.", mistake: "Adds the components instead of taking the dot product", say: "Only one part counts." },
        ],
      },
    },
    {
      id: "flux",
      title: "Add it up",
      intro: "Now add up over the whole net.",
      prompt: "So the flux is $\\int_0^{2\\pi}\\int_0^1 r\\,dr\\,d\\theta$. How many cubic metres of air go through the net each second?",
      goal: "Evaluate the flux: π.",
      hints: ["$\\int_0^1 r\\,dr = \\tfrac12$.", "Then multiply by the $\\theta$ range, $2\\pi$."],
      insight: "The flux is $\\pi \\approx 3.14$ m³ of air a second.",
      say: "That's the air through the net.",
      result: "The flux through the net is $\\pi \\approx 3.14$ m³ of air a second.",
      layers: ["field", "surface", "normals", "curve"],
      tools: [],
      answer: {
        kind: "number",
        target: Math.PI,
        tolerance: 0.002,
        misconceptions: [
          { value: 2 * Math.PI, feedback: "Check $\\int_0^1 r\\,dr$.", mistake: "Takes $\\int_0^1 r\\,dr$ as 1 instead of $\\tfrac12$", say: "Check the inner integral." },
          { value: 0.5, feedback: "That's the $r$ integral. Now the $\\theta$ integral.", mistake: "Stops at the $r$ integral, leaving out the factor $2\\pi$ from $\\theta$", say: "One integral to go." },
          { value: -Math.PI, feedback: "With the normals pointing up and the air going up, is the flux positive or negative?", mistake: "Gets the sign wrong, as if the normals pointed down", say: "Check the sign." },
        ],
      },
      onSolved: [{ type: "readout", name: "flux", on: true }],
    },
    {
      id: "taller",
      title: "A taller net",
      intro: "Last one. Predict, then check.",
      prompt: "Make the net taller or flatter with the height slider. A taller net has more area. Does more air go through it?",
      goal: "Discover that the flux of this F is π for every net on the hoop: all the air crossing the hoop passes through the net once (div F = 0, the idea behind the divergence theorem).",
      hints: ["Drag the height and watch the flux readout.", "Every bit of air that goes up through the hoop has to pass through the net exactly once."],
      insight: "Always $\\pi$. The air doesn't pile up anywhere ($\\operatorname{div}\\mathbf F = 0$), so whatever goes up through the hoop goes through the net, however it bulges. The divergence theorem (16.9) makes this exact.",
      say: "Always the same. Nothing piles up.",
      result: "The flux is $\\pi$ through every net on the hoop: all the air that crosses the hoop goes through the net.",
      layers: ["field", "surface", "normals", "curve"],
      tools: ["param"],
      onEnter: [{ type: "readout", name: "flux", on: true }, { type: "readout", name: "param", on: true }, { type: "readout", name: "area", on: true }],
      answer: {
        kind: "choice",
        correct: "same",
        options: [
          { id: "more", label: "More: it has more area", feedback: "It does have more area. Drag the height and watch the flux, though.", mistake: "Assumes the flux grows with the surface's area", say: "Watch the flux as you drag." },
          { id: "same", label: "No: still $\\pi$" },
          { id: "less", label: "Less: the air goes along its sides", feedback: "Drag the height and watch the flux readout.", mistake: "Thinks air slips along a taller net's sides instead of crossing it", say: "Drag it and see." },
        ],
      },
    },
  ],
};

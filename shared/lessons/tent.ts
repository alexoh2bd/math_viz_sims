import type { LessonOfKind } from "../lesson.ts";
import type { FlowScene } from "../scenes/flow.ts";

const TAU = 2 * Math.PI;

export const tentScene: FlowScene = {
  kind: "flow",
  fluxOf: "F",
  patches: [
    {
      name: "the tent",
      r: (r, t) => [r * Math.cos(t), r * Math.sin(t), 2 - (r * r) / 2],
      u: [0, 2],
      v: [0, TAU],
      uTex: "r",
      vTex: "\\theta",
      orient: 1,
      color: 0xe8d9b8,
    },
  ],
  probe: [0, 0, 0],
  extent: 2.2,
  zRange: [0, 2.4],
  arrowScale: 0.3,
};

/** The canvas: (2π/3)(5√5 − 1). */
export const TENT_AREA = ((2 * Math.PI) / 3) * (5 * Math.sqrt(5) - 1);

export const tent: LessonOfKind<"flow"> = {
  id: "tent-canvas",
  title: "How much canvas?",
  topic: "Parametric surfaces and their areas",
  section: "16.6",
  hook: "A round tent with a curved roof. How much canvas does it take?",
  intro: "Here's a round tent. We're going to work out how much canvas its roof takes.",
  problem:
    "A tent's roof is the part of $z = 2 - \\tfrac12(x^2 + y^2)$ above the ground: 2 metres tall and 4 metres across. How many square metres of canvas does it take?",
  outro:
    "The roof takes $\\int_0^{2\\pi}\\int_0^2 r\\sqrt{1 + r^2}\\,dr\\,d\\theta = \\tfrac{2\\pi}{3}(5\\sqrt5 - 1) \\approx 21.3$ square metres of canvas, against $4\\pi \\approx 12.6$ for the floor it covers.",
  background:
    "A parametric surface is described by a vector function of two parameters, $\\mathbf r(u, v) = \\langle x(u, v), y(u, v), z(u, v)\\rangle$, the way a curve is described by $\\mathbf r(t)$. As $(u, v)$ ranges over a region of the plane, $\\mathbf r(u, v)$ traces out the surface.\n\n" +
    "Holding one parameter fixed and moving the other gives a curve on the surface, a grid line. Their velocity vectors $\\mathbf r_u$ and $\\mathbf r_v$ are tangent to the surface.",
  scene: tentScene,
  steps: [
    {
      id: "grid",
      title: "Lines on the canvas",
      intro: "Start by reading the grid on the tent.",
      prompt:
        "In polar coordinates the roof is $\\mathbf r(r, \\theta) = \\langle r\\cos\\theta,\\ r\\sin\\theta,\\ 2 - \\tfrac12 r^2\\rangle$ for $0 \\le r \\le 2$, $0 \\le \\theta \\le 2\\pi$. Move the point with the sliders. Which grid lines are circles?",
      goal: "Read the parameter grid: fixing r and varying θ traces a horizontal circle; fixing θ and varying r traces a seam from the peak to the ground.",
      hints: ["Hold $r$ still and slide $\\theta$. What does the point trace?", "With $r$ fixed, the height $2 - \\tfrac12 r^2$ is fixed too."],
      insight: "With $r$ fixed and $\\theta$ moving, the point goes round a horizontal circle at height $2 - \\tfrac12 r^2$. With $\\theta$ fixed, it runs down a seam from the peak to the ground.",
      explain:
        "Grid curves are how you read a parametrization: the curve $\\mathbf r(u_0, v)$ with $u$ held at $u_0$, and $\\mathbf r(u, v_0)$ with $v$ held at $v_0$. Together they cover the surface with a mesh, the image of the rectangular grid in the $uv$-plane.",
      layers: ["surface", "grid", "element"],
      tools: ["point"],
      onEnter: [{ type: "camera", view: "default" }, { type: "readout", name: "point", on: true }],
      answer: {
        kind: "choice",
        correct: "r-fixed",
        options: [
          { id: "r-fixed", label: "$r$ fixed, $\\theta$ varying" },
          { id: "theta-fixed", label: "$\\theta$ fixed, $r$ varying", feedback: "Hold $\\theta$ still and slide $r$: where does the point go?" },
          { id: "both", label: "Both kinds", feedback: "Slide each one on its own and watch the point." },
        ],
      },
      onSolved: [{ type: "highlight", target: "grid" }],
    },
    {
      id: "ru",
      title: "Down a seam",
      intro: "Now the tangent vectors.",
      prompt:
        "Walking down a seam ($\\theta$ fixed, $r$ growing), your velocity is $\\mathbf r_r = \\dfrac{\\partial \\mathbf r}{\\partial r}$. Find it. Type it as <a, b, c>, using r and theta.",
      goal: "Differentiate component by component: r_r = ⟨cos θ, sin θ, −r⟩.",
      hints: ["Differentiate each component with respect to $r$, treating $\\theta$ as a constant.", "The last component is $\\frac{\\partial}{\\partial r}(2 - \\tfrac12 r^2)$."],
      insight: "$\\mathbf r_r = \\langle\\cos\\theta, \\sin\\theta, -r\\rangle$: outward and downhill, steeper near the ground. Likewise $\\mathbf r_\\theta = \\langle -r\\sin\\theta, r\\cos\\theta, 0\\rangle$, round the circle.",
      explain:
        "A partial derivative of $\\mathbf r(u, v)$ is taken component by component. $\\mathbf r_u$ is the velocity along the grid curve where $v$ is held fixed, so it is tangent to the surface; so is $\\mathbf r_v$.",
      layers: ["surface", "grid", "element"],
      tools: ["point"],
      onEnter: [{ type: "highlight", target: "element" }],
      answer: {
        kind: "vector",
        vars: ["r", "theta"],
        target: ["cos(theta)", "sin(theta)", "-r"],
        misconceptions: [
          { expr: ["-r*sin(theta)", "r*cos(theta)", "0"], feedback: "That's $\\mathbf r_\\theta$, along the circle. Here $\\theta$ is fixed and $r$ changes." },
          { expr: ["cos(theta)", "sin(theta)", "r"], feedback: "Check the sign of the last component: does the roof go up or down as $r$ grows?" },
          { expr: ["cos(theta)", "sin(theta)", "2-r^2/2"], feedback: "Differentiate the last component too." },
        ],
      },
      onSolved: [{ type: "readout", name: "partials", on: true }],
    },
    {
      id: "cross",
      title: "The size of a patch",
      intro: "Now the area of a small piece of canvas.",
      prompt:
        "A small patch of canvas, $\\Delta r$ by $\\Delta\\theta$, is close to the parallelogram spanned by $\\mathbf r_r\\Delta r$ and $\\mathbf r_\\theta\\Delta\\theta$, with area $|\\mathbf r_r\\times\\mathbf r_\\theta|\\,\\Delta r\\,\\Delta\\theta$. With $\\mathbf r_\\theta = \\langle -r\\sin\\theta,\\ r\\cos\\theta,\\ 0\\rangle$, find $|\\mathbf r_r\\times\\mathbf r_\\theta|$.",
      goal: "Compute r_r × r_θ = ⟨r² cos θ, r² sin θ, r⟩ and its length r√(1 + r²).",
      hints: [
        "$\\mathbf r_r\\times\\mathbf r_\\theta = \\langle r^2\\cos\\theta,\\ r^2\\sin\\theta,\\ r\\rangle$. Now its length.",
        "$r^4\\cos^2\\theta + r^4\\sin^2\\theta + r^2 = r^4 + r^2$.",
      ],
      insight: "$|\\mathbf r_r\\times\\mathbf r_\\theta| = \\sqrt{r^4 + r^2} = r\\sqrt{1 + r^2}$. On flat ground it would be just $r$, as in polar coordinates; the $\\sqrt{1 + r^2}$ is the slope's extra.",
      explain:
        "The area of the parallelogram spanned by two vectors is the length of their cross product. So a small patch of surface has area about $|\\mathbf r_u\\times\\mathbf r_v|\\,\\Delta u\\,\\Delta v$, and adding them up gives the surface area $A = \\iint_D |\\mathbf r_u\\times\\mathbf r_v|\\,dA$.",
      layers: ["surface", "grid", "element"],
      tools: ["point"],
      onEnter: [{ type: "readout", name: "partials", on: true }],
      answer: {
        kind: "expression",
        vars: ["r", "theta"],
        target: "r*sqrt(1+r^2)",
        misconceptions: [
          { expr: "r", feedback: "That's the flat polar factor. The roof slopes: what's the third component of $\\mathbf r_r\\times\\mathbf r_\\theta$?" },
          { expr: "sqrt(1+r^2)", feedback: "Close: $\\sqrt{r^4 + r^2}$ has a factor $r$ to pull out." },
          { expr: "r^2*sqrt(1+r^2)", feedback: "Check: $\\sqrt{r^4 + r^2} = \\sqrt{r^2(r^2 + 1)}$." },
        ],
      },
      onSolved: [{ type: "readout", name: "cross", on: true }],
    },
    {
      id: "biggest",
      title: "Where's the most canvas?",
      intro: "Now find where a grid patch holds the most canvas.",
      prompt: "Every grid patch is the same $\\Delta r$ by $\\Delta\\theta$. Move the point to where one patch holds the most canvas.",
      goal: "See |r_r × r_θ| = r√(1 + r²) grow with r: patches near the ground are both wider (r) and steeper (√(1 + r²)).",
      hints: ["Watch $|\\mathbf r_r\\times\\mathbf r_\\theta|$ as you move along a seam.", "Which way does $r\\sqrt{1 + r^2}$ grow?"],
      insight: "At the bottom edge, $r = 2$: there a patch is $2\\sqrt5 \\approx 4.5$ times $\\Delta r\\,\\Delta\\theta$, wide because it's far round the circle and long because the roof is steep.",
      layers: ["surface", "grid", "element"],
      tools: ["point"],
      onEnter: [{ type: "readout", name: "cross", on: true }],
      answer: { kind: "scene", check: (s) => (s.u >= 1.9 ? { ok: true } : { ok: false }) },
    },
    {
      id: "area",
      title: "All the canvas",
      intro: "Now add up every patch.",
      prompt: "Compute the canvas: $A = \\int_0^{2\\pi}\\int_0^2 r\\sqrt{1 + r^2}\\,dr\\,d\\theta$.",
      goal: "Substitute w = 1 + r²: ∫ r√(1 + r²) dr from 0 to 2 is (5√5 − 1)/3, times 2π.",
      hints: [
        "Substitute $w = 1 + r^2$, $dw = 2r\\,dr$.",
        "$\\int_0^2 r\\sqrt{1 + r^2}\\,dr = \\tfrac13\\left[(1 + r^2)^{3/2}\\right]_0^2 = \\tfrac13(5\\sqrt5 - 1)$.",
      ],
      insight: "$A = \\tfrac{2\\pi}{3}(5\\sqrt5 - 1) \\approx 21.3$ m², against $4\\pi \\approx 12.6$ m² of floor: the slope adds about 70%.",
      explain:
        "When nothing depends on $\\theta$, the $\\theta$ integral just multiplies by $2\\pi$. The $r$ integral is a substitution: with $w = 1 + r^2$, $r\\,dr = \\tfrac12 dw$, and $\\int \\tfrac12 w^{1/2}\\,dw = \\tfrac13 w^{3/2}$.",
      layers: ["surface", "grid"],
      tools: [],
      onEnter: [{ type: "readout", name: "cross", on: false }],
      answer: {
        kind: "number",
        target: TENT_AREA,
        tolerance: 0.002,
        misconceptions: [
          { value: 4 * Math.PI, feedback: "That's the floor, a disk of radius 2. The roof slopes, so it's bigger." },
          { value: ((2 * Math.PI) / 3) * 5 * Math.sqrt(5), feedback: "Don't forget the lower limit: at $r = 0$, $(1 + r^2)^{3/2} = 1$." },
          { value: (5 * Math.sqrt(5) - 1) / 3, feedback: "That's the $r$ integral. Now the $\\theta$ integral." },
          { value: (Math.PI / 3) * (5 * Math.sqrt(5) - 1), feedback: "Check the factor from the substitution: $r\\,dr = \\tfrac12\\,dw$, then $\\int w^{1/2}dw = \\tfrac23 w^{3/2}$." },
        ],
      },
      onSolved: [{ type: "readout", name: "area", on: true }],
    },
  ],
};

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
      color: 0xeadfca,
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
  audience:
    "a university student partway through multivariable calculus: at ease with partial derivatives, cross products and double integrals in polar coordinates, but parametric surfaces and surface area are probably new",
  intro: "Here's a round tent. We're going to work out how much canvas its roof takes.",
  reflect: {
    prompt: "Before you go: in your own words, why does the roof take more canvas than the floor it covers, and where on the roof does the extra go?",
    say: "One last thing, in your own words.",
  },
  problem:
    "A tent's roof is the part of $z = 2 - \\tfrac12(x^2 + y^2)$ above the ground: 2 metres tall and 4 metres across. How many square metres of canvas does it take?",
  outro:
    "The roof takes $\\int_0^{2\\pi}\\int_0^2 r\\sqrt{1 + r^2}\\,dr\\,d\\theta = \\tfrac{2\\pi}{3}(5\\sqrt5 - 1) \\approx 21.3$ square metres of canvas, against $4\\pi \\approx 12.6$ for the floor it covers.",
  recap: [
    "Read a parametric surface through its grid curves, holding one parameter fixed and moving the other.",
    "Find the tangent vectors $\\mathbf r_r$ and $\\mathbf r_\\theta$ by differentiating component by component.",
    "Measure a small patch of surface as $|\\mathbf r_r\\times\\mathbf r_\\theta|\\,\\Delta r\\,\\Delta\\theta$, and add the patches up into a surface area.",
    "Explain why a sloping surface has more area than its shadow on the floor.",
  ],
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
      say: "Circles round, seams down.",
      result: "With $r$ fixed the grid lines are horizontal circles; with $\\theta$ fixed they are seams from the peak to the ground.",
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
          { id: "theta-fixed", label: "$\\theta$ fixed, $r$ varying", feedback: "Hold $\\theta$ still and slide $r$: where does the point go?", mistake: "Mixes up the grid curves: takes the seams ($\\theta$ fixed) for the circles", say: "Watch where it goes." },
          { id: "both", label: "Both kinds", feedback: "Slide each one on its own and watch the point.", mistake: "Doesn't tell the two families of grid curves apart", say: "One slider at a time." },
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
      say: "Outward and downhill.",
      result: "$\\mathbf r_r = \\langle\\cos\\theta, \\sin\\theta, -r\\rangle$ and $\\mathbf r_\\theta = \\langle -r\\sin\\theta, r\\cos\\theta, 0\\rangle$.",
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
          { expr: ["-r*sin(theta)", "r*cos(theta)", "0"], feedback: "That's $\\mathbf r_\\theta$, along the circle. Here $\\theta$ is fixed and $r$ changes.", mistake: "Differentiates with respect to $\\theta$, giving $\\mathbf r_\\theta$", say: "Other direction. Hold the angle still." },
          { expr: ["cos(theta)", "sin(theta)", "r"], feedback: "Check the sign of the last component: does the roof go up or down as $r$ grows?", mistake: "Sign slip in the last component: $+r$ instead of $-r$", say: "Check the sign." },
          { expr: ["cos(theta)", "sin(theta)", "2-r^2/2"], feedback: "Differentiate the last component too.", mistake: "Leaves the last component undifferentiated", say: "One piece still to go." },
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
      say: "There's the slope's extra.",
      result: "A patch has area $|\\mathbf r_r\\times\\mathbf r_\\theta|\\,\\Delta r\\,\\Delta\\theta$, with $|\\mathbf r_r\\times\\mathbf r_\\theta| = r\\sqrt{1 + r^2}$.",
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
          { expr: "r", feedback: "That's the flat polar factor. The roof slopes: what's the third component of $\\mathbf r_r\\times\\mathbf r_\\theta$?", mistake: "Uses the flat polar factor $r$ and ignores the slope", say: "The roof isn't flat." },
          { expr: "sqrt(1+r^2)", feedback: "Close: $\\sqrt{r^4 + r^2}$ has a factor $r$ to pull out.", mistake: "Drops the factor $r$ when simplifying $\\sqrt{r^4 + r^2}$", say: "Close. Something comes out." },
          { expr: "r^2*sqrt(1+r^2)", feedback: "Check: $\\sqrt{r^4 + r^2} = \\sqrt{r^2(r^2 + 1)}$.", mistake: "Pulls $r^2$ instead of $r$ out of $\\sqrt{r^4 + r^2}$", say: "Check the square root." },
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
      say: "Right at the bottom edge.",
      result: "A patch holds the most canvas at the bottom edge, $r = 2$: $2\\sqrt5 \\approx 4.5$ times $\\Delta r\\,\\Delta\\theta$.",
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
      say: "That's the canvas.",
      result: "The roof takes $A = \\tfrac{2\\pi}{3}(5\\sqrt5 - 1) \\approx 21.3$ m² of canvas, against $4\\pi \\approx 12.6$ m² of floor.",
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
          { value: 4 * Math.PI, feedback: "That's the floor, a disk of radius 2. The roof slopes, so it's bigger.", mistake: "Finds the floor's area, $4\\pi$, not the sloping roof's", say: "That's just the floor." },
          { value: ((2 * Math.PI) / 3) * 5 * Math.sqrt(5), feedback: "Don't forget the lower limit: at $r = 0$, $(1 + r^2)^{3/2} = 1$.", mistake: "Forgets the lower limit $r = 0$ in $\\tfrac13(1 + r^2)^{3/2}$", say: "Check the bottom limit." },
          { value: (5 * Math.sqrt(5) - 1) / 3, feedback: "That's the $r$ integral. Now the $\\theta$ integral.", mistake: "Stops at the $r$ integral, leaving out the factor $2\\pi$ from $\\theta$", say: "One integral to go." },
          { value: (Math.PI / 3) * (5 * Math.sqrt(5) - 1), feedback: "Check the factor from the substitution: $r\\,dr = \\tfrac12\\,dw$, then $\\int w^{1/2}dw = \\tfrac23 w^{3/2}$.", mistake: "Slips a factor 2 in the substitution $w = 1 + r^2$, getting half the area", say: "Check the substitution." },
        ],
      },
      onSolved: [{ type: "readout", name: "area", on: true }],
    },
  ],
};

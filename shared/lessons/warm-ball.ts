import type { LessonOfKind } from "../lesson.ts";
import { dot, type FlowScene, normal, sub } from "../scenes/flow.ts";

const TAU = 2 * Math.PI;
/** The ball's centre, at sideways shift a. */
const centre = (a: number): [number, number, number] => [a, 0, 1.3];

export const ballScene: FlowScene = {
  kind: "flow",
  F: (x, y, z) => [x - y, x + y, z],
  Ftex: "\\langle x - y,\\ x + y,\\ z \\rangle",
  fluxOf: "F",
  patches: [
    {
      name: "the sphere",
      r: (phi, t, a) => {
        const [cx, cy, cz] = centre(a);
        return [cx + Math.sin(phi) * Math.cos(t), cy + Math.sin(phi) * Math.sin(t), cz + Math.cos(phi)];
      },
      u: [0, Math.PI],
      v: [0, TAU],
      uTex: "\\phi",
      vTex: "\\theta",
      // r_φ × r_θ points out; it starts pointing in.
      orient: -1,
      color: 0xf2d6c6,
    },
  ],
  param: { name: "how far the ball is moved sideways, a", tex: "a", value: 0, range: [-1, 1] },
  probe: [0.3, -0.4, 1.3],
  extent: 2.2,
  zRange: [0, 2.6],
  arrowScale: 0.09,
};

/** Whether the sphere's normals point out of it, at a point on its side. */
export const ballPointsOut = (flipped: boolean, a: number) => {
  const P = ballScene.patches[0]!;
  const at = P.r(Math.PI / 2, 0.3, a);
  return dot(normal(P, Math.PI / 2, 0.3, a, flipped), sub(at, centre(a))) > 0;
};

export const warmBall: LessonOfKind<"flow"> = {
  id: "warm-ball",
  title: "What flows out of the ball?",
  topic: "The divergence theorem",
  section: "16.9",
  hook: "Warming air swirls and expands. How much flows out of a ball-shaped region, and does it depend where the ball is?",
  audience:
    "a talented high-school student: confident with single-variable calculus, and has met vector fields, divergence and surface integrals, but the divergence theorem is new",
  intro: "Air in a warm room is expanding and swirling. Let's find how much flows out of a ball of it.",
  reflect: {
    prompt: "Before you go: in your own words, why does the flux out of the ball stay the same wherever you put it, even where the air moves faster?",
    say: "One last thing, in your own words.",
  },
  problem:
    "Warming air expands and swirls with velocity $\\mathbf F = \\langle x - y,\\ x + y,\\ z\\rangle$. How much air flows out through a sphere of radius 1 each second, $\\iint_S \\mathbf F\\cdot d\\mathbf S$ with $S$ oriented outward?",
  outro:
    "The outward flux is $\\iiint_E \\operatorname{div}\\mathbf F\\,dV = 3\\cdot\\tfrac43\\pi = 4\\pi \\approx 12.6$, wherever the ball is. The swirl carries air round the sphere, not out of it.",
  recap: [
    "Orient a closed surface outward, the way the divergence theorem needs.",
    "Compute $\\operatorname{div}\\mathbf F$ as a sum of three partial derivatives.",
    "Swap a flux out of a closed surface for $\\iiint_E \\operatorname{div}\\mathbf F\\,dV$, with the divergence theorem.",
    "Explain why a swirl with zero divergence adds nothing to the flux out.",
  ],
  background:
    "The divergence of $\\mathbf F$ at a point measures how fast fluid is created (or expands) there, per unit volume. If it is created inside a region, it has to leave through the boundary.\n\n" +
    "The divergence theorem makes this exact: for a solid region $E$ with boundary surface $S$ oriented outward, $\\iint_S \\mathbf F\\cdot d\\mathbf S = \\iiint_E \\operatorname{div}\\mathbf F\\,dV$.",
  scene: ballScene,
  steps: [
    {
      id: "out",
      title: "Point the normals out",
      intro: "First, orient the sphere.",
      prompt: "For flow out of the ball to count as positive, the sphere's normals should point outward. Right now they point in. Flip them.",
      goal: "Orient a closed surface outward, the positive orientation the divergence theorem uses.",
      hints: ["Use the flip button and look at the arrows on the sphere."],
      insight: "Now the normals point outward and most of them are coral: air is leaving the ball nearly everywhere.",
      say: "There. Now out counts as positive.",
      result: "The sphere's normals point outward, so flow out of the ball counts as positive.",
      explain:
        "A closed surface, the boundary of a solid, has two sides: inside and outside. By convention its positive orientation is outward, and that's the one the divergence theorem uses.",
      layers: ["field", "surface", "normals"],
      tools: ["flip"],
      onEnter: [{ type: "camera", view: "default" }, { type: "highlight", target: "normals" }],
      answer: { kind: "scene", check: (s) => (ballPointsOut(s.flipped, s.p) ? { ok: true } : { ok: false }) },
    },
    {
      id: "div",
      title: "How fast it expands",
      intro: "Now the divergence.",
      prompt: "Compute $\\operatorname{div}\\mathbf F$ for $\\mathbf F = \\langle x - y,\\ x + y,\\ z\\rangle$.",
      goal: "div F = 1 + 1 + 1 = 3, the same everywhere.",
      hints: ["$\\frac{\\partial}{\\partial x}(x - y) = 1$. Now the other two."],
      insight: "$\\operatorname{div}\\mathbf F = 1 + 1 + 1 = 3$ everywhere: every bit of air is expanding at the same rate.",
      say: "The same everywhere. Handy.",
      result: "$\\operatorname{div}\\mathbf F = 1 + 1 + 1 = 3$ everywhere.",
      layers: ["field", "surface", "normals", "probe"],
      tools: ["probe"],
      answer: {
        kind: "expression",
        vars: ["x", "y", "z"],
        target: "3",
        misconceptions: [
          { expr: "2", feedback: "Don't forget $\\frac{\\partial R}{\\partial z}$, with $R = z$.", mistake: "Leaves out $\\partial R/\\partial z$", say: "One term short." },
          { expr: "1", feedback: "Add all three: $\\frac{\\partial P}{\\partial x} + \\frac{\\partial Q}{\\partial y} + \\frac{\\partial R}{\\partial z}$.", mistake: "Takes only $\\partial P/\\partial x$, not the sum of all three", say: "That's only one of three." },
          { expr: "x+y+z", feedback: "Divergence adds up partial derivatives, not coordinates.", mistake: "Adds coordinates instead of partial derivatives", say: "Differentiate first." },
        ],
      },
      onSolved: [{ type: "readout", name: "div", on: true }],
    },
    {
      id: "flux",
      title: "Out of the ball",
      intro: "Now use the divergence theorem.",
      prompt: "Use the divergence theorem to find the flux out of the sphere of radius 1: $\\iint_S \\mathbf F\\cdot d\\mathbf S = \\iiint_E \\operatorname{div}\\mathbf F\\,dV$.",
      goal: "Since div F = 3 is constant, the flux is 3 times the ball's volume 4π/3: 4π.",
      hints: ["$\\operatorname{div}\\mathbf F$ is a constant, so $\\iiint_E 3\\,dV = 3\\cdot\\text{volume}$.", "A ball of radius 1 has volume $\\tfrac43\\pi$."],
      insight: "$\\iiint_E 3\\,dV = 3\\cdot\\tfrac43\\pi = 4\\pi \\approx 12.6$. No surface integral needed.",
      say: "No surface integral needed.",
      result: "The flux out of the ball is $3\\cdot\\tfrac43\\pi = 4\\pi \\approx 12.6$.",
      explain:
        "Why it holds: cut $E$ into tiny boxes. The outward flux of each box is about $\\operatorname{div}\\mathbf F\\,\\Delta V$. Where two boxes touch, what flows out of one flows into the other, so inner faces cancel, leaving the flux through the outer surface.",
      layers: ["field", "surface", "normals"],
      tools: [],
      answer: {
        kind: "number",
        target: 4 * Math.PI,
        tolerance: 0.002,
        misconceptions: [
          { value: (4 * Math.PI) / 3, feedback: "That's the ball's volume. Multiply by $\\operatorname{div}\\mathbf F$.", mistake: "Finds the ball's volume, leaving out $\\operatorname{div}\\mathbf F = 3$", say: "That's just the ball." },
          { value: -4 * Math.PI, feedback: "With outward normals, and the air expanding, is the flux positive?", mistake: "Sign slip: counts flow out as negative", say: "Check the sign." },
          { value: 3, feedback: "That's $\\operatorname{div}\\mathbf F$. Integrate it over the ball.", mistake: "Stops at $\\operatorname{div}\\mathbf F$, without integrating over the ball", say: "Now add it up over the ball." },
        ],
      },
      onSolved: [{ type: "readout", name: "flux", on: true }],
    },
    {
      id: "swirl",
      title: "What does the swirl do?",
      intro: "Now split the flow in two.",
      prompt:
        "$\\mathbf F$ is an expansion $\\langle x, y, z\\rangle$ plus a swirl $\\langle -y, x, 0\\rangle$. The swirl carries air round the $z$-axis. How much does it add to the flux out of the ball?",
      goal: "The swirl has div 0, so it adds nothing to the flux: it carries air round the sphere, not out of it.",
      hints: ["What is $\\operatorname{div}\\langle -y, x, 0\\rangle$?", "By the divergence theorem, a field with zero divergence has zero flux out of any closed surface."],
      insight: "Nothing: $\\operatorname{div}\\langle -y, x, 0\\rangle = 0$, so its flux out of the ball is $0$. All $4\\pi$ comes from the expansion, $\\operatorname{div}\\langle x, y, z\\rangle = 3$.",
      say: "Round, not out.",
      result: "The swirl $\\langle -y, x, 0\\rangle$ has divergence $0$, so it adds nothing to the flux.",
      layers: ["field", "surface", "normals"],
      tools: [],
      answer: {
        kind: "choice",
        correct: "nothing",
        options: [
          { id: "nothing", label: "Nothing: its divergence is $0$" },
          {
            id: "half",
            label: "Some: it moves the air faster",
            feedback: "Faster, but which way? What is the swirl's divergence?",
            mistake: "Confuses speed with flow out: thinks faster air means more flux",
            say: "Faster, but which way?",
          },
          {
            id: "negative",
            label: "It takes some away",
            feedback: "What is $\\operatorname{div}\\langle -y, x, 0\\rangle$?",
            mistake: "Thinks a swirl draws air in; misses that its divergence is $0$",
            say: "Check its divergence.",
          },
        ],
      },
    },
    {
      id: "move",
      title: "Move the ball",
      intro: "Last one. Predict, then check.",
      prompt: "Slide the ball sideways, where the air moves faster. Does the flux out of it change?",
      goal: "See that the flux depends only on ∭ div F dV: with div F = 3 everywhere, any unit ball gives 4π, wherever it is.",
      hints: ["Drag the slider and watch the flux.", "What does the divergence theorem say the flux depends on?"],
      insight: "It stays $4\\pi$. The air is faster out there, but what matters is how much is created inside, $\\iiint_E \\operatorname{div}\\mathbf F\\,dV$, and that's $3$ times the same volume wherever the ball is.",
      say: "Still the same. Only the inside counts.",
      result: "The flux out of the ball stays $4\\pi$ wherever it is.",
      layers: ["field", "surface", "normals"],
      tools: ["param"],
      onEnter: [{ type: "readout", name: "flux", on: true }, { type: "readout", name: "param", on: true }],
      answer: {
        kind: "choice",
        correct: "same",
        options: [
          {
            id: "more",
            label: "More, where the air is faster",
            feedback: "Faster air goes in faster as well as out. Drag the slider and watch the flux.",
            mistake: "Thinks faster air means more flux; misses that it flows in as well as out",
            say: "In faster too. Try it.",
          },
          { id: "same", label: "No: still $4\\pi$" },
          {
            id: "less",
            label: "Less",
            feedback: "Drag the slider and watch the flux readout.",
            mistake: "Expects the flux to change with position, not with what is created inside",
            say: "Drag it and watch.",
          },
        ],
      },
    },
  ],
};

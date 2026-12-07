import type { LessonOfKind } from "../lesson.ts";
import { type FlowScene, normal } from "../scenes/flow.ts";

const TAU = 2 * Math.PI;

export const hoopScene: FlowScene = {
  kind: "flow",
  F: (x, y, z) => [-y, x, x * z],
  Ftex: "\\langle -y,\\ x,\\ xz \\rangle",
  fluxOf: "curl",
  patches: [
    {
      // A net on the hoop, bulging up to height h; h = 0 is the flat disk.
      name: "the net",
      r: (r, t, h) => [r * Math.cos(t), r * Math.sin(t), h * (1 - r * r)],
      u: [0, 1],
      v: [0, TAU],
      uTex: "r",
      vTex: "\\theta",
      orient: -1,
      color: 0xcfdcc6,
    },
  ],
  curve: { name: "the hoop, counterclockwise seen from above", c: (t) => [Math.cos(t), Math.sin(t), 0] },
  param: { name: "the net's height h", tex: "h", value: 0, range: [0, 2] },
  probe: [0.4, 0.2, 0.6],
  extent: 1.5,
  zRange: [0, 2.2],
  arrowScale: 0.2,
};

export const hoopNetPointsUp = (flipped: boolean, h: number) => normal(hoopScene.patches[0]!, 0.5, 1, h, flipped)[2] > 0;

export const stokesHoop: LessonOfKind<"flow"> = {
  id: "stokes-hoop",
  title: "Round the rim, through the net",
  topic: "Stokes' theorem",
  section: "16.8",
  hook: "Swirling wind pushes a bead round a hoop. Why does the spin through any net on the hoop give the same answer?",
  audience:
    "a talented high-school student: confident with single-variable calculus, and has met vector fields, curl, line integrals and surface integrals, but Stokes' theorem is new",
  intro: "Wind is swirling round a hoop. Let's compare the push round the rim with the spin through a net on it.",
  reflect: {
    prompt: "Before you go: in your own words, why does every net on the hoop let through the same amount of spin, however high it bulges?",
    say: "One last thing, in your own words.",
  },
  problem:
    "Wind swirls round a vertical pole with velocity $\\mathbf F = \\langle -y,\\ x,\\ xz\\rangle$. A hoop of radius 1 lies flat around the pole, $C$: $x^2 + y^2 = 1$, $z = 0$, traversed counterclockwise seen from above. Find the circulation $\\oint_C \\mathbf F\\cdot d\\mathbf r$, and show that the flux of $\\operatorname{curl}\\mathbf F$ through any net on the hoop is the same.",
  outro:
    "$\\oint_C \\mathbf F\\cdot d\\mathbf r = 2\\pi = \\iint_S \\operatorname{curl}\\mathbf F\\cdot d\\mathbf S$ for every net $S$ on the hoop, oriented by the right-hand rule. That's Stokes' theorem: the spin inside adds up to the circulation round the edge.",
  recap: [
    "Compute a circulation $\\oint_C \\mathbf F\\cdot d\\mathbf r$ round a parametrized loop.",
    "Compute $\\operatorname{curl}\\mathbf F$ in three dimensions, one component at a time.",
    "Orient a surface to match its edge with the right-hand rule.",
    "Use Stokes' theorem: the flux of the curl through any surface depends only on its edge.",
  ],
  background:
    "The circulation of $\\mathbf F$ round a closed curve $C$ is $\\oint_C \\mathbf F\\cdot d\\mathbf r$: how much, in total, the field pushes along the curve. For a parametrized curve it is $\\int_a^b \\mathbf F(\\mathbf r(t))\\cdot\\mathbf r'(t)\\,dt$.\n\n" +
    "$\\operatorname{curl}\\mathbf F$ measures spin at each point. Stokes' theorem connects the two: the circulation round the edge of a surface equals the flux of the curl through it.",
  scene: hoopScene,
  steps: [
    {
      id: "circulation",
      title: "Round the hoop",
      intro: "Start on the hoop itself.",
      prompt:
        "Parametrize the hoop by $\\mathbf r(t) = \\langle\\cos t, \\sin t, 0\\rangle$, $0 \\le t \\le 2\\pi$. Compute the circulation $\\oint_C \\mathbf F\\cdot d\\mathbf r = \\int_0^{2\\pi}\\mathbf F(\\mathbf r(t))\\cdot\\mathbf r'(t)\\,dt$.",
      goal: "On the hoop F = ⟨−sin t, cos t, 0⟩ and r′(t) = ⟨−sin t, cos t, 0⟩, so the integrand is 1 and the circulation is 2π.",
      hints: [
        "On the hoop $z = 0$, so $\\mathbf F(\\mathbf r(t)) = \\langle -\\sin t,\\ \\cos t,\\ 0\\rangle$.",
        "$\\mathbf r'(t) = \\langle -\\sin t,\\ \\cos t,\\ 0\\rangle$. Dot them.",
      ],
      insight: "The wind pushes along the hoop at every point: $\\mathbf F\\cdot\\mathbf r' = \\sin^2 t + \\cos^2 t = 1$, so the circulation is $2\\pi$.",
      say: "With you all the way round.",
      result: "The circulation round the hoop is $\\oint_C \\mathbf F\\cdot d\\mathbf r = 2\\pi$.",
      explain:
        "The line integral $\\int_C \\mathbf F\\cdot d\\mathbf r$ adds up the component of $\\mathbf F$ along the curve, times length. If $\\mathbf F$ is the force on a bead sliding round the hoop, it is the work done in one lap.",
      layers: ["field", "curve"],
      tools: [],
      onEnter: [{ type: "camera", view: "default" }, { type: "highlight", target: "curve" }],
      answer: {
        kind: "number",
        target: TAU,
        tolerance: 0.002,
        misconceptions: [
          { value: 0, feedback: "Check $\\mathbf F(\\mathbf r(t))\\cdot\\mathbf r'(t)$: is the wind ever pushing against the direction of travel?", mistake: "Expects the pushes to cancel round a closed loop; the integrand is $1$, never negative", say: "Does it ever push against you?" },
          { value: -TAU, feedback: "Check the signs: going counterclockwise, does the wind push with you or against you?", mistake: "Sign slip in $\\mathbf F\\cdot\\mathbf r'$, or goes round clockwise", say: "Check the sign." },
          { value: Math.PI, feedback: "The integrand is $\\sin^2 t + \\cos^2 t$. What is that?", mistake: "Integrates $\\sin^2 t + \\cos^2 t$ as if it were $\\tfrac12$", say: "Look at the integrand again." },
        ],
      },
      onSolved: [{ type: "readout", name: "circulation", on: true }],
    },
    {
      id: "curl",
      title: "The spin inside",
      intro: "Now the spin of the wind.",
      prompt: "Compute $\\operatorname{curl}\\mathbf F$ for $\\mathbf F = \\langle -y,\\ x,\\ xz\\rangle$. Type it as <a, b, c>.",
      goal: "curl F = ⟨0, −z, 2⟩: it varies from point to point, yet its flux through any net on the hoop will come out the same.",
      hints: ["$P = -y$, $Q = x$, $R = xz$.", "The $\\mathbf j$-component is $\\frac{\\partial P}{\\partial z} - \\frac{\\partial R}{\\partial x} = 0 - z$."],
      insight: "$\\operatorname{curl}\\mathbf F = \\langle 0, -z, 2\\rangle$. On the floor it's straight up; higher up it tilts. Move the probe to see the paddle wheel follow it.",
      say: "Watch the wheel tilt as you climb.",
      result: "$\\operatorname{curl}\\mathbf F = \\langle 0, -z, 2\\rangle$: straight up on the floor, tilting higher up.",
      layers: ["field", "curve", "probe", "wheel"],
      tools: ["probe", "axis"],
      answer: {
        kind: "vector",
        vars: ["x", "y", "z"],
        target: ["0", "-z", "2"],
        misconceptions: [
          { expr: ["0", "z", "2"], feedback: "Check the sign of the middle component: $\\frac{\\partial P}{\\partial z} - \\frac{\\partial R}{\\partial x}$.", mistake: "Subtracts the wrong way round in the $\\mathbf j$-component", say: "Check the middle sign." },
          { expr: ["0", "0", "2"], feedback: "Don't forget $R = xz$: it changes with $x$.", mistake: "Treats $R = xz$ as constant in $x$, so misses $\\partial R/\\partial x = z$", say: "Something's missing in the middle." },
          { expr: ["0", "-z", "0"], feedback: "The last component is $\\frac{\\partial Q}{\\partial x} - \\frac{\\partial P}{\\partial y}$, with $P = -y$.", mistake: "Drops the sign of $P = -y$, so gets $1 - 1 = 0$ for the $\\mathbf k$-component", say: "Look at the last one again." },
        ],
      },
      onSolved: [{ type: "readout", name: "curl", on: true }],
    },
    {
      id: "orient",
      title: "Which way is up?",
      intro: "Now orient the net to match the hoop.",
      prompt:
        "A net on the hoop has to be oriented to match the hoop's direction: curl the fingers of your right hand the way the hoop goes, and your thumb points the way of the normals. Flip the normals to match.",
      goal: "Apply the right-hand rule: counterclockwise seen from above means the normals point up.",
      hints: ["Seen from above, the hoop goes counterclockwise. Curl your right hand that way: where does your thumb point?"],
      insight: "Up. The hoop going counterclockwise seen from above, and normals pointing up, agree by the right-hand rule. Stokes' theorem needs them to.",
      say: "Thumb up. Now they match.",
      result: "With the hoop counterclockwise seen from above, the net's normals point up.",
      explain:
        "Stokes' theorem needs the surface's orientation and its boundary's direction to fit together: walking along the boundary in its direction with your head pointing along the normal, the surface is on your left.",
      layers: ["field", "curve", "surface", "normals"],
      tools: ["flip"],
      answer: { kind: "scene", check: (s) => (hoopNetPointsUp(s.flipped, s.p) ? { ok: true } : { ok: false }) },
    },
    {
      id: "flux",
      title: "Spin through the flat net",
      intro: "Now add up the spin through the net.",
      prompt:
        "With the net flat ($h = 0$, the unit disk, normal $\\mathbf k$), compute the flux of the curl, $\\iint_S \\operatorname{curl}\\mathbf F\\cdot d\\mathbf S$.",
      goal: "On the disk, curl F · k = 2, so the flux is 2 × π = 2π: the same as the circulation.",
      hints: ["On the flat net, $d\\mathbf S = \\mathbf k\\,dA$. What is $\\operatorname{curl}\\mathbf F\\cdot\\mathbf k$?", "Then multiply by the disk's area."],
      insight: "$\\operatorname{curl}\\mathbf F\\cdot\\mathbf k = 2$ everywhere on the disk, so the flux is $2\\cdot\\pi = 2\\pi$, the same as the circulation round the hoop.",
      say: "Same as round the rim.",
      result: "The flux of the curl through the flat net is $2\\cdot\\pi = 2\\pi$, the same as the circulation.",
      layers: ["field", "curve", "surface", "normals"],
      tools: [],
      onEnter: [{ type: "setParam", value: 0 }],
      answer: {
        kind: "number",
        target: TAU,
        tolerance: 0.002,
        misconceptions: [
          { value: Math.PI, feedback: "That's the disk's area. The integrand is $\\operatorname{curl}\\mathbf F\\cdot\\mathbf k$.", mistake: "Finds the disk's area, leaving out $\\operatorname{curl}\\mathbf F\\cdot\\mathbf k = 2$", say: "That's just the disk." },
          { value: -TAU, feedback: "Which way do the normals point?", mistake: "Uses downward normals, against the hoop's direction", say: "Which way is up?" },
          { value: 4 * Math.PI, feedback: "Check the disk's area: radius 1.", mistake: "Uses the wrong area for the unit disk ($2\\pi$ instead of $\\pi$)", say: "Check the area." },
        ],
      },
      onSolved: [{ type: "readout", name: "flux", on: true }],
    },
    {
      id: "dome",
      title: "Any net at all",
      intro: "Last one. Predict, then check.",
      prompt:
        "Now raise the net into a dome. The curl is different up there ($\\langle 0, -z, 2\\rangle$ tilts). What happens to the flux of $\\operatorname{curl}\\mathbf F$ through it?",
      goal: "Discover Stokes' theorem: the flux of curl F through any net on the hoop (oriented to match) equals the circulation round the hoop, 2π.",
      hints: ["Drag the height and watch the flux readout.", "Compare it with the circulation readout."],
      insight: "It stays $2\\pi$, the circulation round the hoop. Stokes' theorem: $\\iint_S \\operatorname{curl}\\mathbf F\\cdot d\\mathbf S = \\oint_C \\mathbf F\\cdot d\\mathbf r$ for every surface $S$ with edge $C$. Only the edge matters.",
      say: "Only the edge matters.",
      result: "The flux of the curl through every net on the hoop is $2\\pi$: Stokes' theorem.",
      explain:
        "Stokes' theorem: if $S$ is an oriented piecewise-smooth surface bounded by a simple closed curve $C$ with the matching (positive) orientation, then $\\oint_C \\mathbf F\\cdot d\\mathbf r = \\iint_S \\operatorname{curl}\\mathbf F\\cdot d\\mathbf S$.\n\n" +
        "Why: cut $S$ into tiny patches. The circulation round each patch is about $(\\operatorname{curl}\\mathbf F\\cdot\\mathbf n)\\,\\Delta S$. Adding them up, each inside edge is walked twice in opposite directions and cancels, leaving only the outer edge.",
      layers: ["field", "curve", "surface", "normals"],
      tools: ["param"],
      onEnter: [{ type: "readout", name: "flux", on: true }, { type: "readout", name: "circulation", on: true }, { type: "readout", name: "param", on: true }],
      answer: {
        kind: "choice",
        correct: "same",
        options: [
          { id: "same", label: "It stays $2\\pi$" },
          {
            id: "grows",
            label: "It grows with the net's area",
            feedback: "Drag the height and watch the flux readout.",
            mistake: "Thinks a bigger surface catches more curl; misses that only the edge matters",
            say: "Watch the readout as you drag.",
          },
          {
            id: "shrinks",
            label: "It shrinks as the curl tilts away",
            feedback: "The curl does tilt up there. Drag the height and watch the flux, though.",
            mistake: "Tracks the tilt of the curl but not the larger, tilted net that makes up for it",
            say: "Try it and watch the flux.",
          },
        ],
      },
    },
  ],
};

import type { LessonOfKind } from "../lesson.ts";

/** The size of the whirlpool's core: the field is (−y, x)/(x² + y² + CORE). */
const CORE = 0.0025;

export const whirlpoolCore: LessonOfKind<"field"> = {
  id: "whirlpool-core",
  title: "Where does a whirlpool keep its twist?",
  topic: "Green's theorem",
  section: "16.4",
  hook: "A whirlpool spins round its plughole. Where is its twist really kept?",
  audience:
    "a talented high-school student: confident with single-variable calculus (including the quotient rule), but partial derivatives, vector fields and line integrals are probably new",
  intro: "A whirlpool. Let's find where its twist is.",
  reflect: {
    prompt: "Before you go: in your own words, how can the curl be almost zero everywhere, yet a walk round the whirlpool collects $2\\pi$?",
    say: "One last thing, in your own words.",
  },
  outro:
    "That's the whole problem: away from its core the whirlpool has no curl, yet $\\oint_C \\mathbf F \\cdot d\\mathbf r \\approx 2\\pi$ round every circle about the centre, because all of its twist is packed into the core.",
  recap: [
    "Tell a flow that goes round from one that twists: wheels carried round a whirlpool needn't turn.",
    "Compute a partial derivative with the quotient rule.",
    "Use Green's theorem to locate twist: the circulation shows how much curl a loop encloses, wherever it is.",
    "Explain why Green's theorem needs the field defined everywhere inside the loop.",
  ],
  problem:
    "Water swirls round a plughole, faster near the middle: $\\mathbf F = \\dfrac{(-y,\\ x)}{x^2 + y^2 + 0.0025}$. Find its circulation counter-clockwise round the unit circle $C$, and find where its twist is.",
  scene: {
    kind: "field",
    field: {
      P: (x, y) => -y / (x * x + y * y + CORE),
      Q: (x, y) => x / (x * x + y * y + CORE),
      tex: "\\dfrac{(-y,\\ x)}{x^2 + y^2 + 0.0025}",
    },
    surface: "the needle",
    region: { radius: 1, radiusRange: [0.4, 2] },
    heightScale: 0.0025,
    extent: 2.5,
  },
  steps: [
    {
      id: "spin",
      title: "Where does it spin?",
      predict: {
        prompt:
          "The water whirls round the centre, faster and faster as it gets closer. Drop tiny paddle wheels in it, one halfway to the circle and one outside it. Which spins faster?",
        say: "Quick guess first.",
        options: [
          { id: "in", label: "The one halfway in", reveal: "You guessed the inner one, but neither wheel turns, near enough." },
          { id: "out", label: "The one outside", reveal: "Neither wheel turns, near enough: not the outer one either." },
          { id: "same", label: "They spin at the same rate", reveal: "The same rate, yes: zero, near enough. Neither turns." },
        ],
      },
      intro: "Let's test it.",
      prompt: "Now test your guess. Drop one wheel about halfway from the centre to the circle, and another outside the circle.",
      goal: "See that wheels away from the centre barely turn, even though the water carries them round fast: the whirlpool goes round without twisting there.",
      hints: [
        "One wheel about 0.5 from the centre, one well outside the circle.",
        "A wheel turns when the water pushes harder on one side than the other. The inner side is closer to the centre, but it also has less far to go round.",
      ],
      insight:
        "Neither wheel turns, near enough. The water carries each wheel round the centre, but like a seat on a Ferris wheel it stays facing the same way. Going round isn't the same as twisting.",
      say: "Carried round, not turning.",
      result: "Wheels away from the centre are carried round but barely turn.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$", arrows: "$\\mathbf F$" },
      onEnter: [{ type: "camera", view: "top" }],
      answer: {
        kind: "scene",
        check: (s) =>
          s.probes.some((p) => Math.hypot(p.x, p.y) > 0.4 && Math.hypot(p.x, p.y) < 0.8) && s.probes.some((p) => Math.hypot(p.x, p.y) > 1.1)
            ? { ok: true }
            : { ok: false },
      },
    },
    {
      id: "curl",
      title: "Measure the twist",
      intro: "Let's check it with the formula.",
      prompt:
        "The twist is the curl, $\\dfrac{\\partial Q}{\\partial x} - \\dfrac{\\partial P}{\\partial y}$, where $\\mathbf F = (P, Q)$. Away from the centre the $0.0025$ is tiny next to $x^2 + y^2$, so $Q \\approx \\dfrac{x}{x^2 + y^2}$. Find $\\dfrac{\\partial Q}{\\partial x}$: differentiate in $x$ with the quotient rule, holding $y$ fixed.",
      goal: "Compute ∂Q/∂x = (y² − x²)/(x² + y²)² with the quotient rule, then see that ∂P/∂y is the same, so the curl is 0 away from the centre.",
      hints: [
        "The quotient rule: the derivative of $\\dfrac{u}{v}$ is $\\dfrac{u'v - uv'}{v^2}$. Here $u = x$ and $v = x^2 + y^2$.",
        "$u' = 1$ and $v' = 2x$, so the top is $(x^2 + y^2) - x \\cdot 2x$.",
      ],
      insight:
        "$\\dfrac{\\partial Q}{\\partial x} = \\dfrac{y^2 - x^2}{(x^2 + y^2)^2}$, and $\\dfrac{\\partial P}{\\partial y}$ for $P = \\dfrac{-y}{x^2 + y^2}$ comes out exactly the same. So the curl, their difference, is 0 everywhere away from the centre.",
      say: "They cancel. No twist.",
      result: "Away from the centre, $\\partial Q/\\partial x = \\partial P/\\partial y$, so the curl is $0$.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$" },
      answer: {
        kind: "expression",
        vars: ["x", "y"],
        target: "(y^2 - x^2)/(x^2 + y^2)^2",
        misconceptions: [
          { expr: "(x^2 - y^2)/(x^2 + y^2)^2", feedback: "Check the order in the quotient rule: it's $u'v - uv'$, not $uv' - u'v$.", mistake: "Quotient rule with the top subtracted in the wrong order", say: "Watch the order on top." },
          { expr: "1/(x^2 + y^2)", feedback: "The bottom depends on $x$ too, so it has to be differentiated: use the quotient rule.", mistake: "Treats the denominator as a constant", say: "The bottom has an x in it." },
          { expr: "(y^2 - x^2)/(x^2 + y^2)", feedback: "Nearly: in the quotient rule the bottom is squared.", mistake: "Forgets to square the denominator in the quotient rule", say: "Nearly. Check the bottom." },
        ],
      },
    },
    {
      id: "walk",
      title: "Walk round",
      predict: {
        prompt:
          "If the curl is zero, Green's theorem says the circulation is the volume under a flat surface: zero. Now walk once round $C$ and add up the push directly. What will the walk give?",
        say: "Trust the formula?",
        options: [
          { id: "zero", label: "About 0", reveal: "You trusted the curl, but the walk gives about $2\\pi$, not 0." },
          { id: "pos", label: "Clearly more than 0", reveal: "You called it: about $2\\pi$. The water pushes you along the whole way." },
          { id: "neg", label: "Clearly less than 0", reveal: "More than 0, not less: the water goes your way all round." },
        ],
      },
      intro: "Walk it and see.",
      prompt: "Press Walk round C and watch the running total.",
      goal: "See the walk give about 2π, not 0: on C the field points along the path with strength about 1 all the way round, which seems to contradict the zero curl.",
      hints: ["Press Walk round C under the scene and let the walker get all the way round."],
      insight:
        "The walk gives $6.268$, about $2\\pi$. On $C$ the water points along your path with strength about 1 all the way round, so the total is about the circumference. But the curl is zero... so where is the twist?",
      say: "Not zero! So where's the twist?",
      result: "Walking round $C$ gives $\\oint_C \\mathbf F \\cdot d\\mathbf r \\approx 2\\pi$, not $0$.",
      layers: ["arrows", "region", "boundary", "walker"],
      tools: ["walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "circulation", on: true },
        { type: "highlight", target: "boundary" },
      ],
      answer: {
        kind: "scene",
        check: (s) => (s.walk.laps >= 1 ? { ok: true } : { ok: false }),
      },
    },
    {
      id: "core",
      title: "Find the twist",
      intro: "Go looking for it.",
      prompt:
        "Green's theorem doesn't break here: some curl inside $C$ must add up to $6.268$. We left out the $0.0025$, and it only matters very close to the centre. Drop a wheel right at the centre.",
      goal: "Find the twist: a wheel at the centre whirls. All the curl is packed into a tiny core, a tall thin needle whose volume equals the circulation.",
      hints: [
        "Click as close to the very centre as you can. Looking from the top helps.",
        "The wheel has to be within about 0.08 of the centre.",
      ],
      insight:
        "That wheel whirls. All the twist is packed into a tiny core at the centre: drawn as height, the curl is a tall thin needle. Its volume is $6.268$, exactly the walk's total.",
      say: "There it is. A needle.",
      result: "All the whirlpool's curl sits in a tiny core: a needle whose volume is the circulation.",
      layers: ["arrows", "region", "boundary", "wheels"],
      tools: ["probe"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "camera", view: "top" },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "scene",
        check: (s) => (s.probes.some((p) => Math.hypot(p.x, p.y) < 0.08) ? { ok: true } : { ok: false }),
      },
      onSolved: [
        { type: "showLayer", layer: "solid", on: true },
        { type: "camera", view: "side" },
        { type: "readout", name: "volume", on: true },
        { type: "label", on: "solid", text: "$\\operatorname{curl} \\mathbf F = 800$ at the centre" },
      ],
    },
    {
      id: "shrink",
      title: "A smaller circle",
      predict: {
        prompt: "Shrink $C$ to radius 0.5. What happens to the circulation?",
        say: "Predict first.",
        options: [
          { id: "quarter", label: "4 times smaller", reveal: "The area is 4 times smaller, but the needle is still all inside, so the circulation hardly changes." },
          { id: "half", label: "2 times smaller", reveal: "The circle is shorter, but the water on it is faster, and the needle is still all inside: it hardly changes." },
          { id: "same", label: "About the same", reveal: "You called it: the smaller circle still holds the whole needle." },
        ],
      },
      intro: "Work it out, then check.",
      prompt: "Roughly what is the circulation round a circle of radius 0.5? Work it out, then drag the radius and walk to check.",
      goal: "Reason that any circle round the core encloses (almost) all of the needle, so the circulation stays about 2π: strength about 1/R times circumference 2πR.",
      hints: [
        "Which part of the curl surface does the smaller circle still enclose?",
        "On a circle of radius $R$ the water points along your path with strength about $\\tfrac{1}{R}$. Multiply by the circumference.",
      ],
      insight:
        "It's still about $2\\pi$ ($6.22$). The circle is half as long, but the water on it is twice as fast, and either way it still encloses the whole needle. Every circle round the core gets the same circulation.",
      say: "Still two pi.",
      result: "Every circle round the core has circulation about $2\\pi$, whatever its size.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$", solid: "$\\operatorname{curl} \\mathbf F$" },
      onEnter: [
        { type: "camera", view: "default" },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "number",
        target: 2 * Math.PI,
        tolerance: 0.02,
        misconceptions: [
          { value: Math.PI, feedback: "The circle is half as long, but the water on it moves twice as fast.", mistake: "Scales the circumference but not the field strength", say: "Faster water, though." },
          { value: Math.PI / 2, feedback: "That scales with the area. But the twist isn't spread over the disk: it's all in the core.", mistake: "Treats the curl as spread evenly, scaling with area", say: "Where is the twist?" },
          { value: 4 * Math.PI, feedback: "The water is twice as fast, but the circle is also half as long.", mistake: "Scales the field strength but not the circumference", say: "Shorter circle, though." },
        ],
      },
      onSolved: [
        { type: "setRadius", value: 0.5 },
        { type: "readout", name: "volume", on: true },
      ],
    },
    {
      id: "perfect",
      title: "The perfect whirlpool",
      intro: "Last one: shrink the core away.",
      prompt:
        "Now picture the perfect whirlpool, $\\mathbf F = \\dfrac{(-y,\\ x)}{x^2 + y^2}$, with no $0.0025$: its core shrinks to the single point at the centre, where $\\mathbf F$ isn't even defined. What is its circulation round $C$?",
      goal: "Transfer: the walk round C still gives exactly 2π (the field on C is unchanged in form), but the curl is 0 everywhere it's defined; Green's theorem can't be used because F isn't defined at the centre, inside C.",
      hints: [
        "The walk only uses the field on $C$. What is the strength of $\\dfrac{(-y,\\ x)}{x^2 + y^2}$ on the unit circle?",
        "On the unit circle it points along your path with strength exactly 1.",
      ],
      insight:
        "Exactly $2\\pi$, even though the curl is 0 at every point where it's defined. All the twist sits at a single point, the centre, where the field isn't defined, so Green's theorem can't be used there: it needs the field defined and smooth everywhere inside $C$.",
      say: "Two pi, from a single point.",
      result: "The perfect whirlpool has circulation $2\\pi$ but zero curl wherever it's defined: Green's theorem needs $\\mathbf F$ defined everywhere inside $C$.",
      layers: ["arrows", "region", "boundary", "solid", "walker"],
      tools: ["radius", "walk"],
      labels: { boundary: "$C$" },
      onEnter: [
        { type: "readout", name: "volume", on: true },
        { type: "readout", name: "circulation", on: true },
      ],
      answer: {
        kind: "choice",
        correct: "same",
        options: [
          { id: "same", label: "Exactly 2π" },
          {
            id: "zero",
            label: "0, since the curl is 0",
            feedback: "The walk only uses the field on $C$, and there it still points along your path with strength 1. The zero curl can't be used: Green's theorem needs the field defined everywhere inside $C$.",
            mistake: "Applies Green's theorem where the field isn't defined inside $C$",
            say: "The walk says otherwise.",
          },
          {
            id: "infinite",
            label: "Infinite",
            feedback: "The field blows up at the centre, but you never walk there: on $C$ it has strength exactly 1.",
            mistake: "Thinks the singularity makes the circulation infinite",
            say: "You never walk through the centre.",
          },
          {
            id: "radius",
            label: "It depends on the radius",
            feedback: "Shorter circles have faster water: strength $\\tfrac{1}{R}$ times circumference $2\\pi R$ is always $2\\pi$.",
            mistake: "Doesn't see that strength and circumference cancel",
            say: "Try the strength times the length.",
          },
        ],
      },
    },
  ],
};

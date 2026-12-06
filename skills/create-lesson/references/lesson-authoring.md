# Interactive lesson authoring

## Brief format

- **Question and opening scene.** State what the learner is trying to figure out, what they see first, and what the key marks mean in plain language.
- **Steps.** Give each step a stable ID, a short title, one prompt, and the expected evidence of understanding. Include equivalent answers or the required ideas for an explanation, plus a targeted follow-up for a likely misconception. For a transformation, include the starting expression, the result, and the rule or reason that connects them. For a conceptual step, use a short explanation as the reveal. Add notation once the learner has something concrete to connect it to.
- **Transfer.** Change one condition and ask the learner to predict what will happen before they try it. Explain the result in terms of the idea they just learned.
- **Dashboard handoff.** Identify the scene, controls, and checks the app can already provide. For any missing capability, name the object, input, state change, and visual response needed to support it.

## Session and panel behavior

1. Open with “What concept would you like to learn?” Use the answer to run the lesson-authoring workflow, then use the dashboard skill to compose the scene from the brief. The first step frames the learning problem before asking for a calculation.
2. On desktop, show the visualization next to a right-hand panel of expandable step sections. On narrow screens, stack the visualization above the panel. Open the current section with the learner prompt and any given equation. Keep later solutions concealed. Let the learner expand completed sections to revisit each equation and why it changed.
3. Check the response against the current step’s ground truth. Use the existing checker for choices, numbers, expressions, and observable scene actions. For a prose response, compare it with the authored required ideas. If the answer is partial, acknowledge the correct part and probe for the missing piece. If it reflects a misconception, explain what to reconsider and invite a retry. If the meaning is unclear, ask one clarifying question before grading it. Keep the learner on the current step until the required understanding is demonstrated.
4. On success, reveal the result and reasoning in the current section and apply its scene update. Let the learner advance to open the next prompt. Use the same step ID to connect the prompt, check, reveal, and scene behavior.

## First encounter with Green’s theorem

For “How would I first approach Green’s theorem?”, start with a top view of a circle and a few flow arrows. Say, “Suppose you walk once around this circle. The flow sometimes pushes you along your path. We want to add up those pushes around the loop. Green’s theorem gives us another way to find that total using what happens inside the circle.”

| Step | Ask the learner | Ground truth and feedback | Reveal after success |
| --- | --- | --- | --- |
| Identify the quantity | “Are we trying to add up the flow along the circle, or find the area of the disk?” | The target is the total along the boundary, called circulation. If the learner says “inside,” ask “Where are you walking when the flow pushes you along?” | Show the highlighted boundary and the target $\oint_C \mathbf F\cdot d\mathbf r$. |
| Identify the shortcut | “Which local quantity could we add up inside the circle to get that same total?” | The local twist of the flow, or scalar curl. Accept “how much the wheels turn” when it clearly means local twist across the disk. If the learner says “speed,” ask what a paddle wheel tells them about turning. | Show $\oint_C P\,dx+Q\,dy=\iint_D (\partial Q/\partial x-\partial P/\partial y)\,dA$ for counterclockwise traversal. Reveal the interior curl view. |
| Compute the curl | “For $P=-y^3$ and $Q=x^3$, which expression gives the local twist?” | $3x^2+3y^2$, including equivalent expressions in $x,y$. If the learner subtracts $3y^2$, ask for the sign of $\partial P/\partial y$. | Show how $\partial Q/\partial x-\partial P/\partial y$ becomes $3x^2+3y^2$, and connect it to the height plot. |

Continue with separate steps for setting up the disk integral and evaluating it. Each section reveals only its own transformation and reason.

## Worked example: cubic swirl

**Opening question**

> How can we figure out how strongly the flow pushes you along as you walk once around this circle?

Start with a top view. Each arrow points with the flow, and longer arrows mean stronger flow. The circle is the path you’ll walk and outlines the region you’ll use to work out the total.

1. **Compare local twist.** Predict which wheel will turn faster, one near the center or one just inside the rim. Drop both and compare them. The flow pushes differently on opposite sides of each wheel, making it turn. The rim wheel spins faster because the flow twists more strongly there. That local twist is called *curl*. A wheel beyond the rim can spin even faster because curl grows with distance from the center. Only the points enclosed by the chosen circle contribute to the interior total. A useful first hint is “Try one wheel close to the center and one just inside the rim.”
2. **Add up the twist inside.** Show the same curl values as a height plot over the disk, with displayed height proportional to curl. Taller means more local twist. Use the rings to compare a slice near the center with one near the rim, then ask how each slice contributes. The expected explanation is that each contribution depends on both curl and the area it covers. Adding curl times small pieces of area gives the interior total. For this field, $\mathbf F=(-y^3,x^3)$, the curl is $3(x^2+y^2)$.
3. **Walk the boundary.** Press **Walk round C** and watch the running total. At each step, the total adds the component of the flow along the direction of travel, multiplied by the distance traveled. After one counterclockwise lap, compare the final readouts. At unit radius both totals are $3\pi/2$. Green’s theorem links them because the contributions along shared edges of small interior patches cancel in pairs, leaving the outer boundary.
4. **Predict before changing the radius.** Ask what happens to the total when the circle doubles in radius. Let the learner try it after predicting. The disk area grows by a factor of four, and the curl at each corresponding point also grows by four, so the total grows by sixteen.

## Dashboard handoff

The app currently loads the [TypeScript cubic swirl lesson](../../../shared/lessons/cubic-swirl.ts). The [lesson types](../../../shared/lesson.ts) define the supported layers, tools, actions, and deterministic answer checks. The [Three.js scene](../../../client/src/scene.ts) implements a planar vector field with a circular region, curl probes and a height plot, rings, and a boundary walk. A Markdown brief is an authoring handoff. A runnable lesson uses the TypeScript contract. The JSON and Markdown example files are placeholders.

For cubic swirl, the relevant capabilities are the `top` camera and `probe` tool for comparing wheels, the `solid` and `rings` layers with the `rings` tool for summing curl, the `walk` tool with the `volume` and `circulation` readouts for comparing the integrals, and the `radius` tool for testing the prediction. Use a choice or expression check for a mathematical claim and a scene check for observable actions such as completing a lap. Give every misconception (and every wrong choice) a `mistake`: what it says about the learner in a teacher's words, such as "Leaves out the $r$ in $dA$". The teacher dashboard ranks and names mistakes with it. Give it a `say` too: a few spoken words to go with the feedback ("That's half of it."). The voice never reads written text aloud, so every step needs a short spoken `intro` and `say` (said as it is solved). Where a step's result can be guessed, open it with a `predict`: a guess the step then answers, with a `reveal` for each option. Every step also needs a `result`: one line saying what it established ("The curl is $3r^2$"). It goes onto the learner's board when the step is solved, so it must read on its own, out of context.

For gradient descent, a brief might ask “Why can a step that is too large make you move farther from the minimum?” The renderer would need a scalar function plot with an iterate marker and a step-size control. Each click on Step would advance the marker using the selected step size and show the new position and loss.

The [client entrypoint](../../../client/src/main.ts) imports cubic swirl directly and adds a cubic-swirl-specific final answer. The live contract supports choice, expression, number, and scene checks. Concept intake, the expandable equation panel, lesson selection, and prose checks against an authored rubric are dashboard implementation work.

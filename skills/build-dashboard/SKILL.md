---
name: build-dashboard
description: Implement requested dashboard changes or hand off a lesson brief to the dashboard by mapping its scene, interactions, and checks to the existing renderer.
---

# Build the dashboard

Read the [dashboard handoff reference](../create-lesson/references/lesson-authoring.md#dashboard-handoff) for the live lesson contract, renderer, and current integration limits.

For each step in a lesson brief, identify the scene layers the learner must see, the tool they will use, any entry or solved actions, and the answer check. Verify that the enabled controls can produce the observation in the prompt. Keep answer checks deterministic in the lesson and shared answer code.

For the interactive session, start with a concept prompt, use `create-lesson` to author the brief, then compose the initial visualization and its step-by-step changes from the brief. Put the visualization beside the right-hand lesson panel on desktop. Use expandable sections for the steps and their equations. The active step opens with its prompt and starting expression. Reveal the transformation and its reason once the learner demonstrates the step; keep completed sections available for review. See the [session and panel behavior](../create-lesson/references/lesson-authoring.md#session-and-panel-behavior) for response handling and small screens.

If a topic needs new renderer support, describe the smallest reusable capability that would make the interaction possible. Specify the scene object, the learner input, the state change, and the expected visual response. Implement shared components or multi-lesson wiring when the dashboard task calls for them. Put renderer and controls in `client/src/` and keep lesson-specific math, prompts, and ground truth in `shared/lessons/`.

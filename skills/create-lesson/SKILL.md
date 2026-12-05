---
name: create-lesson
description: Turn a learner’s topic or problem into a new interactive mathematics or physics lesson brief. Use when the learner wants to explore a concept or start a new lesson.
---

# Create a lesson

Use the topic collected at session start. If this skill is invoked directly and the learner has named no topic, ask “What concept would you like to learn?” If the topic is broad, offer two or three concrete questions they could explore and let them choose. Treat a request such as “How would I first approach Green’s theorem?” as a request for a first encounter with a representative problem.

Write a Markdown lesson brief using the [authoring reference](references/lesson-authoring.md). Start by clarifying what problem the concept helps solve. Then write atomic steps, each with one learner prompt and one checkable claim or action. Give each equation transformation its own step when it requires a new idea. Supply the starting equation, the result to reveal, and the reason the transformation is valid.

Author the ground truth for each step before the session begins. Include acceptable equivalent answers, likely misconceptions with a targeted follow-up, and a reveal to show after mastery. Use the existing deterministic checks for supported answer types. For an open-ended explanation, specify the ideas an answer must contain so feedback can respond to the learner’s meaning. Pass the completed brief to `build-dashboard` for visualization composition.

Check the proposed scene against the renderer capabilities in the reference. Map supported interactions to the existing layers, tools, actions, and answer checks. If the renderer is missing a capability, finish the learner-facing brief and state the specific scene object, input, and visual response the app would need. A request for a lesson brief is complete when the brief is ready to hand off.

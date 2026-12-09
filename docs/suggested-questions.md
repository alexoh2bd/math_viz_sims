# Suggested questions ("You could ask")

A learner who doesn't know what to ask gets two or three questions they *could*
ask, written in their own voice by a cheap model. A click sends one as if they
had typed it. The tutor itself is unchanged.

## UX

- **Where:** a row above the composer, labelled *You could ask*. Each question
  looks like a learner bubble that hasn't been sent yet: right-aligned, with the
  same corner, and dashed instead of filled. Hovering one fills it in, so it
  reads as "your next message".
- **When it refreshes** (each is a `moment` sent to the server):
  | moment   | trigger                                                     | what to offer                                        |
  |----------|-------------------------------------------------------------|------------------------------------------------------|
  | `start`  | entering a step, or after the step's guess                  | what a symbol means, what the picture shows, where to begin |
  | `reply`  | a tutor reply finishes                                      | follow-ups to that reply; if it ended on a question, help answering it |
  | `stuck`  | 2+ wrong answers, or the tutor's idle/fidget nudge          | a smaller next step or the missing idea, never the answer |
  | `solved` | the step is solved (not the last one)                       | why, what-if, real world; not the next step's question |
- **When it hides:** as soon as the learner sends anything or does something in
  the scene, while a tutor turn is streaming, while the learner is typing (it
  comes back if they clear the field), during a guess, and during the closing
  reflection. Late answers from the server are dropped if the moment has passed.
- **Click:** sends the text through the normal `send()` path. Focus stays in the
  composer. Logged as `ask_suggested` with the kind and the source
  (`model` or `authored`), so teachers' replays show it and we can measure use.
- **Hover:** if the question names a scene target (`about`), that thing pulses
  in the scene, so the learner can see what the question is about.
- **No repeats:** the client sends everything already offered on this step
  (`asked`), and the server drops repeats.

## Backend

`POST /api/suggest` → `{ questions: [{ text, kind, about? }], source }`, in `server/suggest.ts`.

1. **Input:** lesson id, step, solved steps, the scene as text, the chat
   history, the moment, and what has already been offered. Validated, with
   400 on a bad request.
2. **Prompt:** the system prompt sets the register (the student's voice, ≤90
   chars, mixed kinds), the steer for the moment, the spoiler rule while the step
   is unsolved, the valid `about` targets from the scene spec, and up to 3 of
   the step's authored `asks` as examples. The user prompt holds the problem,
   the step and its goal, whether it is solved (and, if so, the next step to
   steer away from), the scene, and the last 6 chat lines.
3. **Model:** one non-streaming JSON call to OpenRouter
   (`createOpenRouterQuestions`), with reasoning off, `max_tokens` 260,
   temperature 0.8, latency-sorted providers. It defaults to the tutor's own
   cheap model; set `QUESTIONS_MODEL` to swap it. The call has a hard limit of 4 s.
4. **Clean-up (`clean`)** before anything is shown:
   - parse the JSON, even when it is wrapped in prose or a code fence;
   - reject unclosed `$…$`, and questions under 6 or over 110 characters;
   - normalise the trailing `?`;
   - drop repeats and anything already offered;
   - drop unknown kinds and targets;
   - **spoiler filter (`givesAway`)**: while the step is unsolved, drop a question
     that contains the answer (a number at 2 or 3 decimal places, or 2π/π; an
     expression; a vector; the label of the correct choice);
   - keep at most 3.
5. **Fallback:** if the model is missing, slow, failing, or leaves fewer than 2
   usable questions, return the step's authored `asks` (new optional field on
   `Step`), minus any already offered. With neither, return `source: "none"` and
   no row is shown.
6. **Cache:** an in-memory LRU of 500 entries. The key is the lesson, step,
   moment, whether the step is solved, the last 4 chat lines, and what was asked.
   This makes repeated `start` and `solved` moments free.

### Measured (live, stokes-hoop)

- Latency is 0.65–1.1 s per call. The row appears while the tutor's voice is
  still speaking the reply, so it never blocks.
- Each call is about 1.5k input and 150 output tokens. At $0.02/M in and $0.20/M
  out, that is about **$0.00006 per call**, or about 6¢ per thousand learner turns.

### Next steps worth trying

- **Prefetch:** start the `reply` request when the tutor's text finishes
  streaming, not when the turn closes.
- **Learn from clicks:** compare `ask_suggested` with `ask` per kind and moment.
  Promote frequently clicked model questions to authored `asks`.
- **Teacher view:** show which suggested questions a class clicked on each step,
  as a signal of where they are confused.
- **Voice:** let the learner say "the second one" to send the second question.

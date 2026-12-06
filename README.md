# math_viz_sims
Interactive 3D math lessons with an AI tutor.

## Setup

Needs Node 22.13 or newer (`.nvmrc` pins 24).

```bash
npm install
cp .env.example .env   # then add ANTHROPIC_API_KEY
npm run dev
```

`npm run dev` starts the API server on port 8811 and the Vite client on http://localhost:5173, which proxies `/api` to the server. Sessions are stored in SQLite at `data/sessions.db`.

- `client/`: browser app (three.js)
- `server/`: Hono API and the SQLite session log
- `npm run typecheck`, `npm run build`, `npm start`

## Tutor model: DeepSeek or ChatGPT

The switch in the chat header picks the tutor's model for the next reply, and the pick sticks:

- **DeepSeek** (default): DeepSeek flash on OpenRouter, with `OPENROUTER_API_KEY`.
- **ChatGPT**: your own ChatGPT plan, through OpenAI's [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source). No API key needed; picking it the first time takes you through sign-in.

### Sign in with ChatGPT

1. `npm run dev`, open http://localhost:5173 and pick **ChatGPT** in the chat header.
2. Sign in on auth.openai.com, name the app and allow it to use your ChatGPT plan. OpenAI redirects to `http://127.0.0.1:1455/auth/callback`, a listener the server runs only during sign-in (any free port if 1455 is busy). Then you're back on the home page (`APP_URL`, default http://localhost:5173/).
3. ChatGPT is then picked. Per-app usage limits are set at chatgpt.com/settings/usage.

The first sign-in registers this install with OpenAI and gets its own client id; later sign-ins reuse it. Credentials go to `data/chatgpt-auth.json` (git-ignored, mode 600; `CHATGPT_AUTH_PATH` to move it). Access tokens refresh automatically. `POST /api/chatgpt/logout` revokes the refresh token and keeps the registration.

Sign-in has to run on the machine the browser is on, because the callback goes to 127.0.0.1. OpenAI offers this flow without approval to open-source and locally hosted apps; a hosted or paid deployment needs OpenAI's interest form.

Routes: `GET /api/chatgpt/login` (`?consent=1` asks again for plan usage after a decline), `GET /api/chatgpt/status`, `GET /api/chatgpt/models`, `POST /api/chatgpt/logout`.

### How the tutor uses it

`server/index.ts` gives the tutor (`server/tutor.ts`) both models, `server/openrouter.ts` and `server/chatgpt-model.ts`; each turn names the one to use (`provider` in the request). Both take chat-completions messages and tools and stream text back. On ChatGPT, requests go to `https://api.openai.com/v1/responses`; the default model is `gpt-6-luna` at reasoning effort `low`, and `GET /api/chatgpt/models` lists what the signed-in account can use.

Failures throw `ChatGptPlanError` with OpenAI's `code`. On `subscription_sharing_usage_limit_exceeded`, pause and point the learner to chatgpt.com/settings/usage; plan errors never fall back to another billing path on their own.

## The tutor at the board

The tutor talks and writes at once, like a teacher at the board. Each reply has a `SAY:` part and a `WRITE:` part, and sometimes `NOTE:` lines for the board (`shared/reply.ts`):

- The voice speaks only SAY: a few words that react and steer ("That's half of it."). It never reads the chat out.
- The chat shows WRITE: the explanation and the question, complete without the voice.
- The lesson's own lines follow the same rule. Each step, guess and known mistake has a short `say`/`intro` for the voice.

The tutor also points at the scene while it talks. It writes a cue right after the words it illustrates, like `Look at this arrow [[vector 0.8 0]].`:

- The server (`shared/cues.ts`) takes each cue out of the streamed text, checks it against the lesson, and sends it on in its place.
- The page hands each cue to the voice with the sentence it was written in. The mark appears when playback reaches that spot, or at once when muted.
- Marks are the tutor's ink, in its own blue. They include rings, the field's arrow at a point, sketched arrows, traces along C, labels and demonstration wheels.
- The tutor can also highlight things, turn the camera, show or hide layers, and glide the radius.
- Ink fades when the learner acts or the tutor speaks again.
- `CUE_GUIDE` lists every cue and is what the tutor is taught. Hands-on tasks remain a tool call (`ask_in_scene`).

## The board

Beside the scene, on the right, is the learner's board (`client/src/board.ts`), so they never have to scroll the chat to find their place:

- **Problem:** the lesson's problem, there from the start.
- **What we know:** each step's `result` (one line in the lesson), added when the step is solved. A finished step's working folds away under its result.
- **Working:** the learner's own numbered lines for the step they are on, plus the tutor's notes in its blue. A reply may end with `NOTE:` lines, which go to the board, at most two a turn. Either kind can be removed.

The tutor sees the board with every turn. The chat and the board can each be dragged wider or narrower, or shut (`client/src/panes.ts`). A shut column comes back from a tab at the scene's edge. On a phone the board opens over the chat. Board lines show in the teacher's replay.

## Guess, then see

A step can open with a guess (`predict` in the lesson). The tools that would answer it stay hidden until the guess is made, and a guess is never marked wrong. Once the step is solved, the reveal for that guess sits beside the insight.

The right-answer moment comes in order: a chime (`client/src/sounds.ts`, made in code) and the scene's change together, then the words a beat later. The lesson ends with an own-words question and a recap of what the learner can now do. One button mutes the voice and the sounds.

## Teachers and students

- `/`: home. Sign in, then students see the lessons their classes assign (with their progress) and teachers go to the dashboard. A join link is `/?join=CODE`.
- `/lesson.html?id=<lesson>`: a lesson. Signed-in students pick up at the first step they haven't solved and finish back at their lessons; anyone can also try it signed out.
- `/teacher.html`: teachers sign up, create classes, assign lessons and share a join code. For each class and lesson: every student × step (solved / in progress, wrong answers, hints, time), the class's wrong answers grouped by the misconception feedback they got, and any student's conversation replayed from the log.
- Accounts are email + password (scrypt), with an httpOnly session cookie. Everything lives in the same SQLite file (`server/db.ts`). The report is computed from the event log in `shared/report.ts`.

To see the dashboard with data, seed a demo class (run once per database), then sign in at `/` as `teacher@demo.test` / `demo-password`:

```bash
node --import tsx server/seed.ts
```

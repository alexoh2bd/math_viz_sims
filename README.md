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

## Tutor model: ChatGPT or OpenRouter

`TUTOR_PROVIDER` in `.env` picks the tutor's model:

- `TUTOR_PROVIDER=chatgpt`: the learner's own ChatGPT plan, through OpenAI's [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source). No API key needed.
- anything else, or unset: OpenRouter with `OPENROUTER_API_KEY`.

`GET /api/chatgpt/status` reports the active provider (`tutorProvider()` in `server/chatgpt-routes.ts`).

### Sign in with ChatGPT

1. `npm run dev`, open http://localhost:5173 and click **Continue with ChatGPT** in the lesson header.
2. Sign in on auth.openai.com, name the app and allow it to use your ChatGPT plan. OpenAI redirects to `http://127.0.0.1:1455/auth/callback`, a listener the server runs only during sign-in (any free port if 1455 is busy). Then you're back in the app (`APP_URL`, default http://localhost:5173/).
3. The header then shows **Using ChatGPT plan** with a **Manage usage** link (chatgpt.com/settings/usage, where per-app limits are set).

The first sign-in registers this install with OpenAI and gets its own client id; later sign-ins reuse it. Credentials go to `data/chatgpt-auth.json` (git-ignored, mode 600; `CHATGPT_AUTH_PATH` to move it). Access tokens refresh automatically. **Sign out** revokes the refresh token and keeps the registration.

Sign-in has to run on the machine the browser is on, because the callback goes to 127.0.0.1. OpenAI offers this flow without approval to open-source and locally hosted apps; a hosted or paid deployment needs OpenAI's interest form.

Routes: `GET /api/chatgpt/login` (`?consent=1` asks again for plan usage after a decline), `GET /api/chatgpt/status`, `GET /api/chatgpt/models`, `POST /api/chatgpt/logout`.

### How the tutor uses it

`server/index.ts` gives the tutor (`server/tutor.ts`) one `TutorModel`: `server/chatgpt-model.ts` for `TUTOR_PROVIDER=chatgpt`, otherwise `server/openrouter.ts`. Both take chat-completions messages and tools and stream text back. On ChatGPT, requests go to `https://api.openai.com/v1/responses`; the default model is `gpt-6-luna` at reasoning effort `low`, and `GET /api/chatgpt/models` lists what the signed-in account can use. The sign-in button only shows when `TUTOR_PROVIDER=chatgpt`.

Failures throw `ChatGptPlanError` with OpenAI's `code`. On `subscription_sharing_usage_limit_exceeded`, pause and point the learner to **Manage usage**; plan errors never fall back to another billing path on their own.

## Teachers and students

- `/teacher.html`: teachers sign up, create classes, assign lessons and share a join code (or the link `/learn.html?join=CODE`). For each class and lesson: every student × step (solved / in progress, wrong answers, hints, time), the class's wrong answers grouped by the misconception feedback they got, and any student's conversation replayed from the log.
- `/learn.html`: students sign up or sign in, join classes, and open their assigned lessons. A signed-in student's lesson sessions are theirs; signed-out play is still logged, anonymously.
- Accounts are email + password (scrypt), with an httpOnly session cookie. Everything lives in the same SQLite file (`server/db.ts`). The report is computed from the event log in `shared/report.ts`.

To see the dashboard with data, seed a demo class (run once per database), then sign in as `teacher@demo.test` / `demo-password`:

```bash
node --import tsx server/seed.ts
```

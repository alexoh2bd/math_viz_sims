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

- `TUTOR_PROVIDER=chatgpt`: the learner's own ChatGPT subscription, signed in the way the Codex CLI does it. No API key needed.
- anything else, or unset: OpenRouter with `OPENROUTER_API_KEY`.

`GET /api/chatgpt/status` reports the active provider (`tutorProvider()` in `server/chatgpt-routes.ts`).

### Sign in with ChatGPT

1. `npm run dev`, open http://localhost:5173 and click **Sign in with ChatGPT** in the lesson header (or open http://localhost:5173/api/chatgpt/login).
2. Sign in on auth.openai.com. OpenAI redirects to `http://127.0.0.1:1455/auth/callback`, a listener the server runs only during sign-in (1457 if 1455 is busy). Then you're sent back to the app (`APP_URL`, default http://localhost:5173/).
3. Tokens go to `data/chatgpt-auth.json` (git-ignored, mode 600; `CHATGPT_AUTH_PATH` to move it) and refresh automatically. **Sign out** deletes the file.

Sign-in has to run on the machine the browser is on, because the callback goes to 127.0.0.1. Port 1455 is the one the Codex CLI uses, so close any `codex login` that is waiting before you sign in.

Routes: `GET /api/chatgpt/login`, `GET /api/chatgpt/status`, `POST /api/chatgpt/logout`.

### Using it from the tutor

`server/chatgpt-model.ts` takes the tutor's chat-completions request and returns what the OpenRouter stream yields:

```ts
const model = createChatGptModel({ auth: chatgptAuth }); // options: model, effort
const { text, toolCalls } = await model.streamChat({ system, messages, tools, onText });
```

`messages` and `tools` use OpenAI chat-completions shapes. `toolCalls` come back as `{ id, type: "function", function: { name, arguments } }`. The default model is `gpt-6-luna` at reasoning effort `low`. That is the fast, affordable model in the Codex model list, and `low` is the lowest effort it accepts.

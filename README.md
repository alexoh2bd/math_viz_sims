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

### Using it from the tutor

`server/chatgpt-model.ts` takes the tutor's chat-completions request and returns what the OpenRouter stream yields:

```ts
const model = createChatGptModel({ auth: chatgptAuth }); // options: model, effort
const { text, toolCalls } = await model.streamChat({ system, messages, tools, onText });
```

`messages` and `tools` use OpenAI chat-completions shapes. `toolCalls` come back as `{ id, type: "function", function: { name, arguments } }`. Requests go to `https://api.openai.com/v1/responses`. The default model is `gpt-6-luna` at reasoning effort `low`; `GET /api/chatgpt/models` lists what the signed-in account can use.

Failures throw `ChatGptPlanError` with OpenAI's `code`. On `subscription_sharing_usage_limit_exceeded`, pause and point the learner to **Manage usage**; plan errors never fall back to another billing path on their own.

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

## Teachers and students

- `/teacher.html`: teachers sign up, create classes, assign lessons and share a join code (or the link `/learn.html?join=CODE`). For each class and lesson: every student × step (solved / in progress, wrong answers, hints, time), the class's wrong answers grouped by the misconception feedback they got, and any student's conversation replayed from the log.
- `/learn.html`: students sign up or sign in, join classes, and open their assigned lessons. A signed-in student's lesson sessions are theirs; signed-out play is still logged, anonymously.
- Accounts are email + password (scrypt), with an httpOnly session cookie. Everything lives in the same SQLite file (`server/db.ts`). The report is computed from the event log in `shared/report.ts`.

To see the dashboard with data, seed a demo class (run once per database), then sign in as `teacher@demo.test` / `demo-password`:

```bash
node --import tsx server/seed.ts
```

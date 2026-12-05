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




Our goal is to build an interactive learning dashboard and platform for mathematics and physics fields. The problem is, learning concepts in these fields is oftentimes unintuitive if done strictly on paper. We want to build a way to use each agent's feedback dynamically to iteratively visualize a user's work throughout a learning process. 


## Workflow

The idea is to end-to-end build the dashboard itself. Rather than flooding a user with a bunch of information in a dashboard, you're interactively building the dashboard and learning the concepts dynamically.

For example, if we're learning about gradient descent, we'd start with a blank dashboard, a blank 3D visualization space. We'd build the equation itself up, and you could interactively iterate over your own understanding and your own mistakes, such that your finalized dashboard reflects your learning process. 

1. Step one is to prompt the user for the problem or the concept they are trying to understand.
2. The second is to build the dashboard in such a way, or lay out the components of a dashboard for the user to fill in.
3. The third is to edit the dashboard dynamically through iterative voice process. 


My concern is how intuitive and easy this process is to use.
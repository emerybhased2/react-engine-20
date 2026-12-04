# Kiln

Describe an app, and an AI agent builds it in a real cloud workspace while you watch.

Each project gets its own **Vercel Sandbox**: a Linux VM with a Vite + React 19 + Tailwind v4 project and a live dev server. The agent works like an engineer, with tools to:

| Tool | What it does |
| --- | --- |
| `read_all_files` | Read every line of every source file in the project (paged automatically for very large projects) |
| `read_files`, `read_file` | Read several files in full at once, or one file (whole, or a line range of a long file) |
| `list_files`, `search_code` | Explore and search the codebase |
| `write_file`, `edit_file`, `delete_file` | Create, edit (exact string replace) and remove files |
| `run_command` | Run any shell command (install packages, build, test, scripts), in the foreground or background |
| `dev_server_logs`, `restart_dev_server` | Inspect and recover the Vite dev server |
| `browser` | Open the app in headless Chromium, click and type, and get back a screenshot, page text and console errors |

At the start of every message the agent also gets a map of all project files with their line counts. The agent loops (up to 60 steps per message) until the work is done and verified.

## AI models

Pick a model in the prompt box. Free providers appear once their API key is set:

| Provider | Env var | Notes |
| --- | --- | --- |
| Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` | Free, no card. Best free choice: tool calling, and it can see browser screenshots. |
| Groq | `GROQ_API_KEY` | Free, no card, very fast. Small free-tier rate limits, so long builds may need a "continue". |
| OpenRouter | `OPENROUTER_API_KEY` | Free `:free` models (the list is read live, since it rotates) plus an auto router. |
| GitHub Models | `GITHUB_MODELS_TOKEN` | Free, rate-limited OpenAI models (e.g. GPT-4.1) with a GitHub token that has "Models: read". Hidden if the catalog can't be read. |
| OpenAI | `OPENAI_API_KEY` | Billed to your OpenAI account. OpenAI's data-sharing program gives free daily tokens to accounts that opt in. |
| Anthropic | `ANTHROPIC_API_KEY` | Claude Sonnet, Opus and Haiku 5.5, billed to your Anthropic Console credits. |
| Vercel AI Gateway | automatic on Vercel | Claude models. Needs AI Gateway credit. |

The first available free model is the default. Models that cannot see images get the browser tool's page text and console errors, without the screenshot.

## The app

- **Home**: prompt box, model picker, example prompts, recent projects.
- **Builder**: chat with live tool activity cards, and three tabs:
  - **Preview**: the live app (with HMR), a URL bar, and desktop, tablet and mobile widths.
  - **Code**: every project file.
  - **Terminal**: every command the agent ran, plus your own commands.
- **Download**: zip of the full project source.

Chat history is stored in the browser (localStorage). Sandboxes persist: they snapshot when idle and resume on the next visit.

## Run locally

```bash
npm install
```

```bash
vercel link && vercel env pull
```

```bash
npm run dev
```

`vercel env pull` provides `VERCEL_OIDC_TOKEN`, which authenticates both AI Gateway and Sandbox. Alternatively, fill in `.env.local` from `.env.example`.

## Deploy

Deploy to Vercel. AI Gateway and Sandbox authenticate automatically through OIDC. `/api/agent` uses `maxDuration = 300` (the Hobby maximum: each message can run up to 5 minutes). On Pro, raise it to 800.

## Deploy with Docker (Sevalla, Render, Fly, any host)

The repo has a `Dockerfile` that builds a small Next.js standalone server listening on port `8080`.

```bash
docker build -t kiln .
docker run -p 8080:8080 --env-file .env kiln
```

On **Sevalla**:

1. Create an **Application** from this Git repository and branch.
2. Under build settings, choose **Dockerfile** as the build type (path `Dockerfile`, context `.`).
3. Set the port to `8080`.
4. Add environment variables (see `.env.example`):
   - At least one AI provider key, e.g. `GOOGLE_GENERATIVE_AI_API_KEY`.
   - `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID`. Outside Vercel there is no automatic OIDC, so these are required for the agent's sandbox.
   - For Claude, use `ANTHROPIC_API_KEY`. The Vercel AI Gateway models need OIDC or `AI_GATEWAY_API_KEY`.
5. Deploy.

Unlike Vercel Hobby, a Docker host has no 300-second request limit, so long agent runs are not cut off.

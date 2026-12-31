# activation-agent

An AI agent that helps businesses stuck in signup launch their first campaign on
a fictional ad platform, with the customer's explicit approval. See
[SPEC.md](SPEC.md) and [TICKETS.md](TICKETS.md).

## Setup

Needs Node 22.13 or later and pnpm.

```sh
pnpm install
pnpm build
pnpm lint
pnpm test
```

To run it locally, start each of these in its own terminal:

```sh
pnpm --filter @activation-agent/api dev   # http://localhost:3000
pnpm --filter @activation-agent/web dev   # http://localhost:5173
```

Nothing needs environment variables locally yet. When it does, copy
`.env.example` to `.env`.

## Deploy

Two Vercel projects deploy from `main`. Settings live in each app's `vercel.json`.

| Root Directory | Environment variable |
|---|---|
| `apps/api` | none |
| `apps/web` | `VITE_API_URL`: the API's production URL, including `https://` |

Deploy the API first, because the web page needs its URL when it builds.

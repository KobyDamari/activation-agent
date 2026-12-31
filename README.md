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

The two apps need no environment variables locally yet. The database commands do:
copy `.env.example` to `.env`.

## Database

Postgres on Neon's free plan, which needs no card. Create a project there and put its
connection string in `.env` as `DATABASE_URL`. Use the direct one, with "Connection
pooling" off, because migrations do not work through the pooler. Then:

```sh
pnpm db:migrate   # create or update the tables
pnpm db:seed      # add 3 fictional customers; safe to run again
```

After a change to `packages/db/src/schema.ts`, run `pnpm db:generate` and commit the
new file in `packages/db/migrations`. Tests need no database: they run the same
migrations on PGlite, which is Postgres inside the test process.

## Deploy

Two Vercel projects deploy from `main`. Settings live in each app's `vercel.json`.

| Root Directory | Environment variable (Production) |
|---|---|
| `apps/api` | `WEB_ORIGIN`: the web page's production URL. Other websites are refused. |
| `apps/web` | `VITE_API_URL`: the API's production URL |

Both values include `https://`. Each project needs the other's URL, so:

1. Deploy the API, without `WEB_ORIGIN`.
2. Deploy the web page with `VITE_API_URL`. It shows "API: unreachable" for now.
3. Set `WEB_ORIGIN` on the API project and redeploy it.

Preview deployments of the web page have other URLs, so they cannot call the API.

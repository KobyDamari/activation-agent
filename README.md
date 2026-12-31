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

Nothing needs environment variables yet. When it does, copy `.env.example` to
`.env`.

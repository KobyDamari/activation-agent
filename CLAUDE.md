# Activation Agent

`SPEC.md` is the source of truth for behavior. `TICKETS.md` splits it into work.

## Commands

- `pnpm install`
- `pnpm build`, `pnpm lint`, `pnpm test`: must pass before every PR; CI runs all three
- `pnpm test:todo`: the author's intentionally failing tests
- `pnpm db:generate`: writes a migration after a change to `packages/db/src/schema.ts`.
  Never edit a migration that is already in `main`

## Structure

| Folder | Holds | Starts in |
|---|---|---|
| `packages/core` | Types and constants shared by everything else | T01 |
| `packages/db` | Drizzle schema, migrations, seed data | T03 |
| `packages/models` | Model client: Gemini, Groq fallback, fake for tests | T04 |
| `packages/agent` | Tools, policy, agent loop | T05 |
| `packages/evals` | Simulated customer, cases, eval runner | T10 |
| `apps/api` | HTTP API | T02 |
| `apps/web` | Demo page | T02 |

A package that imports another lists it in both its `package.json` and the
`references` in its `tsconfig.json`.

`packages/agent` must never depend on `packages/evals`: the agent never sees a
case's hidden blocker or expected outcome (spec section 5, invariant 8).

## Rules

- Do one ticket at a time, through a PR. Tickets marked `ME` are written by the
  author: do not implement them unless asked.
- `**DECIDE**` items in the spec belong to the author. Ask; do not pick an answer.
- Enforce the section 5 invariants in code, never only in a prompt.
- Tests make no network calls and never call a real model.
- Never commit secrets. A new environment variable goes in `.env.example`, empty.

## Intentionally failing tests

Tests for code that does not exist yet are named `*.todo.test.ts`. `pnpm test`,
`pnpm build` and CI skip them. When the code is done, rename the file to
`*.test.ts` so that CI runs it. Never edit or weaken one to make it pass.

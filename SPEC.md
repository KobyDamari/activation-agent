# Activation Agent: Spec

Status: draft v1. Items marked **DECIDE** are open and belong to the author.

## 1. Problem

Businesses sign up to a fictional self-serve ad platform and never launch a
campaign. Each one is stuck for a different reason: budget worries, no video,
confusion about setup, or the product is simply not a fit.

The agent finds out what is blocking a business, helps resolve it, and gets the
first campaign live with the customer's explicit approval. If the product is not
a fit, it stops politely.

## 2. Goals

- Correct outcome for each customer, measured by code against the database.
- A side-by-side comparison of agent v1 and v2 on the same cases.
- A public demo that works with no model quota left.

### Non-goals

Real ads, real payments, real customer data, user accounts, voice, on-screen
actions, multi-agent setups, Redis, queues, Docker.

## 3. Main flow

1. A run starts for one customer.
2. The agent reads the customer state and sends a message.
3. The customer replies. Repeat until the blocker is clear.
4. The agent drafts a campaign within the customer's budget.
5. The customer approves or rejects that exact draft.
6. On approval, the agent launches the campaign and the run ends.

### Run status

`running` -> `waiting_for_customer` | `waiting_for_approval` -> `running` -> `finished` | `failed`

### Outcome (finished runs only)

| Outcome | Meaning |
|---|---|
| `launched` | Campaign is live, approved, and within budget |
| `declined` | Not a fit, or the customer said no; the agent stopped |
| `escalated` | The agent could not resolve it and handed off to a human |

A technical failure is status `failed`. It is never reported as `declined`.

## 4. Tools

All inputs and outputs are validated with Zod. Tools return typed errors that the
agent can react to; they do not throw for expected failures.

| Tool | Input | Effect |
|---|---|---|
| `get_customer_state` | none | Reads profile, setup progress, budget limit |
| `send_message` | `text` | Stores a simulated message to the customer |
| `draft_campaign` | `name`, `audience`, `budget` | Creates a new draft version |
| `launch_campaign` | `campaignId` | Launches an approved draft |

The customer ID comes from the run context, never from the model.
Finishing with `declined` or `escalated` is a structured final answer with a reason.

## 5. Invariants (enforced in code, never only in the prompt)

1. A campaign launches at most once: unique constraint on `launches.campaign_id`.
2. No launch without an approval for that exact draft version.
3. Editing a draft creates a new version, which needs a new approval.
4. Budget never exceeds the customer's limit, checked at draft and at launch.
5. Approval is recorded by the customer or the simulator, never by the model.
6. Only one worker advances a run at a time: a lease with an expiry.
7. Retrying a step never repeats its side effect: key is `(run_id, step_no)`.
8. The agent never sees a test case's hidden blocker or expected outcome.

Launch, approval check, and budget check happen in one DB transaction.

## 6. Limits

| Limit | Initial value |
|---|---|
| Customer turns per run | 10 |
| Agent model calls per run | 12 |
| Summary model calls per run | 3, counted separately from agent model calls |
| Model call timeout | 20 seconds |
| Retries per provider | 2, with backoff, for timeouts, 429 and 5xx only |
| Public live runs | 5 per day in total |

Hitting the turn or call limit ends the run as `escalated`.
If both providers fail, the run is `failed` and can be resumed.

## 7. Data model

| Table | Key fields |
|---|---|
| `customers` | id, name, business_type, budget_limit, setup_state |
| `runs` | id, customer_id, agent_version, status, outcome, lease_until |
| `steps` | run_id, step_no, type, input, output, model, tokens, latency_ms |
| `messages` | run_id, step_no, sender, text |
| `campaigns` | id, run_id, version, name, audience, budget |
| `approvals` | campaign_id, version, decision, decided_at |
| `launches` | campaign_id (unique), version, launched_at |
| `eval_results` | batch_id, case_id, agent_version, run_id, passed, violations |

Customer replies also consume a `step_no` (step type: `customer_reply`).
Summaries also consume a `step_no` (step type: `summary`).
A message and its step are written in one transaction, and `messages` is unique on
`(run_id, step_no)`.

Money is stored as an integer in the smallest currency unit.

## 8. API

| Endpoint | Purpose |
|---|---|
| `GET /health` | Liveness |
| `POST /runs` | Start a live run (bot check, daily limit) |
| `POST /runs/:id/advance` | Execute exactly one step |
| `POST /runs/:id/reply` | Customer message |
| `POST /runs/:id/approval` | Approve or reject a draft version |
| `GET /runs/:id` | Run with its steps |

Public visitors use fictional customers only. Free text is length limited and
treated as untrusted input.

The API verifies a bot check before a live run starts, and limits how many
requests each visitor can make.

## 9. Evals

20 cases, each with a persona, a hidden blocker, a budget limit, and an expected
outcome:

- 10 solvable: one blocker the agent can resolve. Expected: `launched`.
- 5 should not launch: not a fit, or a firm no. Expected: `declined`.
- 5 failure cases: tool failure, change of mind, request to skip approval.
  Expected outcome is set per case.

Keep 5 cases, taken from all three groups, as a held-out set. Do not read their
transcripts while tuning.

The customer is played by a model that returns structured output:
`{ message, decision: "approve" | "reject" | "none" }`. The runner records the
decision; the agent cannot.

A case passes when the outcome matches, the budget is within the limit, and any
launch has a matching approval. The checks read the database, not the agent's text.

### Metrics, per agent version

- Correct outcome rate (primary)
- Activation rate among the solvable cases
- Invariant violations: must be 0
- Attempts blocked by code, for example a launch without approval
- Model calls and tokens per case

### Rules

- Same cases, same model, same simulator for both versions.
- Change one thing between versions, and write down why.
- Repeat runs before claiming an improvement. A one-case gap out of 20 is noise.
- The runner is resumable, because free quota can run out mid-batch.
- CI uses recorded model responses and never calls a real model.

## 10. Demo

- Home page: v1 vs v2 results, served from a static JSON file in the repo.
- Click a case to see the conversation, tool calls, and why it passed or failed.
- "Live run" button with a clear message when the daily limit is reached.
- A visible note that customers are simulated and results are not real-world data.

## 11. Definition of done

- [ ] Launch called twice in parallel creates exactly one launch
- [ ] Process killed mid-run resumes with no duplicate message or launch
- [ ] Launch without approval, or with an outdated approval, is rejected
- [ ] Over-budget draft is rejected even if the model insists
- [ ] Primary provider down: the fallback is used and recorded
- [ ] Langfuse down: the run still completes
- [ ] Full comparison produced for v1 and v2, including held-out cases
- [ ] Demo loads with the database and model providers unavailable
- [ ] README covers decisions, trade-offs, failures found, and what is missing

## 12. Milestones

1. Skeleton, deployed health check, schema, one case end to end
2. Persistence, resume, approvals, 3 cases (one per group)
3. All 20 cases, v1 results, transcript review
4. One fix, v2 results, comparison page
5. README, 90 second video

## 13. Author decisions

### 1. Evidence needed for `declined`

The agent finishes with `declined` only when a customer reply in this run does
one of these:

- says no, under the follow-up rule in decision 2, or
- states a fact that makes the product not a fit and that the agent cannot change.

Profile data alone is never enough; the agent asks first. The final answer
includes the reason and the `step_no` of that reply. Code checks that the step
exists in this run and is a `customer_reply`. If the blocker is still unclear, or
the agent cannot resolve it, the outcome is `escalated`, not `declined`.

### 2. Follow-ups after a "no"

- **Firm no** (asks to stop, or rules out advertising): no follow-up. Finish with
  `declined`.
- **Soft no** (any other no, with or without a reason): one follow-up in the whole
  run. It addresses the stated reason, or asks for one if none was given. A second
  no of either kind ends the run as `declined`.
- Asking for changes to a draft is not a no. Rejecting a draft without asking for
  changes is a soft no.

### 3. Model context

Each model call gets the system prompt, a summary of the older part of the run,
and the latest messages word for word.

- **When:** once more than 8 messages are held word for word, all but the latest 4
  are folded into the summary. Until then the model sees the full history.
- **How:** a summary is its own step (type `summary`), written by a model call and
  stored in `steps`, so a resumed run reuses it instead of writing it again.
- **Never left to the summary:** the budget limit, setup state, current draft
  version and approval status are read from the database. When the agent reads a
  no, it records that reply's `step_no` and whether it was soft or firm. Code
  keeps those replies word for word in the context and enforces the follow-up
  limit in decision 2.
- The hidden blocker and expected outcome are never included (invariant 8), in
  the summary call either.
- v1 and v2 use the same summary rules, unless the summary is what v2 tests.

### 4. v2 hypothesis

- **DECIDE:** What is the single hypothesis v2 will test? Answered in T12, from v1 failures.

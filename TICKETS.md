# Tickets

Work top to bottom. `SPEC.md` is the source of truth for behavior; this file only
splits it into work.

**Owner:** `ME` = written by hand by the author. `CC` = Claude Code, reviewed by
the author.

**Done for every ticket:** merged through a PR, CI green, no secrets committed,
and the author can explain every changed file.

## Milestone 1: One case end to end

### T01. Repo and tooling (CC)
Depends on: none
- [ ] Public GitHub repo with pnpm workspaces and the folder structure from the plan
- [ ] `pnpm build`, `pnpm lint` and `pnpm test` pass on a clean clone
- [ ] CI runs all three on every PR
- [ ] `SPEC.md`, `TICKETS.md`, `CLAUDE.md` and `.env.example` are in the repo
- [ ] `.env` is gitignored and GitHub secret scanning is on
- [ ] The author's intentionally failing tests run only with `pnpm test:todo`

### T02. Empty deploy (CC, accounts by ME)
Depends on: T01
- [ ] The web and api projects deploy to Vercel from `main`
- [ ] `GET /health` returns 200 on the public URL
- [ ] The web page calls the api with no CORS error
- [ ] No billing method is attached to Vercel, Neon, Gemini, Groq or Langfuse

### T03. Database schema (CC)
Depends on: T01
- [ ] All tables from spec section 7 exist through Drizzle migrations
- [ ] Unique constraints: `launches.campaign_id`, `steps(run_id, step_no)`,
      `messages(run_id, step_no)`
- [ ] A test proves a second launch of the same campaign fails in the database
- [ ] One command seeds 3 fictional customers

### T04. Model client (CC)
Depends on: T01
- [ ] One interface, with Gemini as primary and Groq as fallback
- [ ] Tests cover timeout, 429, 5xx, a non-retryable 4xx, and both providers down
- [ ] The result records which provider answered, plus tokens and latency
- [ ] A fake client replays recorded responses; tests make no network calls

### T05. Tools and policy (CC, policy reviewed line by line by ME)
Depends on: T03
- [ ] The 4 tools validate input and output with Zod and return typed errors
- [ ] Launch without approval, with an outdated approval, or over budget is rejected
- [ ] Two parallel launch calls create exactly one launch
- [ ] Launch, approval check and budget check share one transaction

### T06. Agent loop v1 (ME)
Depends on: T04, T05
- [ ] Spec section 13, decisions 1 to 3, are answered in the spec
- [ ] `advance(runId)` executes exactly one step
- [ ] Invalid model output and unknown tools are handled without crashing
- [ ] Turn and call limits end the run as `escalated`
- [ ] One solvable case reaches `launched` with the fake client
- [ ] The same case reaches a final outcome with the real model

## Milestone 2: Reliable runs

### T07. Persistence and resume (ME)
Depends on: T06
- [ ] A message and its step are written in one transaction
- [ ] Killing the process at each step boundary, then resuming, creates no
      duplicate message or launch
- [ ] Two workers on one run: only one advances it
- [ ] An expired lease can be taken over

### T08. API (CC)
Depends on: T07
- [ ] All endpoints from spec section 8 work, with validation and clear errors
- [ ] The 6th live run of the day is refused, enforced in the database
- [ ] A live run starts only after the API verifies a bot check, on a free plan
      (such as Cloudflare Turnstile); a missing or failed check is refused
- [ ] Requests are rate limited per visitor, with a clear error over the limit;
      the number is added to spec section 6
- [ ] Free text is length limited
- [ ] An approval for an old draft version returns a conflict error

### T09. Tracing (CC)
Depends on: T06
- [ ] Every model and tool call appears in Langfuse under one trace per run
- [ ] A test proves a run completes when Langfuse is down
- [ ] No keys or environment values appear in traces

## Milestone 3: Measure v1

### T10. Eval runner with 3 cases (ME)
Depends on: T07
- [ ] The simulated customer returns `{ message, decision }`, validated with Zod
- [ ] A test proves the hidden blocker and expected outcome never reach the agent
- [ ] Pass or fail is decided from the database, not from the agent's text
- [ ] A batch stopped halfway continues without rerunning finished cases
- [ ] One solvable, one should-not-launch and one failure case run end to end

### T11. All 20 cases and v1 baseline (ME)
Depends on: T10
- [ ] 10 solvable, 5 should-not-launch, 5 failure cases; 5 marked as held out
- [ ] v1 has run at least twice on the 15 tuning cases
- [ ] All section 9 metrics are saved, with 0 invariant violations
- [ ] Every failed tuning transcript has been read and tagged with a cause

## Milestone 4: Improve and show

### T12. Agent v2 (ME)
Depends on: T11
- [ ] One hypothesis is written down before the change, based on v1 failures
- [ ] Only one thing changed between v1 and v2
- [ ] v2 has run the same number of times as v1 on the tuning cases
- [ ] v1 and v2 have run on the held-out cases, once the change is final
- [ ] Results are reported honestly, even if v2 is not better

### T13. Demo page (CC)
Depends on: T08, T12
- [ ] v1 vs v2 loads from a static file, with the database and models unavailable
- [ ] Clicking a case shows the conversation, tool calls and pass or fail reason
- [ ] A live run works, and the daily limit shows a clear message
- [ ] The page states that customers are simulated
- [ ] It works on a phone

## Milestone 5: Ship

### T14. Final review (ME, with Claude Code as reviewer)
Depends on: T13
- [ ] Every item in spec section 11 is checked, apart from the README
- [ ] A strong engineer has reviewed the loop and the eval runner
- [ ] Git history has been checked for secrets
- [ ] The setup steps work on a clean clone

### T15. README and video (ME)
Depends on: T14
- [ ] The first screen of the README has the goal, result, demo link and video
- [ ] It has one diagram, key decisions, the hardest bug, and what is missing
- [ ] Every number in the README matches the saved results
- [ ] The video is 90 seconds or less and shows one failure and its fix

## Cut line

Short on time? Ship after T11 with v1 results and a simple results page.
Drop in this order: live run button, Langfuse, v2.
Never drop: approvals, single launch, resume, evals.

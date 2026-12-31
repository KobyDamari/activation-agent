/** Run status and outcome, from spec section 3. */
export const RUN_STATUSES = [
  "running",
  "waiting_for_customer",
  "waiting_for_approval",
  "finished",
  "failed",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Only finished runs have an outcome. A technical failure is a status. */
export const OUTCOMES = ["launched", "declined", "escalated"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** The two agents the evals compare. */
export const AGENT_VERSIONS = ["v1", "v2"] as const;
export type AgentVersion = (typeof AGENT_VERSIONS)[number];

/** Who wrote a message. */
export const SENDERS = ["agent", "customer"] as const;
export type Sender = (typeof SENDERS)[number];

/** The customer's answer to one draft version. */
export const DECISIONS = ["approve", "reject"] as const;
export type Decision = (typeof DECISIONS)[number];

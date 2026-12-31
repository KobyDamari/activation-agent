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

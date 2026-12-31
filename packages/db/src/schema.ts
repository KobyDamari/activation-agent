import {
  AGENT_VERSIONS,
  DECISIONS,
  OUTCOMES,
  RUN_STATUSES,
  SENDERS,
  type SetupState,
} from "@activation-agent/core";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// The tables from spec section 7. After a change here, run `pnpm db:generate`.

/** Limits a text column to a fixed list. The values are our own constants. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(", "))})`;

const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    businessType: text("business_type").notNull(),
    /** Cents, like all money here. */
    budgetLimit: integer("budget_limit").notNull(),
    setupState: jsonb("setup_state").$type<SetupState>().notNull(),
  },
  (t) => [check("customers_budget_limit_positive", sql`${t.budgetLimit} > 0`)],
);

export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    agentVersion: text("agent_version", { enum: AGENT_VERSIONS }).notNull(),
    status: text("status", { enum: RUN_STATUSES }).notNull().default("running"),
    outcome: text("outcome", { enum: OUTCOMES }),
    /** A worker owns the run until this time. Null when nobody does. */
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    createdAt: now("created_at"),
  },
  (t) => [
    // Only here so that eval_results can point at a run and its version together.
    unique("runs_id_agent_version_unique").on(t.id, t.agentVersion),
    check("runs_agent_version_valid", oneOf(t.agentVersion, AGENT_VERSIONS)),
    check("runs_status_valid", oneOf(t.status, RUN_STATUSES)),
    check("runs_outcome_valid", oneOf(t.outcome, OUTCOMES)),
    // A failed run has no outcome, and a finished run always has one.
    check(
      "runs_outcome_only_when_finished",
      sql`(${t.status} = 'finished') = (${t.outcome} is not null)`,
    ),
  ],
);

export const steps = pgTable(
  "steps",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id),
    stepNo: integer("step_no").notNull(),
    /** Free text until the agent loop (T06) settles the full list of types. */
    type: text("type").notNull(),
    input: jsonb("input"),
    output: jsonb("output"),
    /** The model that answered. This and the next two are null without a model call. */
    model: text("model"),
    tokens: integer("tokens"),
    latencyMs: integer("latency_ms"),
    createdAt: now("created_at"),
  },
  (t) => [
    primaryKey({ name: "steps_pkey", columns: [t.runId, t.stepNo] }),
    check("steps_step_no_positive", sql`${t.stepNo} > 0`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    runId: uuid("run_id").notNull(),
    stepNo: integer("step_no").notNull(),
    sender: text("sender", { enum: SENDERS }).notNull(),
    text: text("text").notNull(),
  },
  (t) => [
    primaryKey({ name: "messages_pkey", columns: [t.runId, t.stepNo] }),
    foreignKey({
      name: "messages_step_fkey",
      columns: [t.runId, t.stepNo],
      foreignColumns: [steps.runId, steps.stepNo],
    }),
    check("messages_sender_valid", oneOf(t.sender, SENDERS)),
  ],
);

/** One row per draft version. A row never changes: an edit adds the next version. */
export const campaigns = pgTable(
  "campaigns",
  {
    /** The same for every version of one campaign. */
    id: uuid("id").notNull().defaultRandom(),
    version: integer("version").notNull(),
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id),
    name: text("name").notNull(),
    audience: text("audience").notNull(),
    budget: integer("budget").notNull(),
  },
  (t) => [
    primaryKey({ name: "campaigns_pkey", columns: [t.id, t.version] }),
    unique("campaigns_run_id_version_unique").on(t.runId, t.version),
    check("campaigns_version_positive", sql`${t.version} > 0`),
    check("campaigns_budget_positive", sql`${t.budget} > 0`),
  ],
);

/** One final decision per draft version. */
export const approvals = pgTable(
  "approvals",
  {
    campaignId: uuid("campaign_id").notNull(),
    version: integer("version").notNull(),
    decision: text("decision", { enum: DECISIONS }).notNull(),
    decidedAt: now("decided_at"),
  },
  (t) => [
    primaryKey({ name: "approvals_pkey", columns: [t.campaignId, t.version] }),
    foreignKey({
      name: "approvals_campaign_version_fkey",
      columns: [t.campaignId, t.version],
      foreignColumns: [campaigns.id, campaigns.version],
    }),
    check("approvals_decision_valid", oneOf(t.decision, DECISIONS)),
  ],
);

/**
 * The key is the campaign without its version, so a campaign launches once, whatever
 * the version. The database checks that this version has a decision. The launch
 * transaction (T05) checks that it is an approval, for the latest version, in budget.
 */
export const launches = pgTable(
  "launches",
  {
    campaignId: uuid("campaign_id").primaryKey(),
    version: integer("version").notNull(),
    launchedAt: now("launched_at"),
  },
  (t) => [
    foreignKey({
      name: "launches_approval_fkey",
      columns: [t.campaignId, t.version],
      foreignColumns: [approvals.campaignId, approvals.version],
    }),
  ],
);

export const evalResults = pgTable(
  "eval_results",
  {
    batchId: text("batch_id").notNull(),
    /** Cases live in packages/evals, so no table holds a hidden blocker. */
    caseId: text("case_id").notNull(),
    agentVersion: text("agent_version", { enum: AGENT_VERSIONS }).notNull(),
    runId: uuid("run_id").notNull(),
    passed: boolean("passed").notNull(),
    /** Names of the broken invariants. Empty is the only good value. */
    violations: text("violations").array().notNull().default([]),
  },
  (t) => [
    primaryKey({ name: "eval_results_pkey", columns: [t.batchId, t.caseId, t.agentVersion] }),
    unique("eval_results_run_id_unique").on(t.runId),
    // Also stops a v1 run from being saved as a v2 result.
    foreignKey({
      name: "eval_results_run_fkey",
      columns: [t.runId, t.agentVersion],
      foreignColumns: [runs.id, runs.agentVersion],
    }),
  ],
);

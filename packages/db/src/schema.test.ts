import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as schema from "./schema.js";
import { SEED_CUSTOMERS, seed } from "./seed.js";

const { approvals, campaigns, customers, evalResults, launches, messages, runs, steps } = schema;

// PGlite is Postgres running inside this process: real constraints, no network.
const client = new PGlite();
const db = drizzle(client, { schema });

beforeAll(async () => {
  const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
  await migrate(db, { migrationsFolder });
  await seed(db);
});

afterAll(() => client.close());

const customerId = SEED_CUSTOMERS[0]!.id;

async function newRun(agentVersion: "v1" | "v2" = "v1") {
  const [run] = await db.insert(runs).values({ customerId, agentVersion }).returning();
  return run!.id;
}

const draft = { name: "Spring launch", audience: "People nearby", budget: 10_000 };

/** A campaign with two draft versions, both approved. */
async function newApprovedCampaign() {
  const runId = await newRun();
  const [first] = await db.insert(campaigns).values({ ...draft, runId, version: 1 }).returning();
  const campaignId = first!.id;
  await db.insert(campaigns).values({ ...draft, id: campaignId, runId, version: 2 });
  await db.insert(approvals).values([
    { campaignId, version: 1, decision: "approve" },
    { campaignId, version: 2, decision: "approve" },
  ]);
  return { campaignId, runId };
}

/** Expects Postgres itself to refuse the query, naming the constraint that did it. */
const expectRefused = (query: PromiseLike<unknown>, constraint: string) =>
  expect(Promise.resolve(query)).rejects.toMatchObject({ cause: { constraint } });

test("a second launch of the same campaign fails, on any version", async () => {
  const { campaignId } = await newApprovedCampaign();
  await db.insert(launches).values({ campaignId, version: 1 });

  await expectRefused(db.insert(launches).values({ campaignId, version: 1 }), "launches_pkey");
  await expectRefused(db.insert(launches).values({ campaignId, version: 2 }), "launches_pkey");
  expect(await db.$count(launches)).toBe(1);
});

test("a launch needs a decision on that exact version", async () => {
  const { campaignId, runId } = await newApprovedCampaign();
  await db.insert(campaigns).values({ ...draft, id: campaignId, runId, version: 3 });

  await expectRefused(
    db.insert(launches).values({ campaignId, version: 3 }),
    "launches_approval_fkey",
  );
});

test("a draft version gets one decision", async () => {
  const { campaignId } = await newApprovedCampaign();
  await expectRefused(
    db.insert(approvals).values({ campaignId, version: 1, decision: "reject" }),
    "approvals_pkey",
  );
});

test("a run cannot start a second campaign at version 1", async () => {
  const runId = await newRun();
  await db.insert(campaigns).values({ ...draft, runId, version: 1 });
  await expectRefused(
    db.insert(campaigns).values({ ...draft, runId, version: 1 }),
    "campaigns_run_id_version_unique",
  );
});

test("a step number is used once per run, for the step and for its message", async () => {
  const runId = await newRun();
  const step = { runId, stepNo: 1, type: "customer_reply" };
  const message = { runId, stepNo: 1, sender: "customer", text: "Hello" } as const;

  await expectRefused(db.insert(messages).values(message), "messages_step_fkey");
  await db.insert(steps).values(step);
  await db.insert(messages).values(message);
  await expectRefused(db.insert(steps).values(step), "steps_pkey");
  await expectRefused(db.insert(messages).values(message), "messages_pkey");
});

test("a run has an outcome only when it is finished", async () => {
  const run = { customerId, agentVersion: "v1" } as const;
  const rule = "runs_outcome_only_when_finished";

  await expectRefused(db.insert(runs).values({ ...run, status: "finished" }), rule);
  await expectRefused(
    db.insert(runs).values({ ...run, status: "failed", outcome: "declined" }),
    rule,
  );
  await db.insert(runs).values({ ...run, status: "finished", outcome: "declined" });
});

test("a v1 run cannot be saved as a v2 result", async () => {
  const runId = await newRun("v1");
  const result = { batchId: "b1", caseId: "c1", runId, passed: true };

  await expectRefused(
    db.insert(evalResults).values({ ...result, agentVersion: "v2" }),
    "eval_results_run_fkey",
  );
  const [saved] = await db
    .insert(evalResults)
    .values({ ...result, agentVersion: "v1" })
    .returning();
  expect(saved!.violations).toEqual([]);
});

test("seeding twice leaves 3 customers", async () => {
  await seed(db);
  expect(await db.$count(customers)).toBe(3);
});

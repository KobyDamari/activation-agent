CREATE TABLE "approvals" (
	"campaign_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"decision" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approvals_pkey" PRIMARY KEY("campaign_id","version"),
	CONSTRAINT "approvals_decision_valid" CHECK ("approvals"."decision" in ('approve', 'reject'))
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"run_id" uuid NOT NULL,
	"name" text NOT NULL,
	"audience" text NOT NULL,
	"budget" integer NOT NULL,
	CONSTRAINT "campaigns_pkey" PRIMARY KEY("id","version"),
	CONSTRAINT "campaigns_run_id_version_unique" UNIQUE("run_id","version"),
	CONSTRAINT "campaigns_version_positive" CHECK ("campaigns"."version" > 0),
	CONSTRAINT "campaigns_budget_positive" CHECK ("campaigns"."budget" > 0)
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"business_type" text NOT NULL,
	"budget_limit" integer NOT NULL,
	"setup_state" jsonb NOT NULL,
	CONSTRAINT "customers_budget_limit_positive" CHECK ("customers"."budget_limit" > 0)
);
--> statement-breakpoint
CREATE TABLE "eval_results" (
	"batch_id" text NOT NULL,
	"case_id" text NOT NULL,
	"agent_version" text NOT NULL,
	"run_id" uuid NOT NULL,
	"passed" boolean NOT NULL,
	"violations" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "eval_results_pkey" PRIMARY KEY("batch_id","case_id","agent_version"),
	CONSTRAINT "eval_results_run_id_unique" UNIQUE("run_id")
);
--> statement-breakpoint
CREATE TABLE "launches" (
	"campaign_id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"launched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"run_id" uuid NOT NULL,
	"step_no" integer NOT NULL,
	"sender" text NOT NULL,
	"text" text NOT NULL,
	CONSTRAINT "messages_pkey" PRIMARY KEY("run_id","step_no"),
	CONSTRAINT "messages_sender_valid" CHECK ("messages"."sender" in ('agent', 'customer'))
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"agent_version" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"outcome" text,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runs_id_agent_version_unique" UNIQUE("id","agent_version"),
	CONSTRAINT "runs_agent_version_valid" CHECK ("runs"."agent_version" in ('v1', 'v2')),
	CONSTRAINT "runs_status_valid" CHECK ("runs"."status" in ('running', 'waiting_for_customer', 'waiting_for_approval', 'finished', 'failed')),
	CONSTRAINT "runs_outcome_valid" CHECK ("runs"."outcome" in ('launched', 'declined', 'escalated')),
	CONSTRAINT "runs_outcome_only_when_finished" CHECK (("runs"."status" = 'finished') = ("runs"."outcome" is not null))
);
--> statement-breakpoint
CREATE TABLE "steps" (
	"run_id" uuid NOT NULL,
	"step_no" integer NOT NULL,
	"type" text NOT NULL,
	"input" jsonb,
	"output" jsonb,
	"model" text,
	"tokens" integer,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "steps_pkey" PRIMARY KEY("run_id","step_no"),
	CONSTRAINT "steps_step_no_positive" CHECK ("steps"."step_no" > 0)
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_campaign_version_fkey" FOREIGN KEY ("campaign_id","version") REFERENCES "public"."campaigns"("id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_run_fkey" FOREIGN KEY ("run_id","agent_version") REFERENCES "public"."runs"("id","agent_version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launches" ADD CONSTRAINT "launches_approval_fkey" FOREIGN KEY ("campaign_id","version") REFERENCES "public"."approvals"("campaign_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_step_fkey" FOREIGN KEY ("run_id","step_no") REFERENCES "public"."steps"("run_id","step_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "steps" ADD CONSTRAINT "steps_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE no action ON UPDATE no action;
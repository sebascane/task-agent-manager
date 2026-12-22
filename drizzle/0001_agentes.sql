CREATE TABLE "provider_setup" (
	"name" text PRIMARY KEY NOT NULL,
	"external_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid,
	"project_id" uuid,
	"model" text NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'starting' NOT NULL,
	"cap_cents" integer NOT NULL,
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"tokens" bigint DEFAULT 0 NOT NULL,
	"session_id" text,
	"idle_event_id" text,
	"warned_at" timestamp with time zone,
	"result" text,
	"error" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "monthly_cap_micros" bigint;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runs_started_idx" ON "runs" USING btree ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "runs_current_per_task" ON "runs" USING btree ("task_id") WHERE "runs"."status" not in ('approved', 'discarded');--> statement-breakpoint
CREATE UNIQUE INDEX "runs_one_working" ON "runs" USING btree ((true)) WHERE "runs"."status" in ('starting', 'running', 'pausing');
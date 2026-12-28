CREATE TABLE "audit_document_items" (
	"page_id" text NOT NULL,
	"ordinal" integer NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"target" text,
	CONSTRAINT "audit_document_items_page_id_ordinal_pk" PRIMARY KEY("page_id","ordinal")
);
--> statement-breakpoint
CREATE TABLE "audit_documents" (
	"page_id" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"body" text NOT NULL,
	"truncated" boolean NOT NULL,
	"partial_links" boolean NOT NULL,
	"partial_schema" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "editorial_changes" (
	"queue_id" text NOT NULL,
	"version" integer NOT NULL,
	"action" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "editorial_changes_queue_id_version_pk" PRIMARY KEY("queue_id","version")
);
--> statement-breakpoint
CREATE TABLE "editorial_drafts" (
	"task_id" text NOT NULL,
	"revision" integer NOT NULL,
	"draft" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "editorial_drafts_task_id_revision_pk" PRIMARY KEY("task_id","revision")
);
--> statement-breakpoint
CREATE TABLE "editorial_queues" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"user_id" text NOT NULL,
	"property" text NOT NULL,
	"version" integer NOT NULL,
	"writer" integer DEFAULT 0 NOT NULL,
	"next_scan" text,
	"last_failure" text
);
--> statement-breakpoint
CREATE TABLE "editorial_scans" (
	"queue_id" text NOT NULL,
	"end_date" text NOT NULL,
	"start_date" text NOT NULL,
	"added" integer NOT NULL,
	"clicks" integer,
	"impressions" integer,
	"prior_clicks" integer,
	"reported_days" integer NOT NULL,
	"prior_days" integer NOT NULL,
	CONSTRAINT "editorial_scans_queue_id_end_date_pk" PRIMARY KEY("queue_id","end_date")
);
--> statement-breakpoint
CREATE TABLE "editorial_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"queue_id" text NOT NULL,
	"primary_term" text NOT NULL,
	"language" text NOT NULL,
	"brief" text NOT NULL,
	"kind" text NOT NULL,
	"priority" integer,
	"host" text NOT NULL,
	"suggested_page" text,
	"status" text NOT NULL,
	"revision" integer NOT NULL,
	"feedback" text,
	"page" text,
	"published_on" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_document_items" ADD CONSTRAINT "audit_document_items_page_id_audit_documents_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."audit_documents"("page_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_documents" ADD CONSTRAINT "audit_documents_page_id_audit_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."audit_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_changes" ADD CONSTRAINT "editorial_changes_queue_id_editorial_queues_id_fk" FOREIGN KEY ("queue_id") REFERENCES "public"."editorial_queues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_drafts" ADD CONSTRAINT "editorial_drafts_task_id_editorial_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."editorial_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_queues" ADD CONSTRAINT "editorial_queues_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_queues" ADD CONSTRAINT "editorial_queues_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_scans" ADD CONSTRAINT "editorial_scans_queue_id_editorial_queues_id_fk" FOREIGN KEY ("queue_id") REFERENCES "public"."editorial_queues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_tasks" ADD CONSTRAINT "editorial_tasks_queue_id_editorial_queues_id_fk" FOREIGN KEY ("queue_id") REFERENCES "public"."editorial_queues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_owner" ON "editorial_queues" USING btree ("project_id","user_id","property");--> statement-breakpoint
CREATE INDEX "editorial_due" ON "editorial_queues" USING btree ("next_scan");--> statement-breakpoint
CREATE INDEX "editorial_user" ON "editorial_queues" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "editorial_queue_tasks" ON "editorial_tasks" USING btree ("queue_id");
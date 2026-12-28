-- Also support local prototypes that already applied the same tables under earlier names.
CREATE TABLE IF NOT EXISTS `audit_document_items` (
	`page_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`target` text,
	PRIMARY KEY(`page_id`, `ordinal`),
	FOREIGN KEY (`page_id`) REFERENCES `audit_documents`(`page_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `audit_documents` (
	`page_id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`body` text NOT NULL,
	`truncated` integer NOT NULL,
	`partial_links` integer NOT NULL,
	`partial_schema` integer NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `audit_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `editorial_changes` (
	`queue_id` text NOT NULL,
	`version` integer NOT NULL,
	`action` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`queue_id`, `version`),
	FOREIGN KEY (`queue_id`) REFERENCES `editorial_queues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `editorial_drafts` (
	`task_id` text NOT NULL,
	`revision` integer NOT NULL,
	`draft` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`task_id`, `revision`),
	FOREIGN KEY (`task_id`) REFERENCES `editorial_tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `editorial_queues` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`property` text NOT NULL,
	`version` integer NOT NULL,
	`writer` integer DEFAULT 0 NOT NULL,
	`next_scan` text,
	`last_failure` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `editorial_owner` ON `editorial_queues` (`project_id`,`user_id`,`property`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `editorial_due` ON `editorial_queues` (`next_scan`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `editorial_user` ON `editorial_queues` (`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `editorial_scans` (
	`queue_id` text NOT NULL,
	`end_date` text NOT NULL,
	`start_date` text NOT NULL,
	`added` integer NOT NULL,
	`clicks` integer,
	`impressions` integer,
	`prior_clicks` integer,
	`reported_days` integer NOT NULL,
	`prior_days` integer NOT NULL,
	PRIMARY KEY(`queue_id`, `end_date`),
	FOREIGN KEY (`queue_id`) REFERENCES `editorial_queues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `editorial_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`queue_id` text NOT NULL,
	`primary_term` text NOT NULL,
	`language` text NOT NULL,
	`brief` text NOT NULL,
	`kind` text NOT NULL,
	`priority` integer,
	`host` text NOT NULL,
	`suggested_page` text,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`feedback` text,
	`page` text,
	`published_on` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`queue_id`) REFERENCES `editorial_queues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `editorial_queue_tasks` ON `editorial_tasks` (`queue_id`);
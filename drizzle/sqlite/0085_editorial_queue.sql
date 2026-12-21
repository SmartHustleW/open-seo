CREATE TABLE `editorial_changes` (
	`queue_id` text NOT NULL,
	`version` integer NOT NULL,
	`action` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`queue_id`, `version`),
	FOREIGN KEY (`queue_id`) REFERENCES `editorial_queues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `editorial_drafts` (
	`task_id` text NOT NULL,
	`revision` integer NOT NULL,
	`draft` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`task_id`, `revision`),
	FOREIGN KEY (`task_id`) REFERENCES `editorial_tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `editorial_queues` (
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
CREATE UNIQUE INDEX `editorial_owner` ON `editorial_queues` (`project_id`,`user_id`,`property`);--> statement-breakpoint
CREATE INDEX `editorial_due` ON `editorial_queues` (`next_scan`);--> statement-breakpoint
CREATE INDEX `editorial_user` ON `editorial_queues` (`user_id`);--> statement-breakpoint
CREATE TABLE `editorial_scans` (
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
CREATE TABLE `editorial_tasks` (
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
CREATE INDEX `editorial_queue_tasks` ON `editorial_tasks` (`queue_id`);
CREATE TABLE `audit_document_items` (
	`page_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`target` text,
	PRIMARY KEY(`page_id`, `ordinal`),
	FOREIGN KEY (`page_id`) REFERENCES `audit_documents`(`page_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `audit_documents` (
	`page_id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`body` text NOT NULL,
	`truncated` integer NOT NULL,
	`partial_links` integer NOT NULL,
	`partial_schema` integer NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `audit_pages`(`id`) ON UPDATE no action ON DELETE cascade
);

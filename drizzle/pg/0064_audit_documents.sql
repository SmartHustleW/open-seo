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
ALTER TABLE "audit_document_items" ADD CONSTRAINT "audit_document_items_page_id_audit_documents_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."audit_documents"("page_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_documents" ADD CONSTRAINT "audit_documents_page_id_audit_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."audit_pages"("id") ON DELETE cascade ON UPDATE no action;
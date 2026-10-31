CREATE TABLE "marketing_section_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"page_id" uuid NOT NULL,
	"section_id" uuid,
	"block_type" "marketing_block_type" NOT NULL,
	"config" jsonb NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_pages" ADD COLUMN "draft_started_at" timestamp;--> statement-breakpoint
ALTER TABLE "marketing_section_drafts" ADD CONSTRAINT "marketing_section_drafts_page_id_marketing_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."marketing_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_section_drafts" ADD CONSTRAINT "marketing_section_drafts_section_id_marketing_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."marketing_sections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketing_section_drafts_page_sort_idx" ON "marketing_section_drafts" USING btree ("page_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_section_drafts_page_section_idx" ON "marketing_section_drafts" USING btree ("page_id","section_id");
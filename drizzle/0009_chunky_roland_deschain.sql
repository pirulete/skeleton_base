CREATE TABLE "content_translations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"field" text NOT NULL,
	"locale" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "content_translations_unique_idx" ON "content_translations" USING btree ("entity_type","entity_id","field","locale");--> statement-breakpoint
CREATE INDEX "content_translations_entity_idx" ON "content_translations" USING btree ("entity_type","entity_id","locale");
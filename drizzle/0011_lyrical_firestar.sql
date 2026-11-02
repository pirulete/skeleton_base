ALTER TABLE "uploaded_files" ADD COLUMN "sha256" varchar(64);--> statement-breakpoint
ALTER TABLE "uploaded_files" ADD COLUMN "exif_lat" double precision;--> statement-breakpoint
ALTER TABLE "uploaded_files" ADD COLUMN "exif_lng" double precision;--> statement-breakpoint
ALTER TABLE "uploaded_files" ADD COLUMN "exif_taken_at" timestamp;--> statement-breakpoint
ALTER TABLE "uploaded_files" ADD COLUMN "provenance" varchar(20) DEFAULT 'UNVERIFIED' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uploaded_files_sha256_unique" ON "uploaded_files" USING btree ("sha256") WHERE "uploaded_files"."sha256" is not null;
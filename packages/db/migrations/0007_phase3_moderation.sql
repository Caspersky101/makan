ALTER TYPE "public"."report_reason" ADD VALUE 'broker';--> statement-breakpoint
ALTER TYPE "public"."report_reason" ADD VALUE 'wrong_location';--> statement-breakpoint
ALTER TABLE "listing_media" ADD COLUMN "phash" text;--> statement-breakpoint
CREATE INDEX "listing_media_phash_idx" ON "listing_media" ("phash") WHERE "phash" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "listings_contact_phone_idx" ON "listings" ("contact_phone") WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "listings_pending_queue_idx" ON "listings" ("submitted_at") WHERE "status" = 'pending_review';
--> statement-breakpoint
-- One open report per person per listing.
CREATE UNIQUE INDEX "reports_open_per_reporter_uq" ON "reports" ("listing_id", "reporter_id") WHERE "status" = 'open' AND "reporter_id" IS NOT NULL;

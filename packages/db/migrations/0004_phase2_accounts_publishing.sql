ALTER TABLE "users" ALTER COLUMN "name" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "listings" ALTER COLUMN "title_ar" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "listings" ALTER COLUMN "price_egp" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "onboarded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "show_floor" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "location_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "location_verify_distance_m" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "location_verify_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
-- Drafts may be saved before a price is entered; anything past draft must carry one.
ALTER TABLE "listings" ADD CONSTRAINT "listings_price_required_chk" CHECK ("status" = 'draft' OR "price_egp" IS NOT NULL);
--> statement-breakpoint
-- Users created before onboarding existed already have a name: treat them as onboarded.
UPDATE "users" SET "onboarded_at" = "created_at" WHERE "onboarded_at" IS NULL AND "name" <> '';
--> statement-breakpoint
-- Location policy: the public pin is always the exact building (floor / unit can be hidden instead).
UPDATE "listings" SET "display_location" = "location", "location_precision" = 'exact' WHERE "location_precision" <> 'exact';
--> statement-breakpoint
CREATE INDEX "listings_owner_status_idx" ON "listings" ("owner_user_id", "status", "updated_at" DESC);

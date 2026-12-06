-- Daily-rental calendar: one listing cannot have overlapping availability ranges.
ALTER TABLE "listing_availability"
  ADD CONSTRAINT "listing_availability_no_overlap"
  EXCLUDE USING gist ("listing_id" WITH =, "date_range" WITH &&);
--> statement-breakpoint
-- A payment plan belongs to exactly one of: a project or a listing.
ALTER TABLE "payment_plans"
  ADD CONSTRAINT "payment_plans_owner_chk" CHECK (num_nonnulls("project_id", "listing_id") = 1);
--> statement-breakpoint
-- Promotions must end after they start.
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_period_chk" CHECK ("ends_at" > "starts_at");
--> statement-breakpoint
-- Basic sanity on listing numbers.
ALTER TABLE "listings" ADD CONSTRAINT "listings_price_chk" CHECK ("price_egp" > 0);
--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_down_payment_pct_chk"
  CHECK ("down_payment_pct" IS NULL OR ("down_payment_pct" >= 0 AND "down_payment_pct" <= 100));

CREATE TYPE "public"."contact_verdict" AS ENUM('owner', 'broker', 'no_answer');--> statement-breakpoint
CREATE TABLE "contact_feedback" (
	"listing_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"verdict" "contact_verdict" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_feedback_listing_id_user_id_pk" PRIMARY KEY("listing_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "contact_feedback" ADD CONSTRAINT "contact_feedback_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_feedback" ADD CONSTRAINT "contact_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_feedback_listing_idx" ON "contact_feedback" USING btree ("listing_id","verdict");
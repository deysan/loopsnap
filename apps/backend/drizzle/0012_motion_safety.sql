CREATE TABLE "post_report" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"post_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_report_user_id_post_id_unique" UNIQUE("user_id","post_id"),
	CONSTRAINT "post_report_reason_known" CHECK ("post_report"."reason" in ('sexual', 'violence', 'hate', 'person_without_consent', 'other'))
);
--> statement-breakpoint
ALTER TABLE "animation" ADD COLUMN "check_result" text;--> statement-breakpoint
ALTER TABLE "animation" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "animation" ADD COLUMN "check_categories" text[];--> statement-breakpoint
ALTER TABLE "post_report" ADD CONSTRAINT "post_report_post_id_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_report" ADD CONSTRAINT "post_report_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_report_post_id_idx" ON "post_report" USING btree ("post_id");--> statement-breakpoint
ALTER TABLE "animation" ADD CONSTRAINT "animation_check_result_known" CHECK ("animation"."check_result" in ('allowed', 'refused', 'unreachable', 'not_needed'));--> statement-breakpoint
ALTER TABLE "animation" ADD CONSTRAINT "animation_checked_at_matches" CHECK (("animation"."check_result" is not null and "animation"."check_result" <> 'not_needed') = ("animation"."checked_at" is not null));
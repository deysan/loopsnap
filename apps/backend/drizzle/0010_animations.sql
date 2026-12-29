CREATE TABLE "animation" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" text NOT NULL,
	"source_image" text NOT NULL,
	"preset" text NOT NULL,
	"prompt" text,
	"provider" text NOT NULL,
	"model" text,
	"provider_job_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"mp4_key" text,
	"gif_key" text,
	"poster_key" text,
	"reserved_cost_usd" numeric(10, 6) NOT NULL,
	"billed_cost_usd" numeric(10, 6),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_reason" text,
	CONSTRAINT "animation_preset_known" CHECK ("animation"."preset" in ('subtle_motion', 'slow_zoom', 'parallax', 'water_and_sky', 'custom_prompt')),
	CONSTRAINT "animation_status_known" CHECK ("animation"."status" in ('queued', 'processing', 'succeeded', 'failed', 'canceled')),
	CONSTRAINT "animation_closed_reason_known" CHECK ("animation"."closed_reason" in ('shared', 'discarded', 'expired')),
	CONSTRAINT "animation_prompt_matches_preset" CHECK (case when "animation"."preset" = 'custom_prompt' then "animation"."prompt" is not null and "animation"."prompt" ~ '[^[:space:]]' else "animation"."prompt" is null end),
	CONSTRAINT "animation_error_matches_status" CHECK (("animation"."status" = 'failed') = ("animation"."error" is not null)),
	CONSTRAINT "animation_started" CHECK ("animation"."status" not in ('processing', 'succeeded') or "animation"."started_at" is not null),
	CONSTRAINT "animation_finished_matches_status" CHECK (("animation"."status" in ('succeeded', 'failed', 'canceled')) = ("animation"."finished_at" is not null)),
	CONSTRAINT "animation_closed_complete" CHECK (("animation"."closed_at" is null) = ("animation"."closed_reason" is null) and ("animation"."closed_at" is null or "animation"."status" = 'succeeded')),
	CONSTRAINT "animation_files_together" CHECK (num_nulls("animation"."mp4_key", "animation"."gif_key", "animation"."poster_key") in (0, 3)),
	CONSTRAINT "animation_files_match_status" CHECK (case when "animation"."status" <> 'succeeded' then "animation"."mp4_key" is null when "animation"."closed_reason" is null or "animation"."closed_reason" = 'shared' then "animation"."mp4_key" is not null else true end),
	CONSTRAINT "animation_costs_not_negative" CHECK ("animation"."reserved_cost_usd" >= 0 and "animation"."reserved_cost_usd" < 'NaN' and ("animation"."billed_cost_usd" is null or ("animation"."billed_cost_usd" >= 0 and "animation"."billed_cost_usd" < 'NaN')))
);
--> statement-breakpoint
CREATE TABLE "motion_consent" (
	"user_id" text NOT NULL,
	"version" integer NOT NULL,
	"agreed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "motion_consent_pk" PRIMARY KEY("user_id","version"),
	CONSTRAINT "motion_consent_version_positive" CHECK ("motion_consent"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "media_type" text DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "animation_id" uuid;--> statement-breakpoint
ALTER TABLE "animation" ADD CONSTRAINT "animation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "motion_consent" ADD CONSTRAINT "motion_consent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "animation_user_id_open_unique" ON "animation" USING btree ("user_id") WHERE ("animation"."status" in ('queued', 'processing') or ("animation"."status" = 'succeeded' and "animation"."closed_at" is null));--> statement-breakpoint
CREATE INDEX "animation_user_id_created_at_idx" ON "animation" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "animation_created_at_idx" ON "animation" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "animation_status_idx" ON "animation" USING btree ("status");--> statement-breakpoint
CREATE INDEX "animation_source_image_idx" ON "animation" USING btree ("source_image");--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_animation_id_animation_id_fk" FOREIGN KEY ("animation_id") REFERENCES "public"."animation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_animation_id_unique" UNIQUE("animation_id");--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_media_type_known" CHECK ("post"."media_type" in ('image', 'animation'));--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_animation_matches_media_type" CHECK (("post"."media_type" = 'animation') = ("post"."animation_id" is not null));
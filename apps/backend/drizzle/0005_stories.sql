CREATE TABLE "story" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" text NOT NULL,
	"image" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_expires_at_idx" ON "story" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "story_user_id_idx" ON "story" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "story_image_idx" ON "story" USING btree ("image");--> statement-breakpoint
CREATE INDEX "user_image_idx" ON "user" USING btree ("image");--> statement-breakpoint
CREATE INDEX "post_image_idx" ON "post" USING btree ("image");
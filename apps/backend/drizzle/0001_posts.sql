CREATE TABLE "post" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" text NOT NULL,
	"image" text NOT NULL,
	"caption" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_caption_not_blank" CHECK ("post"."caption" ~ '[^[:space:]]')
);
--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_created_at_id_idx" ON "post" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "post_user_id_created_at_idx" ON "post" USING btree ("user_id","created_at");
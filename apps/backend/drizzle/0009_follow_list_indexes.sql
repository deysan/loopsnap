DROP INDEX "follow_following_id_idx";--> statement-breakpoint
CREATE INDEX "follow_follower_id_created_at_idx" ON "follow" USING btree ("follower_id","created_at","following_id");--> statement-breakpoint
CREATE INDEX "follow_following_id_created_at_idx" ON "follow" USING btree ("following_id","created_at","follower_id");
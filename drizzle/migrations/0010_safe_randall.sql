ALTER TABLE "feedback" ALTER COLUMN "status" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "feedback_type" varchar(30) NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "page_url" varchar(2048) NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "ip_hash" varchar(64) NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "telegram_sent_at" timestamp;--> statement-breakpoint
CREATE INDEX "idx_feedback_status_created_at" ON "feedback" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_feedback_ip_hash_created_at" ON "feedback" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "idx_feedback_page_type_created_at" ON "feedback" USING btree ("page_type","created_at");--> statement-breakpoint
ALTER TABLE "feedback" DROP COLUMN "reporter_email";--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_page_type_check" CHECK ("feedback"."page_type" in ('comparison', 'package', 'category', 'general', 'not_found'));--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_type_check" CHECK ("feedback"."feedback_type" in ('inaccuracy', 'bug', 'suggestion', 'package_request', 'other'));--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_status_check" CHECK ("feedback"."status" in ('new', 'reviewed', 'fixed', 'dismissed'));--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_message_length_check" CHECK (char_length(btrim("feedback"."message")) between 10 and 2000);
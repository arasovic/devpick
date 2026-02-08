CREATE TABLE "candidates" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"discovery_source" varchar(50) NOT NULL,
	"suggested_category" varchar(255),
	"npm_popularity" integer,
	"npm_quality" integer,
	"weekly_downloads" integer,
	"stars" integer,
	"repository_url" varchar(500),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"discovered_at" timestamp DEFAULT now(),
	"reviewed_at" timestamp,
	"batch_id" varchar(50),
	"reject_reason" varchar(255)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_candidates_name" ON "candidates" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_candidates_status" ON "candidates" USING btree ("status");
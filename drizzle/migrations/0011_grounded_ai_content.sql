CREATE TABLE "package_grounding" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"package_version" varchar(100) NOT NULL,
	"source_kind" varchar(20) NOT NULL,
	"source_url" varchar(1000),
	"source_text" text NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "package_grounding_package_id_unique" UNIQUE("package_id"),
	CONSTRAINT "package_grounding_source_kind_check" CHECK ("package_grounding"."source_kind" in ('npm_readme', 'github_readme'))
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "grounding_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "comparisons" ADD COLUMN "grounding_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "package_ai_content" ADD COLUMN "grounding_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "package_ai_content" ADD COLUMN "grounded_facts" jsonb;--> statement-breakpoint
ALTER TABLE "packages" ADD COLUMN "repository_directory" varchar(500);--> statement-breakpoint
ALTER TABLE "package_grounding" ADD CONSTRAINT "package_grounding_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;
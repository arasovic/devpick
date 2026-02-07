CREATE TABLE "bundle_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer,
	"version" varchar(100),
	"min_size_bytes" integer,
	"gzip_size_bytes" integer,
	"install_size_bytes" integer,
	"dependency_count" integer,
	"fetched_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(255) NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "comparisons" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_a_id" integer,
	"package_b_id" integer,
	"slug" varchar(500) NOT NULL,
	"verdict_text" text,
	"comparison_data" jsonb,
	"version_a" varchar(100),
	"version_b" varchar(100),
	"ai_model" varchar(100),
	"generated_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "comparisons_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "daily_downloads" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer,
	"day" date NOT NULL,
	"downloads" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ecosystems" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"registry_url" varchar(500),
	"icon" varchar(50),
	"enabled" boolean DEFAULT true,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "ecosystems_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" serial PRIMARY KEY NOT NULL,
	"page_slug" varchar(500) NOT NULL,
	"page_type" varchar(50) NOT NULL,
	"message" text NOT NULL,
	"reporter_email" varchar(255),
	"status" varchar(20) DEFAULT 'new',
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "github_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer,
	"stars" integer,
	"forks" integer,
	"open_issues" integer,
	"subscribers" integer,
	"last_push" timestamp,
	"language" varchar(50),
	"topics" text[],
	"archived" boolean,
	"fetched_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "monthly_downloads" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer,
	"month" date NOT NULL,
	"downloads" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "package_ai_content" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer,
	"when_to_use" text,
	"when_not_to_use" text,
	"summary" text,
	"version_when_generated" varchar(100),
	"ai_model" varchar(100),
	"generated_at" timestamp,
	CONSTRAINT "package_ai_content_package_id_unique" UNIQUE("package_id")
);
--> statement-breakpoint
CREATE TABLE "package_categories" (
	"package_id" integer NOT NULL,
	"category_id" integer NOT NULL,
	"rank" integer,
	CONSTRAINT "package_categories_package_id_category_id_pk" PRIMARY KEY("package_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" serial PRIMARY KEY NOT NULL,
	"ecosystem_id" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"display_name" varchar(255),
	"description" text,
	"latest_version" varchar(100),
	"license" varchar(50),
	"homepage" varchar(500),
	"repository_url" varchar(500),
	"github_owner" varchar(255),
	"github_repo" varchar(255),
	"registry_keywords" text[],
	"first_published" timestamp,
	"last_published" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "bundle_stats" ADD CONSTRAINT "bundle_stats_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_package_a_id_packages_id_fk" FOREIGN KEY ("package_a_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_package_b_id_packages_id_fk" FOREIGN KEY ("package_b_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_downloads" ADD CONSTRAINT "daily_downloads_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_stats" ADD CONSTRAINT "github_stats_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_downloads" ADD CONSTRAINT "monthly_downloads_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_ai_content" ADD CONSTRAINT "package_ai_content_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_categories" ADD CONSTRAINT "package_categories_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_categories" ADD CONSTRAINT "package_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packages" ADD CONSTRAINT "packages_ecosystem_id_ecosystems_id_fk" FOREIGN KEY ("ecosystem_id") REFERENCES "public"."ecosystems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_comparisons_packages" ON "comparisons" USING btree ("package_a_id","package_b_id");--> statement-breakpoint
CREATE INDEX "idx_comparisons_slug" ON "comparisons" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_daily_downloads_pkg_day" ON "daily_downloads" USING btree ("package_id","day");--> statement-breakpoint
CREATE INDEX "idx_daily_downloads_pkg_day" ON "daily_downloads" USING btree ("package_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_monthly_downloads_pkg_month" ON "monthly_downloads" USING btree ("package_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_packages_ecosystem_name" ON "packages" USING btree ("ecosystem_id","name");--> statement-breakpoint
CREATE INDEX "idx_packages_name" ON "packages" USING btree ("name");
CREATE TABLE "package_facts" (
	"id" serial PRIMARY KEY NOT NULL,
	"package_id" integer NOT NULL,
	"package_version" varchar(100) NOT NULL,
	"grounding_fingerprint" varchar(64) NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"span_algorithm_version" varchar(50) NOT NULL,
	"fact_schema_version" varchar(50) NOT NULL,
	"extraction_model" varchar(200) NOT NULL,
	"extraction_prompt_version" varchar(50) NOT NULL,
	"verification_model" varchar(200) NOT NULL,
	"verification_prompt_version" varchar(50) NOT NULL,
	"facts" jsonb NOT NULL,
	"verified_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "package_facts_package_id_unique" UNIQUE("package_id")
);
--> statement-breakpoint
ALTER TABLE "package_facts" ADD CONSTRAINT "package_facts_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_package_facts_package_version" ON "package_facts" USING btree ("package_version");
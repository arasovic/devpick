DROP TABLE "package_grounding" CASCADE;--> statement-breakpoint
ALTER TABLE "categories" DROP COLUMN "grounding_fingerprint";--> statement-breakpoint
ALTER TABLE "comparisons" DROP COLUMN "grounding_fingerprint";--> statement-breakpoint
ALTER TABLE "package_ai_content" DROP COLUMN "grounding_fingerprint";--> statement-breakpoint
ALTER TABLE "package_ai_content" DROP COLUMN "grounded_facts";--> statement-breakpoint
ALTER TABLE "package_facts" DROP COLUMN "grounding_fingerprint";
DROP INDEX "idx_comparisons_slug";--> statement-breakpoint
DROP INDEX "idx_daily_downloads_pkg_day";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_bundle_stats_pkg" ON "bundle_stats" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_github_stats_pkg" ON "github_stats" USING btree ("package_id");
import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { writeFileSync } from "node:fs";
import { requireEnv } from "./lib/env";

const sql = neon(requireEnv("DATABASE_URL"));

function formatDate(date: string | Date): string {
  return new Date(date).toISOString().split("T")[0];
}

async function main() {
  const dates: Record<string, string> = {};

  const [comparisons, packages, categories, compMaxDate, pkgMaxDate] = await Promise.all([
    sql`
      SELECT slug, COALESCE(generated_at, updated_at, created_at) as last_modified
      FROM comparisons
      WHERE comparison_data IS NOT NULL
    `,
    sql`
      SELECT p.name, COALESCE(ai.generated_at, p.updated_at, p.created_at) as last_modified
      FROM packages p
      LEFT JOIN package_ai_content ai ON ai.package_id = p.id
      WHERE p.id IN (
        SELECT DISTINCT package_a_id FROM comparisons WHERE comparison_data IS NOT NULL
        UNION
        SELECT DISTINCT package_b_id FROM comparisons WHERE comparison_data IS NOT NULL
      )
    `,
    sql`
      SELECT slug, COALESCE(generated_at, created_at) as last_modified
      FROM categories
    `,
    sql`
      SELECT MAX(COALESCE(generated_at, updated_at, created_at)) as max_date
      FROM comparisons
      WHERE comparison_data IS NOT NULL
    `,
    sql`
      SELECT MAX(COALESCE(ai.generated_at, p.updated_at, p.created_at)) as max_date
      FROM packages p
      LEFT JOIN package_ai_content ai ON ai.package_id = p.id
    `,
  ]);

  for (const row of comparisons) {
    dates[`/${row.slug}`] = formatDate(row.last_modified);
  }

  for (const row of packages) {
    dates[`/pkg/${row.name}`] = formatDate(row.last_modified);
  }

  for (const row of categories) {
    dates[`/best/${row.slug}`] = formatDate(row.last_modified);
  }

  const compMax = compMaxDate[0]?.max_date;
  const pkgMax = pkgMaxDate[0]?.max_date;
  if (compMax) {
    dates["/"] = formatDate(compMax);
    dates["/comparisons"] = formatDate(compMax);
  }
  if (pkgMax) {
    dates["/packages"] = formatDate(pkgMax);
  }
  dates["/about"] = "2026-02-15";

  writeFileSync("sitemap-dates.json", JSON.stringify(dates, null, 2));
  console.log(`Generated sitemap dates for ${Object.keys(dates).length} pages`);
}

main().catch((err) => {
  console.error("generate-sitemap-dates failed:", err);
  process.exit(1);
});

import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { writeFileSync } from "node:fs";

const sql = neon(process.env.DATABASE_URL!);

function formatDate(date: string | Date): string {
  return new Date(date).toISOString().split("T")[0];
}

async function main() {
  const dates: Record<string, string> = {};

  const [comparisons, packages, categories] = await Promise.all([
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

  writeFileSync("sitemap-dates.json", JSON.stringify(dates, null, 2));
  console.log(`Generated sitemap dates for ${Object.keys(dates).length} pages`);
}

main();

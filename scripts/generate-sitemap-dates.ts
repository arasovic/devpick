import "dotenv/config";
import { writeFileSync } from "node:fs";
import { getBuildData } from "../src/lib/build-data";

function latest(dates: (Date | null)[]): Date | null {
  return dates.reduce((max, date) => (date && (!max || date > max) ? date : max), null);
}

async function main() {
  const data = await getBuildData();
  const dates: Record<string, string> = {};
  const setDate = (path: string, date: Date | null) => {
    if (date) dates[path] = date.toISOString().split("T")[0];
  };

  const comparisons = data.comparisons
    .filter((comparison) => comparison.comparisonData != null)
    .map((row) => ({ ...row, lastModified: row.generatedAt ?? row.updatedAt ?? row.createdAt }));
  const aiByPackage = new Map(data.packageAiContent.map((ai) => [ai.packageId, ai]));
  const packages = data.packages.map(({ id, name, updatedAt, createdAt }) => ({
    id,
    name,
    lastModified: aiByPackage.get(id)?.generatedAt ?? updatedAt ?? createdAt,
  }));
  const comparedIds = new Set(comparisons.flatMap((row) => [row.packageAId, row.packageBId]));

  for (const { slug, lastModified } of comparisons) setDate(`/${slug}`, lastModified);
  for (const { id, name, lastModified } of packages) {
    if (comparedIds.has(id)) setDate(`/pkg/${name}`, lastModified);
  }
  for (const category of data.categories) {
    setDate(`/best/${category.slug}`, category.generatedAt ?? category.createdAt);
  }

  const comparisonsDate = latest(comparisons.map(({ lastModified }) => lastModified));
  setDate("/", comparisonsDate);
  setDate("/comparisons", comparisonsDate);
  setDate("/packages", latest(packages.map(({ lastModified }) => lastModified)));
  dates["/about"] = "2026-02-15";

  writeFileSync("sitemap-dates.json", JSON.stringify(dates, null, 2));
  console.log(`Generated sitemap dates for ${Object.keys(dates).length} pages`);
}

main().catch((err) => {
  console.error("generate-sitemap-dates failed:", err);
  process.exit(1);
});

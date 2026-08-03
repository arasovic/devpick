import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

interface SeedData {
  categories: Array<{
    slug: string;
    packages: string[];
  }>;
}

const seedData = JSON.parse(readFileSync("data/seed-packages.json", "utf8")) as SeedData;
// sitemap-dates.json is a DB-generated artifact (gitignored); skip the
// cross-check when it is absent (e.g. fresh CI checkout).
const sitemapDates = (
  existsSync("sitemap-dates.json") ? JSON.parse(readFileSync("sitemap-dates.json", "utf8")) : {}
) as Record<string, string>;

const seededPackages = new Set(seedData.categories.flatMap((category) => category.packages));
const sitemapPackages = Object.keys(sitemapDates)
  .filter((path) => path.startsWith("/pkg/"))
  .map((path) => path.slice("/pkg/".length));

const missingFromSeed = sitemapPackages
  .filter((packageName) => !seededPackages.has(packageName))
  .sort();

assert.deepEqual(missingFromSeed, []);

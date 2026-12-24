import * as readline from "node:readline";
import { and, eq, inArray, sql } from "drizzle-orm";
import { makeComparisonSlug } from "../../../src/lib/comparison-slug";
import { packageCategoryOrder, weeklyDownloadsWindow } from "../../../src/lib/downloads";
import {
  bundleStats,
  categories,
  comparisons,
  dailyDownloads,
  githubStats,
  packageCategories,
  packages,
} from "../../../src/lib/schema";
import { getEffectiveTier, getPackageOverride } from "./ai-overrides";
import { delay } from "../api";
import type { PackageData } from "./prompts";
import { loadReadmeExcerpt, type ReadmeExcerpt } from "./readme-excerpt";

export type GenerationDb = (typeof import("../db"))["db"];

export interface GenerationArgs {
  dryRun: boolean;
  force: boolean;
  yes: boolean;
  tierFilter: string | null;
  only: Set<string>;
}

const GENERATION_FLAGS = new Set(["--", "--dry-run", "--force-regenerate", "--yes", "--legacy"]);
const ONLY_VALUES = new Set(["comparisons", "packages", "categories"]);

export function assertKnownGenerationArgs(args: string[]): void {
  for (const arg of args) {
    if (GENERATION_FLAGS.has(arg) || arg.startsWith("--tier=")) continue;
    if (arg.startsWith("--only=")) {
      const unknown = arg
        .slice("--only=".length)
        .split(",")
        .filter((value) => !ONLY_VALUES.has(value));
      if (unknown.length > 0) {
        throw new Error(
          `--only accepts comparisons, packages, categories; got "${unknown.join(",")}"`
        );
      }
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
}

export function parseGenerationArgs(args: string[]): GenerationArgs {
  return {
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force-regenerate"),
    yes: args.includes("--yes"),
    tierFilter: args.find((arg) => arg.startsWith("--tier="))?.split("=")[1] ?? null,
    only: new Set(
      args
        .find((arg) => arg.startsWith("--only="))
        ?.split("=")[1]
        ?.split(",") ?? []
    ),
  };
}

export function elapsed(start: number): string {
  const ms = Date.now() - start;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export async function confirm(message: string, yes: boolean): Promise<boolean> {
  if (yes) return true;

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${message} [y/N] `, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === "y");
    });
  });
}

export async function dbRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt === retries) throw error;
      console.warn(`    ↳ DB query failed, retrying (${attempt + 1}/${retries})...`);
      await delay(1000 * (attempt + 1));
    }
  }
}

export async function getWeeklyDownloadMap(
  db: GenerationDb,
  packageIds: number[]
): Promise<Map<number, number>> {
  if (packageIds.length === 0) return new Map();

  const rows = await db
    .select({
      packageId: dailyDownloads.packageId,
      downloads: sql<number>`sum(${dailyDownloads.downloads})`.mapWith(Number),
    })
    .from(dailyDownloads)
    .where(and(inArray(dailyDownloads.packageId, packageIds), weeklyDownloadsWindow))
    .groupBy(dailyDownloads.packageId);

  const totals = new Map<number, number>();
  for (const row of rows) {
    if (row.packageId !== null) totals.set(row.packageId, row.downloads);
  }
  return totals;
}

export type PackageRowForData = Pick<
  typeof packages.$inferSelect,
  | "id"
  | "name"
  | "description"
  | "latestVersion"
  | "license"
  | "unpackedSize"
  | "deprecated"
  | "githubOwner"
  | "githubRepo"
>;

const readmeByPackageVersion = new Map<string, Promise<ReadmeExcerpt>>();

function loadReadmeOnce(pkgRow: PackageRowForData): Promise<ReadmeExcerpt> {
  const key = `${pkgRow.name}@${pkgRow.latestVersion}`;
  const cached = readmeByPackageVersion.get(key);
  if (cached) return cached;
  const readme = loadReadmeExcerpt(pkgRow);
  readmeByPackageVersion.set(key, readme);
  readme.catch(() => readmeByPackageVersion.delete(key));
  return readme;
}

export async function getPackageData(
  db: GenerationDb,
  pkgRow: PackageRowForData,
  weeklyDownloadsByPackage: Map<number, number>
): Promise<PackageData> {
  const [gh, bundle, cats] = await dbRetry(() =>
    Promise.all([
      db.select().from(githubStats).where(eq(githubStats.packageId, pkgRow.id)).limit(1),
      db.select().from(bundleStats).where(eq(bundleStats.packageId, pkgRow.id)).limit(1),
      db
        .select({ name: categories.name })
        .from(packageCategories)
        .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
        .where(eq(packageCategories.packageId, pkgRow.id))
        .orderBy(packageCategoryOrder),
    ])
  );

  return {
    name: pkgRow.name,
    description: pkgRow.description,
    latestVersion: pkgRow.latestVersion,
    license: pkgRow.license,
    weeklyDownloads: weeklyDownloadsByPackage.get(pkgRow.id) ?? null,
    stars: gh[0]?.stars ?? null,
    forks: gh[0]?.forks ?? null,
    openIssues: gh[0]?.openIssues ?? null,
    lastPush: gh[0]?.lastPush ?? null,
    unpackedSize: pkgRow.unpackedSize,
    gzipSizeBytes: bundle[0]?.gzipSizeBytes ?? null,
    topics: gh[0]?.topics ?? null,
    categoryNames: cats.map((c) => c.name),
    deprecated: pkgRow.deprecated,
    archived: gh[0]?.archived ?? null,
    readme: await loadReadmeOnce(pkgRow),
  };
}

export async function ensureComparisonPairs(db: GenerationDb): Promise<number> {
  let t = Date.now();
  console.info("  Fetching categories...");
  const catRows = await db.select().from(categories);
  console.info(`  ${catRows.length} categories fetched (${elapsed(t)})`);

  const pairMap = new Map<string, { aId: number; bId: number; slug: string }>();

  console.info("  Building pairs per category...");
  for (const cat of catRows) {
    const pkgRows = await db
      .select({ id: packages.id, name: packages.name })
      .from(packageCategories)
      .innerJoin(packages, eq(packageCategories.packageId, packages.id))
      .where(eq(packageCategories.categoryId, cat.id));

    let catPairs = 0;
    for (let i = 0; i < pkgRows.length; i++) {
      for (let j = i + 1; j < pkgRows.length; j++) {
        const [a, b] =
          pkgRows[i].name < pkgRows[j].name ? [pkgRows[i], pkgRows[j]] : [pkgRows[j], pkgRows[i]];

        const key = `${a.id}:${b.id}`;
        if (!pairMap.has(key)) {
          pairMap.set(key, { aId: a.id, bId: b.id, slug: makeComparisonSlug(a.name, b.name) });
          catPairs++;
        }
      }
    }
    console.info(`    ${cat.slug}: ${pkgRows.length} pkgs → ${catPairs} new pairs`);
  }

  const allPairs = Array.from(pairMap.values());
  console.info(`  Total unique pairs: ${allPairs.length}`);

  t = Date.now();
  const BATCH = 50;
  for (let i = 0; i < allPairs.length; i += BATCH) {
    const batch = allPairs.slice(i, i + BATCH);
    await db
      .insert(comparisons)
      .values(batch.map((p) => ({ packageAId: p.aId, packageBId: p.bId, slug: p.slug })))
      .onConflictDoNothing({ target: [comparisons.packageAId, comparisons.packageBId] });
    console.info(
      `  Inserted batch ${Math.floor(i / BATCH) + 1}/${Math.ceil(allPairs.length / BATCH)} (${elapsed(t)})`
    );
  }

  return allPairs.length;
}

function matchesTier(tier: string | undefined, filter: string): boolean {
  if (filter === "default") return !tier || tier === "default";
  return tier === filter;
}

export async function filterStaleByTier<
  Comparison extends { packageAId: number | null; packageBId: number | null },
  Category extends { id: number },
>(
  db: GenerationDb,
  tierFilter: string,
  stale: { comparisons: Comparison[]; packageIds: number[]; categories: Category[] }
): Promise<{ comparisons: Comparison[]; packageIds: number[]; categories: Category[] }> {
  const t = Date.now();
  console.info(`\n  Filtering by tier: ${tierFilter}`);
  const [allPkgRows, catPkgs] = await Promise.all([
    db.select({ id: packages.id, name: packages.name }).from(packages),
    db
      .select({ categoryId: packageCategories.categoryId, name: packages.name })
      .from(packageCategories)
      .innerJoin(packages, eq(packageCategories.packageId, packages.id)),
  ]);
  const nameById = new Map(allPkgRows.map((p) => [p.id, p.name]));
  const catPkgNames = new Map<number, string[]>();
  for (const row of catPkgs) {
    const names = catPkgNames.get(row.categoryId) ?? [];
    names.push(row.name);
    catPkgNames.set(row.categoryId, names);
  }

  const filtered = {
    comparisons: stale.comparisons.filter((row) => {
      const nameA = row.packageAId === null ? undefined : nameById.get(row.packageAId);
      const nameB = row.packageBId === null ? undefined : nameById.get(row.packageBId);
      if (!nameA || !nameB) return false;
      return matchesTier(getEffectiveTier([nameA, nameB]), tierFilter);
    }),
    packageIds: stale.packageIds.filter((id) => {
      const name = nameById.get(id);
      if (!name) return false;
      return matchesTier(getPackageOverride(name)?.tier, tierFilter);
    }),
    categories: stale.categories.filter((cat) => {
      const names = catPkgNames.get(cat.id) ?? [];
      if (names.length === 0) return false;
      return matchesTier(getEffectiveTier(names), tierFilter);
    }),
  };

  console.info(
    `  Comparisons:  ${stale.comparisons.length} stale → ${filtered.comparisons.length} matching`
  );
  console.info(
    `  Packages:     ${stale.packageIds.length} stale → ${filtered.packageIds.length} matching`
  );
  console.info(
    `  Categories:   ${stale.categories.length} stale → ${filtered.categories.length} matching`
  );
  console.info(`  (${elapsed(t)})`);
  return filtered;
}

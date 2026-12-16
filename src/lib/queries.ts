import { eq, asc, sql } from "drizzle-orm";
import { extractCriteria } from "./comparison-criteria";
import { db, warmupDb } from "./db";
import * as s from "./schema";
import type {
  PackageWithStats,
  PackagePageData,
  ComparisonPageData,
  CategoryPageData,
  SearchIndexItem,
  MonthlyDownloadPoint,
  HomePageData,
  TopComparisonData,
  TopPackageData,
} from "./types";

type GithubRow = typeof s.githubStats.$inferSelect;
type BundleRow = typeof s.bundleStats.$inferSelect;
type AiRow = typeof s.packageAiContent.$inferSelect;
type PackageRow = typeof s.packages.$inferSelect;
type ComparisonRow = typeof s.comparisons.$inferSelect;
type PairedComparisonRow = ComparisonRow & { packageAId: number; packageBId: number };

interface EnrichmentMaps {
  github: Map<number, GithubRow>;
  bundle: Map<number, BundleRow>;
  ai: Map<number, AiRow>;
  categories: Map<number, { slug: string; name: string }[]>;
  weeklyDownloads: Map<number, number>;
}

function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined;
  return () => {
    if (!promise) {
      promise = warmupDb()
        .then(fn)
        .catch((err) => {
          promise = undefined;
          throw err;
        });
    }
    return promise;
  };
}

const getCachedEnrichments = once(async (): Promise<EnrichmentMaps> => {
  const [githubRows, bundleRows, aiRows, catRows, weeklyRows] = await Promise.all([
    db.select().from(s.githubStats),
    db.select().from(s.bundleStats),
    db.select().from(s.packageAiContent),
    db
      .select({
        packageId: s.packageCategories.packageId,
        slug: s.categories.slug,
        name: s.categories.name,
      })
      .from(s.packageCategories)
      .innerJoin(s.categories, eq(s.packageCategories.categoryId, s.categories.id))
      .orderBy(asc(s.packageCategories.categoryId)),
    db
      .select({
        packageId: s.dailyDownloads.packageId,
        total: sql`cast(sum(${s.dailyDownloads.downloads}) as bigint)`.mapWith(Number),
      })
      .from(s.dailyDownloads)
      .where(
        sql`${s.dailyDownloads.day} > (select max(${s.dailyDownloads.day}) from ${s.dailyDownloads}) - 7`
      )
      .groupBy(s.dailyDownloads.packageId),
  ]);

  const github = new Map<number, GithubRow>();
  for (const row of githubRows) {
    if (row.packageId != null) github.set(row.packageId, row);
  }

  const bundle = new Map<number, BundleRow>();
  for (const row of bundleRows) {
    if (row.packageId != null) bundle.set(row.packageId, row);
  }

  const ai = new Map<number, AiRow>();
  for (const row of aiRows) {
    if (row.packageId != null) ai.set(row.packageId, row);
  }

  const categories = new Map<number, { slug: string; name: string }[]>();
  for (const row of catRows) {
    const list = categories.get(row.packageId) ?? [];
    list.push({ slug: row.slug, name: row.name });
    categories.set(row.packageId, list);
  }

  const weeklyDownloads = new Map<number, number>();
  for (const row of weeklyRows) {
    if (row.packageId != null) weeklyDownloads.set(row.packageId, row.total);
  }

  return { github, bundle, ai, categories, weeklyDownloads };
});

const getCachedPackages = once(() => db.select().from(s.packages).orderBy(asc(s.packages.name)));
const getCachedComparisons = once(() =>
  db.select().from(s.comparisons).orderBy(asc(s.comparisons.slug))
);
const getCachedPkgCats = once(() =>
  db.select().from(s.packageCategories).orderBy(asc(s.packageCategories.rank))
);
const getCachedCategories = once(async () => {
  const [allCats, allPkgCats] = await Promise.all([
    db.select().from(s.categories).orderBy(asc(s.categories.slug)),
    getCachedPkgCats(),
  ]);
  const usedCategoryIds = new Set(allPkgCats.map((pc) => pc.categoryId));
  return allCats.filter((cat) => usedCategoryIds.has(cat.id));
});

export const getCachedMonthlyDownloads = once(() => getMonthlyDownloads());

export const getCachedFooterCategories = once(async () => {
  const [allCats, allPkgCats] = await Promise.all([getCachedCategories(), getCachedPkgCats()]);
  const countMap = new Map<number, number>();
  for (const pc of allPkgCats) {
    countMap.set(pc.categoryId, (countMap.get(pc.categoryId) ?? 0) + 1);
  }
  return allCats
    .map((c) => ({ slug: c.slug, name: c.name, count: countMap.get(c.id) ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
});

function isPairedComparison(comparison: ComparisonRow): comparison is PairedComparisonRow {
  return comparison.packageAId != null && comparison.packageBId != null;
}

function combinedPopularity(comparison: PairedComparisonRow, maps: EnrichmentMaps) {
  return {
    totalDownloads:
      (maps.weeklyDownloads.get(comparison.packageAId) ?? 0) +
      (maps.weeklyDownloads.get(comparison.packageBId) ?? 0),
    totalStars:
      (maps.github.get(comparison.packageAId)?.stars ?? 0) +
      (maps.github.get(comparison.packageBId)?.stars ?? 0),
  };
}

function assemblePackage(pkg: PackageRow, maps: EnrichmentMaps): PackageWithStats {
  const gh = maps.github.get(pkg.id);
  const bu = maps.bundle.get(pkg.id);
  const aiContent = maps.ai.get(pkg.id);

  return {
    id: pkg.id,
    name: pkg.name,
    displayName: pkg.displayName,
    description: pkg.description,
    latestVersion: pkg.latestVersion,
    license: pkg.license,
    homepage: pkg.homepage,
    repositoryUrl: pkg.repositoryUrl,
    unpackedSize: pkg.unpackedSize,
    deprecated: pkg.deprecated,
    firstPublished: pkg.firstPublished,
    lastPublished: pkg.lastPublished,
    github: gh
      ? {
          stars: gh.stars,
          forks: gh.forks,
          openIssues: gh.openIssues,
          lastPush: gh.lastPush,
          language: gh.language,
          topics: gh.topics,
          archived: gh.archived,
        }
      : null,
    bundle: bu
      ? {
          minSizeBytes: bu.minSizeBytes,
          gzipSizeBytes: bu.gzipSizeBytes,
          installSizeBytes: bu.installSizeBytes,
          dependencyCount: bu.dependencyCount,
          source: bu.source,
        }
      : null,
    ai: aiContent
      ? {
          summary: aiContent.summary,
          whenToUse: aiContent.whenToUse,
          whenNotToUse: aiContent.whenNotToUse,
        }
      : null,
    categories: maps.categories.get(pkg.id) ?? [],
    weeklyDownloads: maps.weeklyDownloads.get(pkg.id) ?? null,
  };
}

export async function getAllComparisonsWithData(): Promise<ComparisonPageData[]> {
  const [comparisons, allPackages, maps] = await Promise.all([
    getCachedComparisons(),
    getCachedPackages(),
    getCachedEnrichments(),
  ]);

  const pkgMap = new Map<number, PackageRow>();
  for (const pkg of allPackages) pkgMap.set(pkg.id, pkg);

  return comparisons
    .map((c) => {
      if (c.packageAId == null || c.packageBId == null) return null;
      const pkgA = pkgMap.get(c.packageAId);
      const pkgB = pkgMap.get(c.packageBId);
      if (!pkgA || !pkgB) return null;

      return {
        slug: c.slug,
        verdictText: c.verdictText,
        criteria: extractCriteria(c.comparisonData),
        packageA: assemblePackage(pkgA, maps),
        packageB: assemblePackage(pkgB, maps),
        generatedAt: c.generatedAt?.toISOString() ?? null,
        createdAt: c.createdAt?.toISOString() ?? null,
      };
    })
    .filter((c): c is ComparisonPageData => c != null);
}

export async function getAllPackagesWithData(): Promise<PackagePageData[]> {
  const [allPackages, allComparisons, maps] = await Promise.all([
    getCachedPackages(),
    getCachedComparisons(),
    getCachedEnrichments(),
  ]);

  const pkgNameMap = new Map<number, string>();
  for (const pkg of allPackages) pkgNameMap.set(pkg.id, pkg.name);

  const compsByPkg = new Map<
    number,
    { slug: string; otherPackageName: string; otherStars: number; otherWeekly: number }[]
  >();
  for (const comp of allComparisons) {
    if (comp.packageAId == null || comp.packageBId == null) continue;
    const aName = pkgNameMap.get(comp.packageAId) ?? "";
    const bName = pkgNameMap.get(comp.packageBId) ?? "";

    const listA = compsByPkg.get(comp.packageAId) ?? [];
    listA.push({
      slug: comp.slug,
      otherPackageName: bName,
      otherStars: maps.github.get(comp.packageBId)?.stars ?? 0,
      otherWeekly: maps.weeklyDownloads.get(comp.packageBId) ?? 0,
    });
    compsByPkg.set(comp.packageAId, listA);

    const listB = compsByPkg.get(comp.packageBId) ?? [];
    listB.push({
      slug: comp.slug,
      otherPackageName: aName,
      otherStars: maps.github.get(comp.packageAId)?.stars ?? 0,
      otherWeekly: maps.weeklyDownloads.get(comp.packageAId) ?? 0,
    });
    compsByPkg.set(comp.packageBId, listB);
  }

  return allPackages.map((pkg) => ({
    ...assemblePackage(pkg, maps),
    relatedComparisons: compsByPkg.get(pkg.id) ?? [],
  }));
}

export async function getAllCategoriesWithData(): Promise<CategoryPageData[]> {
  const [allCategories, allPackages, allPkgCats, allComparisons, maps] = await Promise.all([
    getCachedCategories(),
    getCachedPackages(),
    getCachedPkgCats(),
    getCachedComparisons(),
    getCachedEnrichments(),
  ]);

  const pkgMap = new Map<number, PackageRow>();
  for (const pkg of allPackages) pkgMap.set(pkg.id, pkg);

  const catPkgIds = new Map<number, number[]>();
  for (const pc of allPkgCats) {
    const list = catPkgIds.get(pc.categoryId) ?? [];
    list.push(pc.packageId);
    catPkgIds.set(pc.categoryId, list);
  }

  return allCategories.map((cat) => {
    const pkgIds = new Set(catPkgIds.get(cat.id) ?? []);
    const packages = [...pkgIds]
      .map((id) => pkgMap.get(id))
      .filter((p): p is PackageRow => p != null)
      .map((p) => assemblePackage(p, maps));

    const comparisons = allComparisons
      .filter(isPairedComparison)
      .filter((c) => pkgIds.has(c.packageAId) && pkgIds.has(c.packageBId))
      .map((c) => ({
        slug: c.slug,
        packageAName: pkgMap.get(c.packageAId)?.name ?? "",
        packageBName: pkgMap.get(c.packageBId)?.name ?? "",
        totalDownloads: combinedPopularity(c, maps).totalDownloads,
      }))
      .sort((a, b) => b.totalDownloads - a.totalDownloads);

    return {
      slug: cat.slug,
      name: cat.name,
      description: cat.description,
      packages,
      comparisons,
    };
  });
}

export async function getTopComparisons(limit: number): Promise<TopComparisonData[]> {
  const [allComparisons, allPackages, maps] = await Promise.all([
    getCachedComparisons(),
    getCachedPackages(),
    getCachedEnrichments(),
  ]);

  const pkgNameMap = new Map<number, string>();
  for (const pkg of allPackages) pkgNameMap.set(pkg.id, pkg.name);

  const comparisonsWithMetrics = allComparisons.filter(isPairedComparison).map((c) => ({
    slug: c.slug,
    packageAName: pkgNameMap.get(c.packageAId) ?? "",
    packageBName: pkgNameMap.get(c.packageBId) ?? "",
    ...combinedPopularity(c, maps),
  }));

  const maxDl = Math.max(...comparisonsWithMetrics.map((c) => c.totalDownloads), 1);
  const maxStars = Math.max(...comparisonsWithMetrics.map((c) => c.totalStars), 1);

  return comparisonsWithMetrics
    .map((c) => ({
      ...c,
      score:
        0.3 * (Math.log(c.totalDownloads + 1) / Math.log(maxDl + 1)) +
        0.7 * (Math.log(c.totalStars + 1) / Math.log(maxStars + 1)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ slug, packageAName, packageBName }) => ({ slug, packageAName, packageBName }));
}

export async function getTopPackages(limit: number): Promise<TopPackageData[]> {
  const [allPackages, maps] = await Promise.all([getCachedPackages(), getCachedEnrichments()]);

  return allPackages
    .filter((pkg) => !pkg.deprecated && !maps.github.get(pkg.id)?.archived)
    .map((pkg) => ({
      name: pkg.name,
      weeklyDownloads: maps.weeklyDownloads.get(pkg.id) ?? 0,
      stars: maps.github.get(pkg.id)?.stars ?? 0,
      deprecated: pkg.deprecated,
      archived: maps.github.get(pkg.id)?.archived ?? false,
      lastPublished: pkg.lastPublished ?? null,
      description: pkg.description,
    }))
    .sort((a, b) => b.weeklyDownloads - a.weeklyDownloads)
    .slice(0, limit);
}

export async function getHomePageData(): Promise<HomePageData> {
  const [
    allComparisons,
    allPackages,
    allCategories,
    allPkgCats,
    popularComparisons,
    popularPackages,
  ] = await Promise.all([
    getCachedComparisons(),
    getCachedPackages(),
    getCachedCategories(),
    getCachedPkgCats(),
    getTopComparisons(16),
    getTopPackages(16),
  ]);

  const catCountMap = new Map<number, number>();
  for (const pc of allPkgCats) {
    catCountMap.set(pc.categoryId, (catCountMap.get(pc.categoryId) ?? 0) + 1);
  }

  const categories = allCategories
    .map((cat) => ({
      slug: cat.slug,
      name: cat.name,
      packageCount: catCountMap.get(cat.id) ?? 0,
    }))
    .sort((a, b) => b.packageCount - a.packageCount);

  return {
    popularComparisons,
    popularPackages,
    categories,
    stats: {
      packageCount: allPackages.length,
      comparisonCount: allComparisons.filter(isPairedComparison).length,
      categoryCount: allCategories.length,
    },
  };
}

export async function getSearchIndexData(): Promise<SearchIndexItem[]> {
  const [allPackages, allCategories, allComparisons] = await Promise.all([
    getCachedPackages(),
    getCachedCategories(),
    getCachedComparisons(),
  ]);

  const pkgNameMap = new Map<number, string>();
  for (const pkg of allPackages) pkgNameMap.set(pkg.id, pkg.name);

  const items: SearchIndexItem[] = [];

  for (const pkg of allPackages) {
    items.push({
      type: "package",
      name: pkg.name,
      description: pkg.description ?? undefined,
      slug: pkg.name,
      url: `/pkg/${pkg.name}`,
    });
  }

  for (const cat of allCategories) {
    items.push({
      type: "category",
      name: cat.name,
      slug: cat.slug,
      url: `/best/${cat.slug}`,
    });
  }

  for (const comp of allComparisons.filter(isPairedComparison)) {
    items.push({
      type: "comparison",
      name: `${pkgNameMap.get(comp.packageAId) ?? ""} vs ${pkgNameMap.get(comp.packageBId) ?? ""}`,
      slug: comp.slug,
      url: `/${comp.slug}`,
    });
  }

  return items;
}

async function getMonthlyDownloads(): Promise<Map<number, MonthlyDownloadPoint[]>> {
  await warmupDb();
  const rows = await db
    .select()
    .from(s.monthlyDownloads)
    .where(
      sql`${s.monthlyDownloads.month} >= (date_trunc('month', current_date)::date - interval '12 months') and ${s.monthlyDownloads.month} < date_trunc('month', current_date)::date`
    )
    .orderBy(asc(s.monthlyDownloads.month));

  const result = new Map<number, MonthlyDownloadPoint[]>();
  for (const row of rows) {
    if (row.packageId == null) continue;
    const list = result.get(row.packageId) ?? [];
    list.push({
      month: row.month,
      downloads: row.downloads,
    });
    result.set(row.packageId, list);
  }

  return result;
}

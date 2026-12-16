import { and, asc, desc, DrizzleQueryError, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { extractCriteria } from "../../../src/lib/comparison-criteria";
import { getBundleSizeDisplay } from "../../../src/lib/format";
import { absoluteUrl } from "../../../src/lib/markdown/hub";
import * as s from "../../../src/lib/schema";
import { getPackageStatus } from "../../../src/lib/status";
import type { McpDb } from "./db";
import type {
  McpComparisonResult,
  McpDataSource,
  McpPackageDetails,
  McpPackageStats,
  McpPackageSummary,
} from "./data-source";
import { makeComparisonSlug } from "./package-slug";
import type {
  ComparePackagesInput,
  GetPackageDetailsInput,
  GetTrendingInput,
  SearchPackagesInput,
} from "./schemas";

export interface PackageSummaryRow {
  id: number;
  name: string;
  displayName: string | null;
  description: string | null;
  latestVersion: string | null;
  unpackedSize: number | null;
  deprecated: string | null;
  firstPublished: Date | null;
  lastPublished: Date | null;
  githubStars: number | null;
  githubLastPush: Date | null;
  archived: boolean | null;
  bundleGzipBytes: number | null;
  bundleRawBytes: number | null;
  installSizeBytes: number | null;
  weeklyDownloads: number | null;
}

const TRENDING_CANDIDATE_LIMIT = 200;
const RELATED_COMPARISON_LIMIT = 20;

export function createNeonMcpDataSource(db: McpDb): McpDataSource {
  return {
    searchPackages: (input) => withoutQueryDetails(searchPackages(db, input)),
    comparePackages: (input) => withoutQueryDetails(comparePackages(db, input)),
    getPackageStats: (input) =>
      withoutQueryDetails(
        getPackageSummaryRowByName(db, input.name).then((row) => getPackageStats(db, row))
      ),
    getTrending: (input) => withoutQueryDetails(getTrending(db, input)),
    getPackageDetails: (input) => withoutQueryDetails(getPackageDetails(db, input)),
  };
}

async function withoutQueryDetails<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (error) {
    if (!(error instanceof DrizzleQueryError)) throw error;
    console.error(error);
    throw new Error("devpick database query failed");
  }
}

async function searchPackages(db: McpDb, input: SearchPackagesInput): Promise<McpPackageSummary[]> {
  const pattern = `%${input.query.replace(/[\\%_]/g, "\\$&")}%`;
  const weekly = weeklySubquery(db);
  const rows = await packageSummaryQueryWithWeekly(db, weekly)
    .where(or(ilike(s.packages.name, pattern), ilike(s.packages.description, pattern)))
    .orderBy(sql`coalesce(${weekly.weeklyDownloads}, 0) desc`, asc(s.packages.name))
    .limit(input.limit);

  return rows.map(toPackageSummary);
}

async function comparePackages(
  db: McpDb,
  input: ComparePackagesInput
): Promise<McpComparisonResult> {
  const summaries = await getPackageSummaryRowsByNames(db, [input.packageA, input.packageB]);
  const inputA = summaries.find((pkg) => pkg.name === input.packageA);
  const inputB = summaries.find((pkg) => pkg.name === input.packageB);
  if (!inputA) throw new Error(`Package not found: ${input.packageA}`);
  if (!inputB) throw new Error(`Package not found: ${input.packageB}`);

  const slug = makeComparisonSlug(inputA.name, inputB.name);
  const [comparison] = await db
    .select()
    .from(s.comparisons)
    .where(eq(s.comparisons.slug, slug))
    .limit(1);

  if (!comparison) {
    return {
      comparisonAvailable: false,
      slug,
      url: null,
      verdictText: null,
      generatedAt: null,
      criteria: null,
      packageA: toPackageSummary(inputA),
      packageB: toPackageSummary(inputB),
    };
  }

  const [packageA, packageB] =
    comparison.packageAId === inputB.id ? [inputB, inputA] : [inputA, inputB];

  return {
    comparisonAvailable: true,
    slug,
    url: absoluteUrl(`/${slug}`),
    verdictText: comparison.verdictText,
    generatedAt: toIsoString(comparison.generatedAt),
    criteria: extractCriteria(comparison.comparisonData),
    packageA: toPackageSummary(packageA),
    packageB: toPackageSummary(packageB),
  };
}

async function getPackageStats(db: McpDb, row: PackageSummaryRow): Promise<McpPackageStats> {
  return {
    ...toPackageSummary(row),
    firstPublished: toIsoString(row.firstPublished),
    lastPublished: toIsoString(row.lastPublished),
    githubLastPush: toIsoString(row.githubLastPush),
    deprecated: row.deprecated,
    archived: row.archived,
    monthlyDownloads: await getMonthlyDownloads(db, row.id),
  };
}

async function getTrending(db: McpDb, input: GetTrendingInput): Promise<McpPackageSummary[]> {
  const rows = input.category
    ? await getPackageSummaryRowsByCategory(db, input.category, TRENDING_CANDIDATE_LIMIT)
    : await getGlobalTrendingCandidateRows(db);

  return rankTrending(rows.map(toPackageSummary), input.limit);
}

async function getPackageDetails(
  db: McpDb,
  input: GetPackageDetailsInput
): Promise<McpPackageDetails> {
  const row = await getPackageSummaryRowByName(db, input.name);
  const [stats, [ai], categories, comparisonRows] = await Promise.all([
    getPackageStats(db, row),
    db.select().from(s.packageAiContent).where(eq(s.packageAiContent.packageId, row.id)).limit(1),
    db
      .select({
        slug: s.categories.slug,
        name: s.categories.name,
      })
      .from(s.packageCategories)
      .innerJoin(s.categories, eq(s.packageCategories.categoryId, s.categories.id))
      .where(eq(s.packageCategories.packageId, row.id))
      .orderBy(asc(s.packageCategories.rank), asc(s.categories.name)),
    db
      .select()
      .from(s.comparisons)
      .where(or(eq(s.comparisons.packageAId, row.id), eq(s.comparisons.packageBId, row.id)))
      .orderBy(desc(s.comparisons.generatedAt), asc(s.comparisons.slug))
      .limit(RELATED_COMPARISON_LIMIT),
  ]);

  const relatedPackageIds = [
    ...new Set(
      comparisonRows.flatMap((comparison) =>
        [comparison.packageAId, comparison.packageBId].filter((id): id is number => id != null)
      )
    ),
  ];
  const relatedPackages =
    relatedPackageIds.length > 0
      ? await db
          .select({ id: s.packages.id, name: s.packages.name })
          .from(s.packages)
          .where(inArray(s.packages.id, relatedPackageIds))
      : [];
  const nameById = new Map(relatedPackages.map((pkg) => [pkg.id, pkg.name]));

  return {
    ...stats,
    ai: ai
      ? {
          summary: ai.summary,
          whenToUse: ai.whenToUse,
          whenNotToUse: ai.whenNotToUse,
        }
      : null,
    categories,
    relatedComparisons: comparisonRows
      .map((comparison) => {
        const packageAName = comparison.packageAId
          ? nameById.get(comparison.packageAId)
          : undefined;
        const packageBName = comparison.packageBId
          ? nameById.get(comparison.packageBId)
          : undefined;
        if (!packageAName || !packageBName) return null;
        return {
          slug: comparison.slug,
          packageAName,
          packageBName,
          url: absoluteUrl(`/${comparison.slug}`),
        };
      })
      .filter((comparison): comparison is NonNullable<typeof comparison> => comparison != null),
  };
}

function weeklySubquery(db: McpDb) {
  return db
    .select({
      packageId: s.dailyDownloads.packageId,
      weeklyDownloads: sql<number>`cast(coalesce(sum(${s.dailyDownloads.downloads}), 0) as bigint)`
        .mapWith(Number)
        .as("weekly_downloads"),
    })
    .from(s.dailyDownloads)
    .where(
      sql`${s.dailyDownloads.day} > (select max(${s.dailyDownloads.day}) from ${s.dailyDownloads}) - 7`
    )
    .groupBy(s.dailyDownloads.packageId)
    .as("weekly_downloads");
}

function packageSummaryQuery(db: McpDb) {
  const weekly = weeklySubquery(db);
  return packageSummaryQueryWithWeekly(db, weekly);
}

function packageSummaryQueryWithWeekly(db: McpDb, weekly: ReturnType<typeof weeklySubquery>) {
  return db
    .select({
      id: s.packages.id,
      name: s.packages.name,
      displayName: s.packages.displayName,
      description: s.packages.description,
      latestVersion: s.packages.latestVersion,
      unpackedSize: s.packages.unpackedSize,
      deprecated: s.packages.deprecated,
      firstPublished: s.packages.firstPublished,
      lastPublished: s.packages.lastPublished,
      githubStars: s.githubStats.stars,
      githubLastPush: s.githubStats.lastPush,
      archived: s.githubStats.archived,
      bundleGzipBytes: s.bundleStats.gzipSizeBytes,
      bundleRawBytes: s.bundleStats.minSizeBytes,
      installSizeBytes: s.bundleStats.installSizeBytes,
      weeklyDownloads: weekly.weeklyDownloads,
    })
    .from(s.packages)
    .leftJoin(s.githubStats, eq(s.githubStats.packageId, s.packages.id))
    .leftJoin(s.bundleStats, eq(s.bundleStats.packageId, s.packages.id))
    .leftJoin(weekly, eq(weekly.packageId, s.packages.id));
}

async function getGlobalTrendingCandidateRows(db: McpDb): Promise<PackageSummaryRow[]> {
  const weekly = weeklySubquery(db);
  return packageSummaryQueryWithWeekly(db, weekly)
    .where(sql`${s.packages.deprecated} is null`)
    .orderBy(
      sql`coalesce(${weekly.weeklyDownloads}, 0) desc`,
      desc(s.githubStats.stars),
      asc(s.packages.name)
    )
    .limit(TRENDING_CANDIDATE_LIMIT);
}

async function getPackageSummaryRowByName(db: McpDb, name: string): Promise<PackageSummaryRow> {
  const [row] = await packageSummaryQuery(db).where(eq(s.packages.name, name)).limit(1);
  if (!row) throw new Error(`Package not found: ${name}`);
  return row;
}

async function getPackageSummaryRowsByNames(
  db: McpDb,
  names: string[]
): Promise<PackageSummaryRow[]> {
  if (names.length === 0) return [];
  return packageSummaryQuery(db).where(inArray(s.packages.name, names));
}

async function getPackageSummaryRowsByCategory(
  db: McpDb,
  category: string,
  limit: number
): Promise<PackageSummaryRow[]> {
  const [categoryRow] = await db
    .select({ id: s.categories.id })
    .from(s.categories)
    .where(eq(s.categories.slug, category))
    .limit(1);
  if (!categoryRow) throw new Error(`Category not found: ${category}`);

  const packageIds = await db
    .select({ packageId: s.packageCategories.packageId })
    .from(s.packageCategories)
    .where(eq(s.packageCategories.categoryId, categoryRow.id))
    .orderBy(asc(s.packageCategories.rank), asc(s.packageCategories.packageId))
    .limit(limit);

  const ids = packageIds.map((row) => row.packageId);
  if (ids.length === 0) return [];
  return packageSummaryQuery(db).where(inArray(s.packages.id, ids));
}

async function getMonthlyDownloads(db: McpDb, packageId: number) {
  const rows = await db
    .select({
      month: s.monthlyDownloads.month,
      downloads: s.monthlyDownloads.downloads,
    })
    .from(s.monthlyDownloads)
    .where(
      and(
        eq(s.monthlyDownloads.packageId, packageId),
        sql`${s.monthlyDownloads.month} >= (date_trunc('month', current_date)::date - interval '12 months')`,
        sql`${s.monthlyDownloads.month} < date_trunc('month', current_date)::date`
      )
    )
    .orderBy(asc(s.monthlyDownloads.month));

  return rows.map((row) => ({
    month: toDateString(row.month),
    downloads: row.downloads,
  }));
}

export function toPackageSummary(row: PackageSummaryRow): McpPackageSummary {
  return {
    name: row.name,
    displayName: row.displayName,
    slug: row.name,
    description: row.description,
    latestVersion: row.latestVersion,
    weeklyDownloads: Number(row.weeklyDownloads ?? 0),
    githubStars: row.githubStars,
    bundleGzipBytes: row.bundleGzipBytes,
    bundleRawBytes: row.bundleRawBytes,
    size: getBundleSizeDisplay(
      { gzipSizeBytes: row.bundleGzipBytes, installSizeBytes: row.installSizeBytes },
      row.unpackedSize
    ),
    status: getPackageStatus({
      deprecated: row.deprecated,
      archived: row.archived,
      lastPublished: row.lastPublished,
    }),
    url: absoluteUrl(`/pkg/${row.name}`),
  };
}

export function rankTrending(packages: McpPackageSummary[], limit: number): McpPackageSummary[] {
  const candidates = packages.filter((pkg) => pkg.status !== "deprecated");
  const maxDownloads = Math.max(...candidates.map((pkg) => pkg.weeklyDownloads), 1);
  const maxStars = Math.max(...candidates.map((pkg) => pkg.githubStars ?? 0), 1);
  return candidates
    .map((pkg) => ({
      pkg,
      score:
        0.7 * (Math.log(pkg.weeklyDownloads + 1) / Math.log(maxDownloads + 1)) +
        0.3 * (Math.log((pkg.githubStars ?? 0) + 1) / Math.log(maxStars + 1)),
    }))
    .sort((a, b) => b.score - a.score || a.pkg.name.localeCompare(b.pkg.name))
    .slice(0, limit)
    .map(({ pkg }) => pkg);
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateString(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value;
}

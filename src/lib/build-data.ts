import { readFile } from "node:fs/promises";
import { getTableColumns, sql } from "drizzle-orm";
import { monthlyDownloadsWindow, weeklyDownloadsWindow } from "./downloads";
import * as s from "./schema";

export function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined;
  return () => {
    promise ??= fn().catch((err) => {
      promise = undefined;
      throw err;
    });
    return promise;
  };
}

export const buildTables = {
  packages: s.packages,
  githubStats: s.githubStats,
  bundleStats: s.bundleStats,
  packageAiContent: s.packageAiContent,
  categories: s.categories,
  packageCategories: s.packageCategories,
  comparisons: s.comparisons,
  monthlyDownloads: s.monthlyDownloads,
};

type BuildData = {
  [Name in keyof typeof buildTables]: (typeof buildTables)[Name]["$inferSelect"][];
} & { weeklyDownloads: { packageId: number | null; total: number }[] };

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function readDatabase(): Promise<BuildData> {
  const { db, warmupDb } = await import("./db");
  await warmupDb();
  const [
    packages,
    githubStats,
    bundleStats,
    packageAiContent,
    categories,
    packageCategories,
    comparisons,
    weeklyDownloads,
    monthlyDownloads,
  ] = await Promise.all([
    db.select().from(s.packages),
    db.select().from(s.githubStats),
    db.select().from(s.bundleStats),
    db.select().from(s.packageAiContent),
    db.select().from(s.categories),
    db.select().from(s.packageCategories),
    db.select().from(s.comparisons),
    db
      .select({
        packageId: s.dailyDownloads.packageId,
        total: sql`cast(sum(${s.dailyDownloads.downloads}) as bigint)`.mapWith(Number),
      })
      .from(s.dailyDownloads)
      .where(weeklyDownloadsWindow)
      .groupBy(s.dailyDownloads.packageId),
    db.select().from(s.monthlyDownloads).where(monthlyDownloadsWindow),
  ]);
  return {
    packages,
    githubStats,
    bundleStats,
    packageAiContent,
    categories,
    packageCategories,
    comparisons,
    weeklyDownloads,
    monthlyDownloads,
  };
}

async function readSample(path: string): Promise<BuildData> {
  const data = JSON.parse(await readFile(path, "utf8"));
  for (const [name, table] of Object.entries(buildTables)) {
    for (const [key, column] of Object.entries(getTableColumns(table))) {
      if (column.dataType !== "date") continue;
      for (const row of data[name]) row[key] = row[key] && new Date(row[key]);
    }
  }
  return data;
}

export const getBuildData = once(async () => {
  const samplePath = process.env.SAMPLE_DATA;
  const data = samplePath ? await readSample(samplePath) : await readDatabase();
  data.packages.sort((a, b) => compareText(a.name, b.name));
  data.comparisons.sort((a, b) => compareText(a.slug, b.slug));
  data.categories.sort((a, b) => compareText(a.slug, b.slug));
  data.packageCategories.sort((a, b) => a.categoryId - b.categoryId);
  data.monthlyDownloads.sort((a, b) => compareText(a.month, b.month));
  return data;
});

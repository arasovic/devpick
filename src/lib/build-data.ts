import { sql } from "drizzle-orm";
import { db, warmupDb } from "./db";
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

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function readDatabase() {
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

export const getBuildData = once(async () => {
  const data = await readDatabase();
  data.packages.sort((a, b) => compareText(a.name, b.name));
  data.comparisons.sort((a, b) => compareText(a.slug, b.slug));
  data.categories.sort((a, b) => compareText(a.slug, b.slug));
  data.packageCategories.sort((a, b) => a.categoryId - b.categoryId);
  data.monthlyDownloads.sort((a, b) => compareText(a.month, b.month));
  return data;
});

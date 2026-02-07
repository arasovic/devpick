import { db } from "./lib/db";
import {
  packages,
  comparisons,
  packageAiContent,
  categories,
  packageCategories,
  githubStats,
  bundleStats,
  dailyDownloads,
} from "../src/lib/schema";
import { eq, sql, isNull, or, and, desc } from "drizzle-orm";
import {
  generateJSON,
  validateModel,
  AI_MODEL,
  getUsageStats,
  estimateCost,
  BudgetExceededError,
} from "./lib/openai";
import {
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  buildCategoryOverviewPrompt,
} from "./lib/prompts";
import { delay } from "./lib/api";
import * as readline from "readline";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const FORCE = args.includes("--force-regenerate");
const YES = args.includes("--yes");

interface ComparisonResult {
  verdict: string;
  criteria: Record<string, { a: string; b: string; winner: "a" | "b" | "tie" }>;
}

interface PackageSummaryResult {
  summary: string;
  whenToUse: string;
  whenNotToUse: string;
}

interface CategoryOverviewResult {
  overview: string;
}

function elapsed(start: number): string {
  const ms = Date.now() - start;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function makeComparisonSlug(nameA: string, nameB: string): string {
  const clean = (n: string) => n.replace(/^@/, "").replace(/\//g, "-");
  const [a, b] = [clean(nameA), clean(nameB)].sort();
  return `${a}-vs-${b}`;
}

async function getWeeklyDownloads(packageId: number): Promise<number | null> {
  const rows = await db
    .select({ downloads: dailyDownloads.downloads })
    .from(dailyDownloads)
    .where(eq(dailyDownloads.packageId, packageId))
    .orderBy(desc(dailyDownloads.day))
    .limit(7);

  if (rows.length === 0) return null;
  return rows.reduce((sum, r) => sum + r.downloads, 0);
}

async function getPackageData(pkgRow: typeof packages.$inferSelect) {
  const [gh, bundle, weekly, cats] = await Promise.all([
    db
      .select()
      .from(githubStats)
      .where(eq(githubStats.packageId, pkgRow.id))
      .limit(1),
    db
      .select()
      .from(bundleStats)
      .where(eq(bundleStats.packageId, pkgRow.id))
      .limit(1),
    getWeeklyDownloads(pkgRow.id),
    db
      .select({ name: categories.name })
      .from(packageCategories)
      .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
      .where(eq(packageCategories.packageId, pkgRow.id)),
  ]);

  return {
    name: pkgRow.name,
    description: pkgRow.description,
    latestVersion: pkgRow.latestVersion,
    license: pkgRow.license,
    weeklyDownloads: weekly,
    stars: gh[0]?.stars ?? null,
    forks: gh[0]?.forks ?? null,
    openIssues: gh[0]?.openIssues ?? null,
    lastPush: gh[0]?.lastPush ?? null,
    unpackedSize: pkgRow.unpackedSize,
    gzipSizeBytes: bundle[0]?.gzipSizeBytes ?? null,
    topics: gh[0]?.topics ?? null,
    categoryNames: cats.map((c) => c.name),
  };
}

async function ensureComparisonPairs() {
  let t = Date.now();
  console.log("  Fetching categories...");
  const catRows = await db.select().from(categories);
  console.log(`  ${catRows.length} categories fetched (${elapsed(t)})`);

  const pairMap = new Map<string, { aId: number; bId: number; slug: string }>();

  console.log("  Building pairs per category...");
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
          pkgRows[i].name < pkgRows[j].name
            ? [pkgRows[i], pkgRows[j]]
            : [pkgRows[j], pkgRows[i]];

        const key = `${a.id}:${b.id}`;
        if (!pairMap.has(key)) {
          pairMap.set(key, { aId: a.id, bId: b.id, slug: makeComparisonSlug(a.name, b.name) });
          catPairs++;
        }
      }
    }
    console.log(`    ${cat.slug}: ${pkgRows.length} pkgs → ${catPairs} new pairs`);
  }

  const allPairs = Array.from(pairMap.values());
  console.log(`  Total unique pairs: ${allPairs.length}`);

  t = Date.now();
  const BATCH = 50;
  for (let i = 0; i < allPairs.length; i += BATCH) {
    const batch = allPairs.slice(i, i + BATCH);
    await db
      .insert(comparisons)
      .values(batch.map((p) => ({ packageAId: p.aId, packageBId: p.bId, slug: p.slug })))
      .onConflictDoNothing({ target: [comparisons.packageAId, comparisons.packageBId] });
    console.log(`  Inserted batch ${Math.floor(i / BATCH) + 1}/${Math.ceil(allPairs.length / BATCH)} (${elapsed(t)})`);
  }

  return allPairs.length;
}

async function findStaleComparisons() {
  const t = Date.now();
  console.log("  Fetching comparisons + package versions...");
  const [rows, allPkgs] = await Promise.all([
    db
      .select({
        id: comparisons.id,
        slug: comparisons.slug,
        packageAId: comparisons.packageAId,
        packageBId: comparisons.packageBId,
        versionA: comparisons.versionA,
        versionB: comparisons.versionB,
        verdictText: comparisons.verdictText,
      })
      .from(comparisons),
    db.select({ id: packages.id, latestVersion: packages.latestVersion }).from(packages),
  ]);
  console.log(`  ${rows.length} comparisons, ${allPkgs.length} packages fetched (${elapsed(t)})`);

  const pkgVersionMap = new Map(allPkgs.map((p) => [p.id, p.latestVersion]));

  const stale = rows.filter((row) => {
    if (FORCE || !row.verdictText) return true;
    return (
      pkgVersionMap.get(row.packageAId!) !== row.versionA ||
      pkgVersionMap.get(row.packageBId!) !== row.versionB
    );
  });

  console.log(`  Stale comparisons: ${stale.length}/${rows.length}`);
  return { stale, total: rows.length };
}

async function findStalePackages() {
  const t = Date.now();
  console.log("  Fetching packages + AI content...");
  const [allPkgs, existing] = await Promise.all([
    db.select({ id: packages.id, latestVersion: packages.latestVersion }).from(packages),
    db.select().from(packageAiContent),
  ]);
  console.log(`  ${allPkgs.length} packages, ${existing.length} existing AI rows (${elapsed(t)})`);

  const existingMap = new Map(existing.map((e) => [e.packageId, e]));

  const stale = allPkgs
    .filter((pkg) => {
      const ai = existingMap.get(pkg.id);
      if (FORCE || !ai) return true;
      return pkg.latestVersion !== ai.versionWhenGenerated;
    })
    .map((pkg) => pkg.id);

  console.log(`  Stale packages: ${stale.length}/${allPkgs.length}`);
  return { stale, total: allPkgs.length };
}

async function findStaleCategories() {
  const t = Date.now();
  console.log("  Fetching categories...");
  const allCats = await db.select().from(categories);
  const stale = FORCE
    ? allCats
    : allCats.filter((c) => !c.description);
  console.log(`  Stale categories: ${stale.length}/${allCats.length} (${elapsed(t)})`);
  return { stale, total: allCats.length };
}

function estimateTokens(
  compCount: number,
  pkgCount: number,
  catCount: number,
): { tokens: number; cost: number; minutes: number } {
  const compInput = compCount * 600;
  const compOutput = compCount * 500;
  const pkgInput = pkgCount * 400;
  const pkgOutput = pkgCount * 300;
  const catInput = catCount * 300;
  const catOutput = catCount * 200;

  const totalTokens = compInput + compOutput + pkgInput + pkgOutput + catInput + catOutput;
  const cost =
    estimateCost(compCount * 2400, compCount * 500) +
    estimateCost(pkgCount * 1600, pkgCount * 300) +
    estimateCost(catCount * 1200, catCount * 200);

  const callsPerMinute = 20;
  const totalCalls = compCount + pkgCount + catCount;
  const minutes = Math.ceil(totalCalls / callsPerMinute);

  return { tokens: totalTokens, cost, minutes };
}

async function confirm(message: string): Promise<boolean> {
  if (YES) return true;

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${message} [y/N] `, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === "y");
    });
  });
}

async function generateComparisons(
  staleRows: Awaited<ReturnType<typeof findStaleComparisons>>["stale"],
) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();

  for (let i = 0; i < staleRows.length; i++) {
    const row = staleRows[i];
    const t = Date.now();
    try {
      console.log(`  [${i + 1}/${staleRows.length}] ${row.slug} — fetching data...`);
      const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
      const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));

      const [pkgAData, pkgBData] = await Promise.all([
        getPackageData(pkgARow),
        getPackageData(pkgBRow),
      ]);
      console.log(`  [${i + 1}/${staleRows.length}] ${row.slug} — calling OpenAI...`);

      const prompt = buildComparisonPrompt(pkgAData, pkgBData);
      const { data, usage } = await generateJSON<ComparisonResult>(
        prompt.system,
        prompt.user,
        prompt.maxTokens,
      );

      if (!data.verdict || !data.criteria) {
        console.warn(`  [${i + 1}/${staleRows.length}] SKIP ${row.slug} — invalid response (${elapsed(t)})`);
        errors++;
        continue;
      }

      console.log(`  [${i + 1}/${staleRows.length}] ${row.slug} — saving to DB...`);
      await db
        .update(comparisons)
        .set({
          verdictText: data.verdict,
          comparisonData: data.criteria,
          versionA: pkgARow.latestVersion,
          versionB: pkgBRow.latestVersion,
          aiModel: AI_MODEL,
          generatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(comparisons.id, row.id));

      const criteriaCount = Object.keys(data.criteria).length;
      const stats = getUsageStats();
      success++;
      console.log(`  [${i + 1}/${staleRows.length}] OK ${row.slug} — ${criteriaCount} criteria, ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} total (${elapsed(t)})`);

      if (i < staleRows.length - 1) await delay(200);
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      console.warn(`  [${i + 1}/${staleRows.length}] ERR ${row.slug}: ${(e as Error).message} (${elapsed(t)})`);
      errors++;
    }
  }

  console.log(`  Comparisons done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function generatePackageSummaries(staleIds: number[]) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();

  for (let i = 0; i < staleIds.length; i++) {
    const pkgId = staleIds[i];
    const t = Date.now();
    try {
      const [pkgRow] = await db.select().from(packages).where(eq(packages.id, pkgId));
      console.log(`  [${i + 1}/${staleIds.length}] ${pkgRow.name} — calling OpenAI...`);

      const pkgData = await getPackageData(pkgRow);
      const prompt = buildPackageSummaryPrompt(pkgData);
      const { data, usage } = await generateJSON<PackageSummaryResult>(
        prompt.system,
        prompt.user,
        prompt.maxTokens,
      );

      if (!data.summary || !data.whenToUse || !data.whenNotToUse) {
        console.warn(`  [${i + 1}/${staleIds.length}] SKIP ${pkgRow.name} — invalid response (${elapsed(t)})`);
        errors++;
        continue;
      }

      await db
        .insert(packageAiContent)
        .values({
          packageId: pkgId,
          summary: data.summary,
          whenToUse: data.whenToUse,
          whenNotToUse: data.whenNotToUse,
          versionWhenGenerated: pkgRow.latestVersion,
          aiModel: AI_MODEL,
          generatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: packageAiContent.packageId,
          set: {
            summary: data.summary,
            whenToUse: data.whenToUse,
            whenNotToUse: data.whenNotToUse,
            versionWhenGenerated: pkgRow.latestVersion,
            aiModel: AI_MODEL,
            generatedAt: new Date(),
          },
        });

      const stats = getUsageStats();
      success++;
      console.log(`  [${i + 1}/${staleIds.length}] OK ${pkgRow.name} — ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} total (${elapsed(t)})`);

      if (i < staleIds.length - 1) await delay(200);
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      console.warn(`  [${i + 1}/${staleIds.length}] ERR pkg#${pkgId}: ${(e as Error).message} (${elapsed(t)})`);
      errors++;
    }
  }

  console.log(`  Package summaries done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function generateCategoryOverviews(
  staleCats: Awaited<ReturnType<typeof findStaleCategories>>["stale"],
) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();

  for (let i = 0; i < staleCats.length; i++) {
    const cat = staleCats[i];
    const t = Date.now();
    try {
      console.log(`  [${i + 1}/${staleCats.length}] ${cat.slug} — fetching packages...`);
      const pkgRows = await db
        .select({ id: packages.id, name: packages.name })
        .from(packageCategories)
        .innerJoin(packages, eq(packageCategories.packageId, packages.id))
        .where(eq(packageCategories.categoryId, cat.id));

      const packageList = await Promise.all(
        pkgRows.map(async (p) => ({
          name: p.name,
          weeklyDownloads: await getWeeklyDownloads(p.id),
        })),
      );

      console.log(`  [${i + 1}/${staleCats.length}] ${cat.slug} — ${pkgRows.length} pkgs, calling OpenAI...`);
      const prompt = buildCategoryOverviewPrompt(cat.name, packageList);
      const { data, usage } = await generateJSON<CategoryOverviewResult>(
        prompt.system,
        prompt.user,
        prompt.maxTokens,
      );

      if (!data.overview) {
        console.warn(`  [${i + 1}/${staleCats.length}] SKIP ${cat.slug} — invalid response (${elapsed(t)})`);
        errors++;
        continue;
      }

      await db
        .update(categories)
        .set({
          description: data.overview,
          aiModel: AI_MODEL,
          generatedAt: new Date(),
        })
        .where(eq(categories.id, cat.id));

      const stats = getUsageStats();
      success++;
      console.log(`  [${i + 1}/${staleCats.length}] OK ${cat.slug} — ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} total (${elapsed(t)})`);

      if (i < staleCats.length - 1) await delay(200);
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      console.warn(`  [${i + 1}/${staleCats.length}] ERR ${cat.slug}: ${(e as Error).message} (${elapsed(t)})`);
      errors++;
    }
  }

  console.log(`  Category overviews done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function main() {
  const mainStart = Date.now();
  console.log("=== AI Content Generation ===");
  console.log(`Model: ${AI_MODEL}`);
  console.log(`Budget limit: $${parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.00").toFixed(2)}`);
  console.log();

  if (!DRY_RUN) {
    console.log("Step 0: Validating model...");
    const t = Date.now();
    const valid = await validateModel();
    if (!valid) {
      console.error(`Error: Model '${AI_MODEL}' not available. Set AI_MODEL in .env`);
      process.exit(1);
    }
    console.log(`  Model OK (${elapsed(t)})\n`);
  }

  console.log("Step 1: Ensuring comparison pairs...");
  const pairsCreated = await ensureComparisonPairs();
  console.log(`  Done — ${pairsCreated} unique pairs\n`);

  console.log("Step 2: Finding stale content...");
  const compResult = await findStaleComparisons();
  const pkgResult = await findStalePackages();
  const catResult = await findStaleCategories();

  const est = estimateTokens(
    compResult.stale.length,
    pkgResult.stale.length,
    catResult.stale.length,
  );

  console.log();
  console.log("Items to generate:");
  console.log(`  Comparisons:        ${compResult.stale.length} (of ${compResult.total} total)`);
  console.log(`  Package summaries:  ${pkgResult.stale.length} (of ${pkgResult.total} total)`);
  console.log(`  Category overviews: ${catResult.stale.length} (of ${catResult.total} total)`);
  console.log();
  console.log(`Estimated tokens: ~${Math.round(est.tokens / 1000)}K`);
  console.log(`Estimated cost:   ~$${est.cost.toFixed(2)}`);
  console.log(`Estimated time:   ~${est.minutes} min`);
  console.log();

  const totalStale =
    compResult.stale.length + pkgResult.stale.length + catResult.stale.length;

  if (totalStale === 0) {
    console.log("Nothing to generate. All content is up to date.");
    process.exit(0);
  }

  if (DRY_RUN) {
    console.log("Dry run complete. No API calls made.");
    process.exit(0);
  }

  const proceed = await confirm("Proceed?");
  if (!proceed) {
    console.log("Aborted.");
    process.exit(0);
  }

  let compStats = { success: 0, errors: 0 };
  let pkgStats = { success: 0, errors: 0 };
  let catStats = { success: 0, errors: 0 };

  try {
    if (compResult.stale.length > 0) {
      console.log(`\nStep 4: Generating comparisons (${compResult.stale.length})...`);
      compStats = await generateComparisons(compResult.stale);
    }

    if (pkgResult.stale.length > 0) {
      console.log(`\nStep 5: Generating package summaries (${pkgResult.stale.length})...`);
      pkgStats = await generatePackageSummaries(pkgResult.stale);
    }

    if (catResult.stale.length > 0) {
      console.log(`\nStep 6: Generating category overviews (${catResult.stale.length})...`);
      catStats = await generateCategoryOverviews(catResult.stale);
    }
  } catch (e) {
    if (e instanceof BudgetExceededError) {
      console.warn(`\n${e.message} — stopping gracefully.`);
    } else {
      throw e;
    }
  }

  const usage = getUsageStats();
  console.log("\n=== Summary ===");
  console.log(`Comparisons:        ${compStats.success} OK, ${compStats.errors} errors`);
  console.log(`Package summaries:  ${pkgStats.success} OK, ${pkgStats.errors} errors`);
  console.log(`Category overviews: ${catStats.success} OK, ${catStats.errors} errors`);
  console.log();
  console.log(`Tokens used: ${usage.promptTokens.toLocaleString()} input + ${usage.completionTokens.toLocaleString()} output`);
  console.log(`Total cost:  $${usage.totalCost.toFixed(4)}`);
  console.log(`Budget:      $${usage.totalCost.toFixed(4)} / $${usage.budgetLimit.toFixed(2)}`);
  console.log(`Total time:  ${elapsed(mainStart)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

type DbModule = Awaited<typeof import("./db")>;
let db: DbModule["db"];
import {
  packages,
  comparisons,
  packageAiContent,
  categories,
  packageCategories,
  githubStats,
  bundleStats,
  dailyDownloads,
} from "../../src/lib/schema";
import { eq, desc, inArray } from "drizzle-orm";
import {
  generateJSON,
  validateModel,
  getUsageStats,
  estimateCost,
  BudgetExceededError,
} from "./openai";
import {
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  buildCategoryOverviewPrompt,
} from "./prompts";
import {
  buildShapeCorrectionPrompt,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
  type ContentValidationResult,
  type CategoryOverviewContent,
  type ComparisonContent,
  type PackageSummaryContent,
} from "./ai-content-shape";
import {
  legacyCategoryOverviewInputSchema,
  legacyCategoryOverviewSchema,
  legacyComparisonContentInputSchema,
  legacyComparisonContentSchema,
  legacyPackageSummaryInputSchema,
  legacyPackageSummarySchema,
} from "./legacy-ai-response-schemas";
import type { z } from "zod";
import {
  loadOverrides,
  getPackageOverride,
  getComparisonOverride,
  getCategoryOverride,
  resolveModel,
  getEffectiveTier,
  mergeContext,
  sameModel,
  type ResolvedModel,
} from "./ai-overrides";
import { delay, runWithConcurrency } from "./api";
import * as readline from "readline";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const FORCE = args.includes("--force-regenerate");
const YES = args.includes("--yes");
const TIER_FILTER = args.find((a) => a.startsWith("--tier="))?.split("=")[1] ?? null;
const ONLY = new Set(
  args
    .find((a) => a.startsWith("--only="))
    ?.split("=")[1]
    ?.split(",") ?? []
);

function matchesTier(tier: string | undefined, filter: string): boolean {
  if (filter === "default") return !tier || tier === "default";
  return tier === filter;
}

interface PromptConfig {
  system: string;
  user: string;
  maxTokens: number;
}

interface ModelUsage {
  promptTokens: number;
  completionTokens: number;
}

interface ValidatedGeneration<T> {
  data: T;
  model: string;
  usage: ModelUsage;
  finishReason: string | null;
  validation: ContentValidationResult;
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

async function dbRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === retries) throw e;
      console.warn(`    ↳ DB query failed, retrying (${i + 1}/${retries})...`);
      await delay(1000 * (i + 1));
    }
  }
  throw new Error("unreachable");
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

async function getWeeklyDownloadMap(packageIds: number[]): Promise<Map<number, number>> {
  if (packageIds.length === 0) return new Map();

  const rows = await db
    .select({
      packageId: dailyDownloads.packageId,
      downloads: dailyDownloads.downloads,
    })
    .from(dailyDownloads)
    .where(inArray(dailyDownloads.packageId, packageIds))
    .orderBy(dailyDownloads.packageId, desc(dailyDownloads.day));

  const totals = new Map<number, number>();
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (row.packageId === null) continue;
    const count = counts.get(row.packageId) ?? 0;
    if (count >= 7) continue;
    counts.set(row.packageId, count + 1);
    totals.set(row.packageId, (totals.get(row.packageId) ?? 0) + row.downloads);
  }
  return totals;
}

async function getPackageData(
  pkgRow: typeof packages.$inferSelect,
  weeklyDownloadsByPackage?: Map<number, number>
) {
  const [gh, bundle, weekly, cats] = await dbRetry(() =>
    Promise.all([
      db.select().from(githubStats).where(eq(githubStats.packageId, pkgRow.id)).limit(1),
      db.select().from(bundleStats).where(eq(bundleStats.packageId, pkgRow.id)).limit(1),
      weeklyDownloadsByPackage
        ? Promise.resolve(weeklyDownloadsByPackage.get(pkgRow.id) ?? null)
        : getWeeklyDownloads(pkgRow.id),
      db
        .select({ name: categories.name })
        .from(packageCategories)
        .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
        .where(eq(packageCategories.packageId, pkgRow.id)),
    ])
  );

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

async function findStaleComparisons() {
  const t = Date.now();
  console.info("  Fetching comparisons + package versions...");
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
        aiModel: comparisons.aiModel,
      })
      .from(comparisons),
    db.select({ id: packages.id, latestVersion: packages.latestVersion }).from(packages),
  ]);
  console.info(`  ${rows.length} comparisons, ${allPkgs.length} packages fetched (${elapsed(t)})`);

  const pkgVersionMap = new Map(allPkgs.map((p) => [p.id, p.latestVersion]));

  const expectedModel = resolveModel().model;
  const stale = rows.filter((row) => {
    if (FORCE || !row.verdictText) return true;
    if (!sameModel(row.aiModel, expectedModel)) return true;
    return (
      pkgVersionMap.get(row.packageAId!) !== row.versionA ||
      pkgVersionMap.get(row.packageBId!) !== row.versionB
    );
  });

  const modelStale = stale.filter(
    (r) => !sameModel(r.aiModel, expectedModel) && r.verdictText
  ).length;
  console.info(
    `  Stale comparisons: ${stale.length}/${rows.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: rows.length };
}

async function findStalePackages() {
  const t = Date.now();
  console.info("  Fetching packages + AI content...");
  const [allPkgs, existing] = await Promise.all([
    db.select({ id: packages.id, latestVersion: packages.latestVersion }).from(packages),
    db.select().from(packageAiContent),
  ]);
  console.info(`  ${allPkgs.length} packages, ${existing.length} existing AI rows (${elapsed(t)})`);

  const existingMap = new Map(existing.map((e) => [e.packageId, e]));
  const expectedModel = resolveModel().model;

  let modelStale = 0;
  const stale = allPkgs
    .filter((pkg) => {
      const ai = existingMap.get(pkg.id);
      if (FORCE || !ai) return true;
      if (!sameModel(ai.aiModel, expectedModel)) {
        modelStale++;
        return true;
      }
      return pkg.latestVersion !== ai.versionWhenGenerated;
    })
    .map((pkg) => pkg.id);

  console.info(
    `  Stale packages: ${stale.length}/${allPkgs.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: allPkgs.length };
}

async function findStaleCategories() {
  const t = Date.now();
  console.info("  Fetching categories...");
  const allCats = await db.select().from(categories);
  const expectedModel = resolveModel().model;
  const stale = FORCE
    ? allCats
    : allCats.filter((c) => !c.description || !sameModel(c.aiModel, expectedModel));
  const modelStale = stale.filter(
    (c) => c.description && !sameModel(c.aiModel, expectedModel)
  ).length;
  console.info(
    `  Stale categories: ${stale.length}/${allCats.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""} (${elapsed(t)})`
  );
  return { stale, total: allCats.length };
}

function estimateTokens(
  compCount: number,
  pkgCount: number,
  catCount: number,
  model?: string
): { tokens: number; cost: number; minutes: number } {
  const compInput = compCount * 750;
  const compOutput = compCount * 2500;
  const pkgInput = pkgCount * 550;
  const pkgOutput = pkgCount * 1000;
  const catInput = catCount * 400;
  const catOutput = catCount * 400;

  const totalTokens = compInput + compOutput + pkgInput + pkgOutput + catInput + catOutput;
  const cost =
    estimateCost(compCount * 3000, compCount * 2500, model) +
    estimateCost(pkgCount * 2200, pkgCount * 1000, model) +
    estimateCost(catCount * 1600, catCount * 400, model);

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

async function generateWithContentValidation<T>(
  prompt: PromptConfig,
  modelConfig: ResolvedModel,
  schema: z.ZodType<T>,
  validate: (data: T) => ContentValidationResult,
  label: string
): Promise<ValidatedGeneration<T>> {
  const first = await generateJSON(
    prompt.system,
    prompt.user,
    prompt.maxTokens,
    schema,
    modelConfig
  );
  const firstValidation = validate(first.data);

  if (firstValidation.valid) {
    return { ...first, validation: firstValidation };
  }

  console.warn(
    `  ${label} content validation failed (finish=${first.finishReason}, out=${first.usage.completionTokens} tok), retrying...`
  );
  for (const violation of firstValidation.violations) console.warn(`    ${violation}`);

  const corrected = buildShapeCorrectionPrompt(prompt, firstValidation.violations);
  const retry = await generateJSON<T>(
    corrected.system,
    corrected.user,
    corrected.maxTokens,
    schema,
    modelConfig
  );
  const retryValidation = validate(retry.data);
  if (!retryValidation.valid) {
    console.warn(
      `  ${label} retry failed validation (finish=${retry.finishReason}, out=${retry.usage.completionTokens} tok)`
    );
  }

  return {
    data: retry.data,
    model: retry.model,
    usage: {
      promptTokens: first.usage.promptTokens + retry.usage.promptTokens,
      completionTokens: first.usage.completionTokens + retry.usage.completionTokens,
    },
    finishReason: retry.finishReason,
    validation: retryValidation,
  };
}

const COMPARISON_CONCURRENCY = 4;

async function generateComparisons(
  staleRows: Awaited<ReturnType<typeof findStaleComparisons>>["stale"]
) {
  const MAX_ATTEMPTS = 3;
  let success = 0;
  const stepStart = Date.now();
  let pendingRows = [...staleRows];
  const weeklyDownloadsByPackage = await getWeeklyDownloadMap(
    Array.from(new Set(staleRows.flatMap((row) => [row.packageAId!, row.packageBId!])))
  );

  for (let attempt = 1; attempt <= MAX_ATTEMPTS && pendingRows.length > 0; attempt++) {
    if (attempt > 1) {
      console.info(
        `  Retry round ${attempt - 1}/${MAX_ATTEMPTS - 1}: ${pendingRows.length} comparison(s) still failing`
      );
    }
    const failedThisRound: typeof pendingRows = [];
    const totalThisRound = pendingRows.length;

    const generateOne = async (row: (typeof pendingRows)[number], i: number) => {
      const t = Date.now();
      try {
        const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
        const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));

        const tier = getEffectiveTier([pkgARow.name, pkgBRow.name]);
        const modelConfig = resolveModel(tier);
        const hasContext = !!(
          getComparisonOverride(row.slug)?.context ||
          getPackageOverride(pkgARow.name)?.context ||
          getPackageOverride(pkgBRow.name)?.context
        );
        console.info(
          `  [${i + 1}/${totalThisRound}] ${row.slug} — ${modelConfig.model}${hasContext ? " +context" : ""}`
        );

        const [pkgAData, pkgBData] = await Promise.all([
          getPackageData(pkgARow, weeklyDownloadsByPackage),
          getPackageData(pkgBRow, weeklyDownloadsByPackage),
        ]);

        const compOverride = getComparisonOverride(row.slug);
        const pkgACtx = getPackageOverride(pkgARow.name)?.context;
        const pkgBCtx = getPackageOverride(pkgBRow.name)?.context;
        const context = mergeContext(
          pkgACtx ? `About ${pkgARow.name}: ${pkgACtx}` : undefined,
          pkgBCtx ? `About ${pkgBRow.name}: ${pkgBCtx}` : undefined,
          compOverride?.context
        );

        const prompt = buildComparisonPrompt(pkgAData, pkgBData, context, "legacy");
        const generated = await generateWithContentValidation<ComparisonContent>(
          prompt,
          modelConfig,
          legacyComparisonContentInputSchema,
          (content) => validateComparisonContent(content, pkgAData, pkgBData),
          `[${i + 1}/${totalThisRound}] ${row.slug}`
        );

        if (!generated.validation.valid) {
          console.warn(
            `  [${i + 1}/${totalThisRound}] SKIP ${row.slug} — retry still has ${generated.validation.violations.length} validation issue(s)`
          );
          for (const violation of generated.validation.violations) console.warn(`    ${violation}`);
          failedThisRound.push(row);
          return;
        }

        const data = legacyComparisonContentSchema.parse(generated.data);
        const { model, usage } = generated;

        await db
          .update(comparisons)
          .set({
            verdictText: data.verdict,
            comparisonData: data.criteria,
            versionA: pkgARow.latestVersion,
            versionB: pkgBRow.latestVersion,
            aiModel: model,
            generatedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(comparisons.id, row.id));

        success++;
        const criteriaCount = Object.keys(data.criteria).length;
        const stats = getUsageStats();
        console.info(
          `  [${i + 1}/${totalThisRound}] ✓ ${row.slug} — ${criteriaCount} criteria, ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
        );

        await delay(500);
      } catch (e) {
        if (e instanceof BudgetExceededError) throw e;
        console.warn(
          `  [${i + 1}/${totalThisRound}] ERR ${row.slug}: ${(e as Error).message} (${elapsed(t)})`
        );
        failedThisRound.push(row);
      }
    };

    await runWithConcurrency(pendingRows, COMPARISON_CONCURRENCY, generateOne);

    pendingRows = failedThisRound;
  }

  const errors = pendingRows.length;
  if (errors > 0) {
    for (const row of pendingRows) {
      console.warn(
        `::warning title=AI generation failed::comparison ${row.slug} skipped after ${MAX_ATTEMPTS} attempts`
      );
    }
  }
  console.info(`  Comparisons done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function generatePackageSummaries(staleIds: number[]) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();
  const weeklyDownloadsByPackage = await getWeeklyDownloadMap(staleIds);

  for (let i = 0; i < staleIds.length; i++) {
    const pkgId = staleIds[i];
    const t = Date.now();
    try {
      const [pkgRow] = await db.select().from(packages).where(eq(packages.id, pkgId));

      const override = getPackageOverride(pkgRow.name);
      const tier = override?.tier;

      const modelConfig = resolveModel(tier);
      console.info(
        `  [${i + 1}/${staleIds.length}] ${pkgRow.name} — ${modelConfig.model}${override?.context ? " +context" : ""}`
      );

      const pkgData = await getPackageData(pkgRow, weeklyDownloadsByPackage);
      const prompt = buildPackageSummaryPrompt(pkgData, override?.context, "legacy");
      const generated = await generateWithContentValidation<PackageSummaryContent>(
        prompt,
        modelConfig,
        legacyPackageSummaryInputSchema,
        validatePackageSummaryContent,
        `[${i + 1}/${staleIds.length}] ${pkgRow.name}`
      );

      if (!generated.validation.valid) {
        console.warn(
          `  [${i + 1}/${staleIds.length}] SKIP ${pkgRow.name} — retry still has ${generated.validation.violations.length} validation issue(s) (${elapsed(t)})`
        );
        for (const violation of generated.validation.violations) console.warn(`    ${violation}`);
        errors++;
        continue;
      }

      const data = legacyPackageSummarySchema.parse(generated.data);
      const { model, usage } = generated;

      await db
        .insert(packageAiContent)
        .values({
          packageId: pkgId,
          summary: data.summary,
          whenToUse: data.whenToUse,
          whenNotToUse: data.whenNotToUse,
          versionWhenGenerated: pkgRow.latestVersion,
          aiModel: model,
          generatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: packageAiContent.packageId,
          set: {
            summary: data.summary,
            whenToUse: data.whenToUse,
            whenNotToUse: data.whenNotToUse,
            versionWhenGenerated: pkgRow.latestVersion,
            aiModel: model,
            generatedAt: new Date(),
          },
        });

      success++;
      const stats = getUsageStats();
      console.info(
        `  [${i + 1}/${staleIds.length}] ✓ ${pkgRow.name} — ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
      );

      if (i < staleIds.length - 1) await delay(500);
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      console.warn(
        `  [${i + 1}/${staleIds.length}] ERR pkg#${pkgId}: ${(e as Error).message} (${elapsed(t)})`
      );
      errors++;
    }
  }

  console.info(`  Package summaries done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function generateCategoryOverviews(
  staleCats: Awaited<ReturnType<typeof findStaleCategories>>["stale"]
) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();

  for (let i = 0; i < staleCats.length; i++) {
    const cat = staleCats[i];
    const t = Date.now();
    try {
      const pkgRows = await db
        .select({ id: packages.id, name: packages.name })
        .from(packageCategories)
        .innerJoin(packages, eq(packageCategories.packageId, packages.id))
        .where(eq(packageCategories.categoryId, cat.id));

      const weeklyDownloadsByPackage = await getWeeklyDownloadMap(pkgRows.map((p) => p.id));
      const packageList = pkgRows.map((p) => ({
        name: p.name,
        weeklyDownloads: weeklyDownloadsByPackage.get(p.id) ?? null,
      }));

      const catTier = getEffectiveTier(pkgRows.map((p) => p.name));

      const catOverride = getCategoryOverride(cat.slug);
      const modelConfig = resolveModel(catTier);
      console.info(
        `  [${i + 1}/${staleCats.length}] ${cat.slug} — ${pkgRows.length} pkgs, ${modelConfig.model}${catOverride?.context ? " +context" : ""}`
      );
      const prompt = buildCategoryOverviewPrompt(
        cat.name,
        packageList,
        catOverride?.context,
        "legacy"
      );
      const generated = await generateWithContentValidation<CategoryOverviewContent>(
        prompt,
        modelConfig,
        legacyCategoryOverviewInputSchema,
        validateCategoryOverviewContent,
        `[${i + 1}/${staleCats.length}] ${cat.slug}`
      );

      if (!generated.validation.valid) {
        console.warn(
          `  [${i + 1}/${staleCats.length}] SKIP ${cat.slug} — retry still has ${generated.validation.violations.length} validation issue(s) (${elapsed(t)})`
        );
        for (const violation of generated.validation.violations) console.warn(`    ${violation}`);
        errors++;
        continue;
      }

      const data = legacyCategoryOverviewSchema.parse(generated.data);
      const { model, usage } = generated;

      await db
        .update(categories)
        .set({
          description: data.overview,
          aiModel: model,
          generatedAt: new Date(),
        })
        .where(eq(categories.id, cat.id));

      success++;
      const stats = getUsageStats();
      console.info(
        `  [${i + 1}/${staleCats.length}] ✓ ${cat.slug} — ${usage.promptTokens}+${usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
      );

      if (i < staleCats.length - 1) await delay(500);
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      console.warn(
        `  [${i + 1}/${staleCats.length}] ERR ${cat.slug}: ${(e as Error).message} (${elapsed(t)})`
      );
      errors++;
    }
  }

  console.info(
    `  Category overviews done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`
  );
  return { success, errors };
}

export async function runLegacyAiGeneration() {
  const { db: lazyDb, warmupDb } = await import("./db");
  db = lazyDb;
  const mainStart = Date.now();
  console.info("=== AI Content Generation ===");
  await warmupDb();

  const overrides = loadOverrides();
  const defaultModel = resolveModel();
  const tier1Model = resolveModel("tier1");
  const tier1PkgCount = Object.values(overrides.packages).filter((p) => p.tier === "tier1").length;

  console.info(`Default model: ${defaultModel.model}`);
  console.info(
    `Tier 1 model:  ${tier1Model.model}${tier1Model.baseURL ? ` (${new URL(tier1Model.baseURL).hostname})` : ""}`
  );
  console.info(`Tier 1 packages: ${tier1PkgCount}`);
  console.info(`Budget limit: $${parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.50").toFixed(2)}`);
  if (TIER_FILTER) console.info(`Tier filter: ${TIER_FILTER}`);
  console.info();

  if (!DRY_RUN) {
    console.info("Step 0: Validating models...");
    const modelsToValidate = new Map<string, ReturnType<typeof resolveModel>>();
    modelsToValidate.set(defaultModel.model, defaultModel);
    if (tier1Model.model !== defaultModel.model) {
      modelsToValidate.set(tier1Model.model, tier1Model);
    }

    for (const [name, config] of modelsToValidate) {
      const t = Date.now();
      console.info(`  Validating ${name}...`);
      const valid = await validateModel(config);
      if (!valid) {
        console.error(`Error: Model '${name}' not available.`);
        process.exit(1);
      }
      console.info(`  ${name} OK (${elapsed(t)})`);
    }
    console.info();
  }

  console.info("Step 1: Ensuring comparison pairs...");
  const pairsCreated = DRY_RUN ? 0 : await ensureComparisonPairs();
  process.stdout.write(
    DRY_RUN ? "  Skipped in dry-run mode\n\n" : `  Done — ${pairsCreated} unique pairs\n\n`
  );

  console.info("Step 2: Finding stale content...");
  const compResult = await findStaleComparisons();
  const pkgResult = await findStalePackages();
  const catResult = await findStaleCategories();

  let filteredComps = compResult.stale;
  let filteredPkgIds = pkgResult.stale;
  let filteredCats = catResult.stale;

  if (TIER_FILTER) {
    const t = Date.now();
    console.info(`\n  Filtering by tier: ${TIER_FILTER}`);
    const allPkgRows = await db.select({ id: packages.id, name: packages.name }).from(packages);
    const nameById = new Map(allPkgRows.map((p) => [p.id, p.name]));

    filteredComps = compResult.stale.filter((row) => {
      const nameA = nameById.get(row.packageAId!);
      const nameB = nameById.get(row.packageBId!);
      if (!nameA || !nameB) return false;
      return matchesTier(getEffectiveTier([nameA, nameB]), TIER_FILTER);
    });

    filteredPkgIds = pkgResult.stale.filter((id) => {
      const name = nameById.get(id);
      if (!name) return false;
      return matchesTier(getPackageOverride(name)?.tier, TIER_FILTER);
    });

    const catPkgs = await db
      .select({ categoryId: packageCategories.categoryId, name: packages.name })
      .from(packageCategories)
      .innerJoin(packages, eq(packageCategories.packageId, packages.id));
    const catPkgNames = new Map<number, string[]>();
    for (const row of catPkgs) {
      const arr = catPkgNames.get(row.categoryId) ?? [];
      arr.push(row.name);
      catPkgNames.set(row.categoryId, arr);
    }

    filteredCats = catResult.stale.filter((cat) => {
      const names = catPkgNames.get(cat.id) ?? [];
      if (names.length === 0) return false;
      return matchesTier(getEffectiveTier(names), TIER_FILTER);
    });

    console.info(
      `  Comparisons:  ${compResult.stale.length} stale → ${filteredComps.length} matching`
    );
    console.info(
      `  Packages:     ${pkgResult.stale.length} stale → ${filteredPkgIds.length} matching`
    );
    console.info(
      `  Categories:   ${catResult.stale.length} stale → ${filteredCats.length} matching`
    );
    console.info(`  (${elapsed(t)})`);
  }

  const runAll = ONLY.size === 0;
  const estCompCount = runAll || ONLY.has("comparisons") ? filteredComps.length : 0;
  const estPkgCount = runAll || ONLY.has("packages") ? filteredPkgIds.length : 0;
  const estCatCount = runAll || ONLY.has("categories") ? filteredCats.length : 0;

  const estimateModels = TIER_FILTER
    ? [resolveModel(TIER_FILTER).model]
    : [...new Set([defaultModel.model, tier1Model.model])];
  const estimates = estimateModels.map((model) =>
    estimateTokens(estCompCount, estPkgCount, estCatCount, model)
  );
  const est = estimates.reduce((highest, candidate) =>
    candidate.cost > highest.cost ? candidate : highest
  );
  if (estimateModels.length > 1) {
    process.stdout.write(
      "  Note: Cost estimate uses the higher configured model list-price projection\n"
    );
  }

  console.info();
  if (ONLY.size > 0) console.info(`Filter: --only=${[...ONLY].join(",")}`);
  console.info("Items to generate:");
  console.info(
    `  Comparisons:        ${estCompCount} (of ${compResult.total} total)${estCompCount === 0 && filteredComps.length > 0 ? " [skipped]" : ""}`
  );
  console.info(
    `  Package summaries:  ${estPkgCount} (of ${pkgResult.total} total)${estPkgCount === 0 && filteredPkgIds.length > 0 ? " [skipped]" : ""}`
  );
  console.info(
    `  Category overviews: ${estCatCount} (of ${catResult.total} total)${estCatCount === 0 && filteredCats.length > 0 ? " [skipped]" : ""}`
  );
  console.info();
  console.info(`Estimated tokens: ~${Math.round(est.tokens / 1000)}K`);
  console.info(`Estimated cost:   ~$${est.cost.toFixed(2)}`);
  console.info(`Estimated time:   ~${est.minutes} min`);
  console.info();

  const totalToGenerate = estCompCount + estPkgCount + estCatCount;

  if (totalToGenerate === 0) {
    console.info("Nothing to generate. All content is up to date.");
    process.exit(0);
  }

  if (DRY_RUN) {
    console.info("Dry run complete. No API calls made.");
    process.exit(0);
  }

  const proceed = await confirm("Proceed?");
  if (!proceed) {
    console.info("Aborted.");
    process.exit(0);
  }

  let compStats = { success: 0, errors: 0 };
  let pkgStats = { success: 0, errors: 0 };
  let catStats = { success: 0, errors: 0 };

  try {
    if (filteredComps.length > 0 && (runAll || ONLY.has("comparisons"))) {
      console.info(`\nStep 4: Generating comparisons (${filteredComps.length})...`);
      compStats = await generateComparisons(filteredComps);
    }

    if (filteredPkgIds.length > 0 && (runAll || ONLY.has("packages"))) {
      console.info(`\nStep 5: Generating package summaries (${filteredPkgIds.length})...`);
      pkgStats = await generatePackageSummaries(filteredPkgIds);
    }

    if (filteredCats.length > 0 && (runAll || ONLY.has("categories"))) {
      console.info(`\nStep 6: Generating category overviews (${filteredCats.length})...`);
      catStats = await generateCategoryOverviews(filteredCats);
    }
  } catch (e) {
    if (e instanceof BudgetExceededError) {
      console.warn(`\n${e.message} — stopping gracefully.`);
    } else {
      throw e;
    }
  }

  const usage = getUsageStats();
  console.info("\n=== Summary ===");
  console.info(`Comparisons:        ${compStats.success} OK, ${compStats.errors} errors`);
  console.info(`Package summaries:  ${pkgStats.success} OK, ${pkgStats.errors} errors`);
  console.info(`Category overviews: ${catStats.success} OK, ${catStats.errors} errors`);
  console.info();
  console.info(
    `Tokens used: ${usage.promptTokens.toLocaleString()} input + ${usage.completionTokens.toLocaleString()} output`
  );
  console.info(`Total cost:  $${usage.totalCost.toFixed(4)}`);
  console.info(`Budget:      $${usage.totalCost.toFixed(4)} / $${usage.budgetLimit.toFixed(2)}`);
  console.info(`Total time:  ${elapsed(mainStart)}`);
}

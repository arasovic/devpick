import { eq } from "drizzle-orm";
import type { z } from "zod";
import {
  packages,
  comparisons,
  packageAiContent,
  categories,
  packageCategories,
} from "../../../src/lib/schema";
import {
  callModel,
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
  dropUnsupportedCriteria,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
  type ContentValidationResult,
  type CategoryOverviewContent,
  type ComparisonContent,
  type PackageSummaryContent,
} from "./ai-content-shape";
import {
  categoryOverviewInputSchema,
  categoryOverviewSchema,
  comparisonContentInputSchema,
  comparisonContentSchema,
  packageSummaryInputSchema,
  packageSummarySchema,
} from "./ai-response-schemas";
import {
  loadOverrides,
  buildComparisonContext,
  getPackageOverride,
  getCategoryOverride,
  resolveModel,
  getEffectiveTier,
  sameModel,
  type ResolvedModel,
} from "./ai-overrides";
import { delay, runWithConcurrency } from "../api";
import {
  confirm,
  dbRetry,
  elapsed,
  ensureComparisonPairs,
  filterStaleByTier,
  getPackageData,
  getWeeklyDownloadMap,
  parseGenerationArgs,
  type GenerationDb,
} from "./ai-generation-support";
import { isCategoryContentStale, isTextOutdated, pickExpired } from "./ai-staleness";
import { emitWarningAnnotation } from "../step-summary";

let db: GenerationDb;

const {
  dryRun: DRY_RUN,
  force: FORCE,
  yes: YES,
  tierFilter: TIER_FILTER,
  only: ONLY,
} = parseGenerationArgs(process.argv.slice(2));

function resolveGenerationModel(packageNames: string[]): ResolvedModel {
  return resolveModel(getEffectiveTier(packageNames));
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
        generatedAt: comparisons.generatedAt,
      })
      .from(comparisons),
    db
      .select({
        id: packages.id,
        name: packages.name,
        latestVersion: packages.latestVersion,
        deprecated: packages.deprecated,
      })
      .from(packages),
  ]);
  console.info(`  ${rows.length} comparisons, ${allPkgs.length} packages fetched (${elapsed(t)})`);

  const pkgMap = new Map(allPkgs.map((p) => [p.id, p]));
  const packageFor = (id: number | null) => (id === null ? undefined : pkgMap.get(id));
  const isModelStale = (row: (typeof rows)[number]) => {
    const names = [packageFor(row.packageAId)?.name, packageFor(row.packageBId)?.name];
    const expectedModel = resolveGenerationModel(names.filter((name) => name !== undefined)).model;
    return !sameModel(row.aiModel, expectedModel);
  };

  const isStale = (row: (typeof rows)[number]) => {
    const pkgA = packageFor(row.packageAId);
    const pkgB = packageFor(row.packageBId);
    return (
      FORCE ||
      isModelStale(row) ||
      isTextOutdated(row.verdictText, [
        { writtenFor: row.versionA, latest: pkgA?.latestVersion, deprecated: pkgA?.deprecated },
        { writtenFor: row.versionB, latest: pkgB?.latestVersion, deprecated: pkgB?.deprecated },
      ])
    );
  };
  const stale = rows.filter(isStale);
  const fresh = rows.filter((row) => !isStale(row));
  const modelStale = stale.filter((row) => row.verdictText && isModelStale(row)).length;
  console.info(
    `  Stale comparisons: ${stale.length}/${rows.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, fresh, total: rows.length };
}

async function findStalePackages() {
  const t = Date.now();
  console.info("  Fetching packages + AI content...");
  const [allPkgs, existing] = await Promise.all([
    db
      .select({
        id: packages.id,
        name: packages.name,
        latestVersion: packages.latestVersion,
        deprecated: packages.deprecated,
      })
      .from(packages),
    db.select().from(packageAiContent),
  ]);
  console.info(`  ${allPkgs.length} packages, ${existing.length} existing AI rows (${elapsed(t)})`);

  const existingMap = new Map(existing.map((e) => [e.packageId, e]));

  let modelStale = 0;
  const stale = allPkgs
    .filter((pkg) => {
      const ai = existingMap.get(pkg.id);
      if (FORCE || !ai) return true;
      if (!sameModel(ai.aiModel, resolveGenerationModel([pkg.name]).model)) {
        modelStale++;
        return true;
      }
      return isTextOutdated(ai.summary, [
        {
          writtenFor: ai.versionWhenGenerated,
          latest: pkg.latestVersion,
          deprecated: pkg.deprecated,
        },
      ]);
    })
    .map((pkg) => pkg.id);
  const staleIds = new Set<number | null>(stale);
  const fresh = existing.filter((ai) => !staleIds.has(ai.packageId));

  console.info(
    `  Stale packages: ${stale.length}/${allPkgs.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, fresh, total: allPkgs.length };
}

async function findStaleCategories() {
  const t = Date.now();
  console.info("  Fetching categories...");
  const [allCats, memberships] = await Promise.all([
    db.select().from(categories),
    db
      .select({ categoryId: packageCategories.categoryId, name: packages.name })
      .from(packageCategories)
      .innerJoin(packages, eq(packageCategories.packageId, packages.id)),
  ]);
  const memberNames = new Map<number, string[]>();
  for (const { categoryId, name } of memberships) {
    memberNames.set(categoryId, [...(memberNames.get(categoryId) ?? []), name]);
  }
  const isModelStale = (category: (typeof allCats)[number]) =>
    !sameModel(category.aiModel, resolveGenerationModel(memberNames.get(category.id) ?? []).model);
  const isExpired = (category: (typeof allCats)[number]) =>
    isCategoryContentStale(category.generatedAt, Date.now());
  const stale = FORCE
    ? allCats
    : allCats.filter((c) => !c.description || isExpired(c) || isModelStale(c));
  const modelStale = stale.filter((c) => c.description && isModelStale(c)).length;
  console.info(
    `  Stale categories: ${stale.length}/${allCats.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""} (${elapsed(t)})`
  );
  return { stale, total: allCats.length };
}

function estimateTokens(
  compCount: number,
  pkgCount: number,
  catCount: number,
  model: string
): { tokens: number; cost: number; minutes: number } {
  const compInput = compCount * 2360;
  const compOutput = compCount * 465;
  const pkgInput = pkgCount * 1600;
  const pkgOutput = pkgCount * 395;
  const catInput = catCount * 540;
  const catOutput = catCount * 175;

  const totalTokens = compInput + compOutput + pkgInput + pkgOutput + catInput + catOutput;
  const cost =
    estimateCost(compInput * 4, compOutput, model) +
    estimateCost(pkgInput * 4, pkgOutput, model) +
    estimateCost(catInput * 4, catOutput, model);

  const callsPerMinute = 20;
  const totalCalls = compCount + pkgCount + catCount;
  const minutes = Math.ceil(totalCalls / callsPerMinute);

  return { tokens: totalTokens, cost, minutes };
}

async function generateWithContentValidation<T>(
  prompt: PromptConfig,
  modelConfig: ResolvedModel,
  schema: z.ZodType<T>,
  validate: (data: T) => ContentValidationResult,
  label: string
): Promise<ValidatedGeneration<T>> {
  const first = await callModel(prompt.system, prompt.user, prompt.maxTokens, schema, modelConfig);
  const firstValidation = validate(first.data);

  if (firstValidation.valid) {
    return { ...first, validation: firstValidation };
  }

  console.warn(
    `  ${label} content validation failed (finish=${first.finishReason}, out=${first.usage.completionTokens} tok), retrying...`
  );
  for (const violation of firstValidation.violations) console.warn(`    ${violation}`);

  const corrected = buildShapeCorrectionPrompt(prompt, first.data, firstValidation.violations);
  const retry = await callModel<T>(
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
    db,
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

        const modelConfig = resolveGenerationModel([pkgARow.name, pkgBRow.name]);
        const context = buildComparisonContext(row.slug, pkgARow.name, pkgBRow.name);
        console.info(
          `  [${i + 1}/${totalThisRound}] ${row.slug} — ${modelConfig.model}${context ? " +context" : ""}`
        );

        const [pkgAData, pkgBData] = await Promise.all([
          getPackageData(db, pkgARow, weeklyDownloadsByPackage),
          getPackageData(db, pkgBRow, weeklyDownloadsByPackage),
        ]);

        const prompt = buildComparisonPrompt(pkgAData, pkgBData, context);
        const generated = await generateWithContentValidation<ComparisonContent>(
          prompt,
          modelConfig,
          comparisonContentInputSchema.transform(dropUnsupportedCriteria),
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

        const data = comparisonContentSchema.parse(generated.data);
        const { model, usage } = generated;

        await dbRetry(() =>
          db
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
            .where(eq(comparisons.id, row.id))
        );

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
  const weeklyDownloadsByPackage = await getWeeklyDownloadMap(db, staleIds);

  for (let i = 0; i < staleIds.length; i++) {
    const pkgId = staleIds[i];
    const t = Date.now();
    try {
      const [pkgRow] = await db.select().from(packages).where(eq(packages.id, pkgId));

      const override = getPackageOverride(pkgRow.name);
      const modelConfig = resolveGenerationModel([pkgRow.name]);
      console.info(
        `  [${i + 1}/${staleIds.length}] ${pkgRow.name} — ${modelConfig.model}${override?.context ? " +context" : ""}`
      );

      const pkgData = await getPackageData(db, pkgRow, weeklyDownloadsByPackage);
      const prompt = buildPackageSummaryPrompt(pkgData, override?.context);
      const generated = await generateWithContentValidation<PackageSummaryContent>(
        prompt,
        modelConfig,
        packageSummaryInputSchema,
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

      const data = packageSummarySchema.parse(generated.data);
      const { model, usage } = generated;

      await dbRetry(() =>
        db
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
          })
      );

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

  if (errors > 0) emitWarningAnnotation(`AI generation failed: ${errors} package summaries failed`);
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
        .select({
          id: packages.id,
          name: packages.name,
          description: packages.description,
          deprecated: packages.deprecated,
        })
        .from(packageCategories)
        .innerJoin(packages, eq(packageCategories.packageId, packages.id))
        .where(eq(packageCategories.categoryId, cat.id));

      const weeklyDownloadsByPackage = await getWeeklyDownloadMap(
        db,
        pkgRows.map((p) => p.id)
      );
      const packageList = pkgRows.map((p) => ({
        name: p.name,
        description: p.description,
        deprecated: p.deprecated,
        weeklyDownloads: weeklyDownloadsByPackage.get(p.id) ?? null,
      }));

      const catOverride = getCategoryOverride(cat.slug);
      const modelConfig = resolveGenerationModel(pkgRows.map((p) => p.name));
      console.info(
        `  [${i + 1}/${staleCats.length}] ${cat.slug} — ${pkgRows.length} pkgs, ${modelConfig.model}${catOverride?.context ? " +context" : ""}`
      );
      const prompt = buildCategoryOverviewPrompt(cat.name, packageList, catOverride?.context);
      const generated = await generateWithContentValidation<CategoryOverviewContent>(
        prompt,
        modelConfig,
        categoryOverviewInputSchema,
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

      const data = categoryOverviewSchema.parse(generated.data);
      const { model, usage } = generated;

      await dbRetry(() =>
        db
          .update(categories)
          .set({
            description: data.overview,
            aiModel: model,
            generatedAt: new Date(),
          })
          .where(eq(categories.id, cat.id))
      );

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

  if (errors > 0)
    emitWarningAnnotation(`AI generation failed: ${errors} category overviews failed`);
  console.info(
    `  Category overviews done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`
  );
  return { success, errors };
}

export async function runAiContentGeneration() {
  const { db: lazyDb, warmupDb } = await import("../db");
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
  console.info(`Budget limit: $${getUsageStats().budgetLimit.toFixed(2)}`);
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
  const pairsCreated = DRY_RUN ? 0 : await ensureComparisonPairs(db);
  process.stdout.write(
    DRY_RUN ? "  Skipped in dry-run mode\n\n" : `  Done — ${pairsCreated} unique pairs\n\n`
  );

  console.info("Step 2: Finding stale content...");
  const compResult = await findStaleComparisons();
  const pkgResult = await findStalePackages();
  const catResult = await findStaleCategories();
  const expired = new Set<object>(
    pickExpired([...compResult.fresh, ...pkgResult.fresh], Date.now())
  );
  console.info(`  Texts to refresh because of their age: ${expired.size}`);

  const stale = {
    comparisons: [...compResult.stale, ...compResult.fresh.filter((row) => expired.has(row))],
    packageIds: [
      ...pkgResult.stale,
      ...pkgResult.fresh.flatMap((ai) =>
        expired.has(ai) && ai.packageId !== null ? [ai.packageId] : []
      ),
    ],
    categories: catResult.stale,
  };
  const filtered = TIER_FILTER ? await filterStaleByTier(db, TIER_FILTER, stale) : stale;
  const filteredComps = filtered.comparisons;
  const filteredPkgIds = filtered.packageIds;
  const filteredCats = filtered.categories;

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

  const proceed = await confirm("Proceed?", YES);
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
      emitWarningAnnotation(
        `AI budget exhausted: ${e.message}; remaining content was not generated`
      );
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

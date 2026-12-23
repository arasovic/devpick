import { db } from "../lib/db";
import {
  packages,
  comparisons,
  categories,
  packageCategories,
  githubStats,
  bundleStats,
  dailyDownloads,
} from "../../src/lib/schema";
import { eq, desc } from "drizzle-orm";
import { callModel, getUsageStats } from "../lib/openai";
import {
  legacyCategoryOverviewSchema,
  legacyComparisonContentSchema,
  legacyPackageSummarySchema,
} from "../lib/legacy-ai-response-schemas";
import {
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  buildCategoryOverviewPrompt,
  validateMetricClaims,
} from "../lib/prompts";
import {
  loadOverrides,
  getPackageOverride,
  getComparisonOverride,
  resolveModel,
  getEffectiveTier,
  mergeContext,
} from "../lib/ai-overrides";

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

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function bulletCount(text: string): number {
  return text.split("\n").filter((l) => l.trim().startsWith("- ")).length;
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
    db.select().from(githubStats).where(eq(githubStats.packageId, pkgRow.id)).limit(1),
    db.select().from(bundleStats).where(eq(bundleStats.packageId, pkgRow.id)).limit(1),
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

function divider(title: string) {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`  ${title}`);
  console.log(`${"═".repeat(60)}\n`);
}

async function testComparison(slug: string, modelOverride?: string) {
  const [row] = await db.select().from(comparisons).where(eq(comparisons.slug, slug)).limit(1);
  if (!row) {
    console.log(`  SKIP: comparison "${slug}" not found in DB`);
    return;
  }

  const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
  const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));

  const modelConfig = modelOverride
    ? { model: modelOverride }
    : resolveModel(getEffectiveTier([pkgARow.name, pkgBRow.name]));

  const [pkgAData, pkgBData] = await Promise.all([
    getPackageData(pkgARow),
    getPackageData(pkgBRow),
  ]);

  const compOverride = getComparisonOverride(slug);
  const pkgACtx = getPackageOverride(pkgARow.name)?.context;
  const pkgBCtx = getPackageOverride(pkgBRow.name)?.context;
  const context = mergeContext(
    pkgACtx ? `About ${pkgARow.name}: ${pkgACtx}` : undefined,
    pkgBCtx ? `About ${pkgBRow.name}: ${pkgBCtx}` : undefined,
    compOverride?.context
  );

  const prompt = buildComparisonPrompt(pkgAData, pkgBData, context);

  divider(`COMPARISON: ${slug} [${modelConfig.model}]`);

  const { data, usage } = await callModel<ComparisonResult>(
    prompt.system,
    prompt.user,
    prompt.maxTokens,
    legacyComparisonContentSchema,
    modelConfig
  );

  const verdictWords = wordCount(data.verdict);
  const criteriaCount = Object.keys(data.criteria).length;
  const validation = validateMetricClaims(data.verdict, pkgAData, pkgBData);

  console.log(`VERDICT (${verdictWords} words):`);
  console.log(data.verdict);
  console.log(`\nCRITERIA (${criteriaCount}):`);
  for (const [name, val] of Object.entries(data.criteria)) {
    console.log(`  ${name}: a="${val.a}" | b="${val.b}" | winner=${val.winner}`);
  }
  console.log(`\nVALIDATION: ${validation.valid ? "PASS" : "FAIL"}`);
  if (!validation.valid) {
    for (const v of validation.violations) console.log(`  ${v}`);
  }
  console.log(`TOKENS: ${usage.promptTokens} input + ${usage.completionTokens} output`);

  return {
    slug,
    model: modelConfig.model,
    verdictWords,
    criteriaCount,
    validationPass: validation.valid,
    violations: validation.violations.length,
    tokens: usage.promptTokens + usage.completionTokens,
  };
}

async function testPackage(name: string, modelOverride?: string) {
  const [pkgRow] = await db.select().from(packages).where(eq(packages.name, name)).limit(1);
  if (!pkgRow) {
    console.log(`  SKIP: package "${name}" not found in DB`);
    return;
  }

  const override = getPackageOverride(name);
  const modelConfig = modelOverride ? { model: modelOverride } : resolveModel(override?.tier);
  const pkgData = await getPackageData(pkgRow);
  const prompt = buildPackageSummaryPrompt(pkgData, override?.context);

  divider(`PACKAGE: ${name} [${modelConfig.model}]`);

  const { data, usage } = await callModel<PackageSummaryResult>(
    prompt.system,
    prompt.user,
    prompt.maxTokens,
    legacyPackageSummarySchema,
    modelConfig
  );

  const summaryWords = wordCount(data.summary);
  const useCount = bulletCount(data.whenToUse);
  const notUseCount = bulletCount(data.whenNotToUse);

  console.log(`SUMMARY (${summaryWords} words):`);
  console.log(data.summary);
  console.log(`\nWHEN TO USE (${useCount} bullets):`);
  console.log(data.whenToUse);
  console.log(`\nWHEN NOT TO USE (${notUseCount} bullets):`);
  console.log(data.whenNotToUse);
  console.log(`TOKENS: ${usage.promptTokens} input + ${usage.completionTokens} output`);

  return {
    name,
    model: modelConfig.model,
    summaryWords,
    useCount,
    notUseCount,
    tokens: usage.promptTokens + usage.completionTokens,
  };
}

async function testCategory(slug: string, modelOverride?: string) {
  const [cat] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  if (!cat) {
    console.log(`  SKIP: category "${slug}" not found in DB`);
    return;
  }

  const pkgRows = await db
    .select({ id: packages.id, name: packages.name })
    .from(packageCategories)
    .innerJoin(packages, eq(packageCategories.packageId, packages.id))
    .where(eq(packageCategories.categoryId, cat.id));

  const packageList = await Promise.all(
    pkgRows.map(async (p) => ({
      name: p.name,
      weeklyDownloads: await getWeeklyDownloads(p.id),
    }))
  );

  const modelConfig = modelOverride
    ? { model: modelOverride }
    : resolveModel(getEffectiveTier(pkgRows.map((p) => p.name)));

  const prompt = buildCategoryOverviewPrompt(cat.name, packageList);

  divider(`CATEGORY: ${slug} [${modelConfig.model}]`);

  const { data, usage } = await callModel<CategoryOverviewResult>(
    prompt.system,
    prompt.user,
    prompt.maxTokens,
    legacyCategoryOverviewSchema,
    modelConfig
  );

  const overviewWords = wordCount(data.overview);

  console.log(`OVERVIEW (${overviewWords} words):`);
  console.log(data.overview);
  console.log(`TOKENS: ${usage.promptTokens} input + ${usage.completionTokens} output`);

  return {
    slug,
    model: modelConfig.model,
    overviewWords,
    tokens: usage.promptTokens + usage.completionTokens,
  };
}

async function main() {
  loadOverrides();

  const modelOverride = process.argv.find((a) => a.startsWith("--model="))?.split("=")[1];

  const testComparisons = ["ava-vs-cypress", "got-vs-superagent", "jspdf-vs-pdfkit"];
  const testPackages = ["chalk", "winston"];
  const testCategories = ["logging"];

  console.log("=== AI Prompt Test ===");
  console.log(`Model override: ${modelOverride ?? "none (using tier defaults)"}`);
  console.log(
    `Testing ${testComparisons.length} comparisons, ${testPackages.length} packages, ${testCategories.length} categories\n`
  );

  const compResults = [];
  for (const slug of testComparisons) {
    const t = Date.now();
    try {
      const r = await testComparison(slug, modelOverride);
      if (r) compResults.push({ ...r, timeMs: Date.now() - t });
    } catch (e) {
      console.log(`\n  ERROR in comparison "${slug}": ${(e as Error).message}`);
      compResults.push({
        slug,
        model: "?",
        verdictWords: 0,
        criteriaCount: 0,
        validationPass: false,
        violations: 0,
        tokens: 0,
        error: true,
        timeMs: Date.now() - t,
      });
    }
  }

  const pkgResults = [];
  for (const name of testPackages) {
    const t = Date.now();
    try {
      const r = await testPackage(name, modelOverride);
      if (r) pkgResults.push({ ...r, timeMs: Date.now() - t });
    } catch (e) {
      console.log(`\n  ERROR in package "${name}": ${(e as Error).message}`);
      pkgResults.push({
        name,
        model: "?",
        summaryWords: 0,
        useCount: 0,
        notUseCount: 0,
        tokens: 0,
        error: true,
        timeMs: Date.now() - t,
      });
    }
  }

  const catResults = [];
  for (const slug of testCategories) {
    const t = Date.now();
    try {
      const r = await testCategory(slug, modelOverride);
      if (r) catResults.push({ ...r, timeMs: Date.now() - t });
    } catch (e) {
      console.log(`\n  ERROR in category "${slug}": ${(e as Error).message}`);
      catResults.push({
        slug,
        model: "?",
        overviewWords: 0,
        tokens: 0,
        error: true,
        timeMs: Date.now() - t,
      });
    }
  }

  divider("SUMMARY");

  console.log("COMPARISONS:");
  console.log(
    "  Slug                          | Model              | Words | Criteria | Valid | Time"
  );
  console.log("  " + "-".repeat(90));
  for (const r of compResults) {
    const time = "timeMs" in r ? `${((r.timeMs as number) / 1000).toFixed(1)}s` : "?";
    console.log(
      `  ${r.slug.padEnd(30)} | ${r.model.padEnd(18)} | ${String(r.verdictWords).padStart(5)} | ${String(r.criteriaCount).padStart(8)} | ${(r.validationPass ? "PASS" : "FAIL").padStart(5)} | ${time}`
    );
  }

  console.log("\nPACKAGES:");
  console.log("  Name                          | Model              | Words | Use | NotUse | Time");
  console.log("  " + "-".repeat(85));
  for (const r of pkgResults) {
    const time = "timeMs" in r ? `${((r.timeMs as number) / 1000).toFixed(1)}s` : "?";
    console.log(
      `  ${r.name.padEnd(30)} | ${r.model.padEnd(18)} | ${String(r.summaryWords).padStart(5)} | ${String(r.useCount).padStart(3)} | ${String(r.notUseCount).padStart(6)} | ${time}`
    );
  }

  console.log("\nCATEGORIES:");
  console.log("  Slug                          | Model              | Words | Time");
  console.log("  " + "-".repeat(70));
  for (const r of catResults) {
    const time = "timeMs" in r ? `${((r.timeMs as number) / 1000).toFixed(1)}s` : "?";
    console.log(
      `  ${r.slug.padEnd(30)} | ${r.model.padEnd(18)} | ${String(r.overviewWords).padStart(5)} | ${time}`
    );
  }

  const usage = getUsageStats();
  console.log(`\nTOTAL COST: $${usage.totalCost.toFixed(4)}`);
  console.log(`TOKENS: ${usage.promptTokens} input + ${usage.completionTokens} output`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

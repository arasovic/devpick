import { db, warmupDb } from "./lib/db";
import {
  packages,
  comparisons,
  packageAiContent,
  categories,
  packageCategories,
  githubStats,
  bundleStats,
  dailyDownloads,
  packageGrounding,
} from "../src/lib/schema";
import { eq, desc, inArray } from "drizzle-orm";
import {
  generateJSON,
  validateModel,
  getUsageStats,
  estimateCost,
  BudgetExceededError,
} from "./lib/openai";
import {
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  buildCategoryOverviewPrompt,
} from "./lib/prompts";
import {
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "./lib/ai-content-shape";
import {
  categoryOverviewInputSchema,
  categoryOverviewSchema,
  comparisonContentInputSchema,
  comparisonContentSchema,
  packageSummaryInputSchema,
  packageSummarySchema,
} from "./lib/ai-response-schemas";
import { groundingClaimSchema } from "./lib/ai-response-schemas";
import {
  loadOverrides,
  getPackageOverride,
  getComparisonOverride,
  getCategoryOverride,
  resolveModel,
  getEffectiveTier,
  mergeContext,
  sameModel,
} from "./lib/ai-overrides";
import { delay } from "./lib/api";
import * as readline from "readline";
import {
  buildCategoryFingerprint,
  buildComparisonFingerprint,
  buildPackageFingerprint,
  hashGroundingText,
  MAX_PROMPT_GROUNDING_CHARS,
  type GroundingSource,
} from "./lib/package-grounding";
import {
  isCategoryContentStale,
  isComparisonContentStale,
  isPackageContentStale,
} from "./lib/ai-staleness";
import { generateWithGroundingValidation } from "./lib/grounding-verification";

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

type PackageGroundingRow = typeof packageGrounding.$inferSelect;

let groundingByPackageId = new Map<number, PackageGroundingRow>();
const groundingRunStats = {
  npmSources: 0,
  githubSources: 0,
  missingSources: 0,
  missingSkips: 0,
  verifierCorrections: 0,
  finalVerificationFailures: 0,
};

function getBaseGroundingSource(
  packageId: number,
  packageName: string,
  expectedVersion: string | null
): GroundingSource | null {
  const row = groundingByPackageId.get(packageId);
  if (
    !row ||
    !expectedVersion ||
    row.packageVersion !== expectedVersion ||
    (row.sourceKind !== "npm_readme" && row.sourceKind !== "github_readme")
  ) {
    return null;
  }
  return {
    packageName,
    kind: row.sourceKind,
    text: row.sourceText,
    hash: row.sourceHash,
    url: row.sourceUrl,
  };
}

function getPackageGroundingSources(
  packageId: number,
  packageName: string,
  expectedVersion: string | null,
  editorialContext?: string | null
): GroundingSource[] {
  const base = getBaseGroundingSource(packageId, packageName, expectedVersion);
  if (!base) return [];
  const sources = [base];
  if (editorialContext) {
    sources.push({
      packageName,
      kind: "editorial_context",
      text: editorialContext,
      hash: hashGroundingText(editorialContext),
    });
  }
  return sources;
}

function expectedPackageFingerprint(
  packageId: number,
  packageName: string,
  expectedVersion: string | null
): string | null {
  const source = groundingByPackageId.get(packageId);
  if (!source || !expectedVersion || source.packageVersion !== expectedVersion) return null;
  return buildPackageFingerprint(
    source.sourceHash,
    hashGroundingText(getPackageOverride(packageName)?.context ?? "")
  );
}

function buildComparisonContext(
  slug: string,
  packageAName: string,
  packageBName: string
): string | undefined {
  const packageAContext = getPackageOverride(packageAName)?.context;
  const packageBContext = getPackageOverride(packageBName)?.context;
  return mergeContext(
    packageAContext ? `About ${packageAName}: ${packageAContext}` : undefined,
    packageBContext ? `About ${packageBName}: ${packageBContext}` : undefined,
    getComparisonOverride(slug)?.context
  );
}

function warnGroundingUnavailable(contentType: string, identifier: string, reason: string): void {
  groundingRunStats.missingSkips++;
  console.warn(`::warning title=AI grounding unavailable::${contentType} ${identifier} ${reason}`);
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
          pkgRows[i].name < pkgRows[j].name ? [pkgRows[i], pkgRows[j]] : [pkgRows[j], pkgRows[i]];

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
    console.log(
      `  Inserted batch ${Math.floor(i / BATCH) + 1}/${Math.ceil(allPairs.length / BATCH)} (${elapsed(t)})`
    );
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
        comparisonData: comparisons.comparisonData,
        aiModel: comparisons.aiModel,
        groundingFingerprint: comparisons.groundingFingerprint,
      })
      .from(comparisons),
    db
      .select({ id: packages.id, name: packages.name, latestVersion: packages.latestVersion })
      .from(packages),
  ]);
  console.log(`  ${rows.length} comparisons, ${allPkgs.length} packages fetched (${elapsed(t)})`);

  const pkgMap = new Map(allPkgs.map((pkg) => [pkg.id, pkg]));
  const stale = rows.filter((row) => {
    const pkgA = pkgMap.get(row.packageAId!);
    const pkgB = pkgMap.get(row.packageBId!);
    if (!pkgA || !pkgB) return true;
    const sourceA = groundingByPackageId.get(pkgA.id);
    const sourceB = groundingByPackageId.get(pkgB.id);
    const context = buildComparisonContext(row.slug, pkgA.name, pkgB.name);
    const expectedFingerprint =
      sourceA?.packageVersion === pkgA.latestVersion &&
      sourceB?.packageVersion === pkgB.latestVersion
        ? buildComparisonFingerprint([sourceA.sourceHash, sourceB.sourceHash], context ?? "")
        : null;
    const expectedModel = resolveModel(getEffectiveTier([pkgA.name, pkgB.name])).model;
    return isComparisonContentStale({
      hasContent: !!row.verdictText && !!row.comparisonData,
      sameModel: sameModel(row.aiModel, expectedModel),
      versionsMatch: pkgA.latestVersion === row.versionA && pkgB.latestVersion === row.versionB,
      storedFingerprint: row.groundingFingerprint,
      expectedFingerprint,
      force: FORCE,
    });
  });

  const modelStale = stale.filter((row) => {
    const pkgA = pkgMap.get(row.packageAId!);
    const pkgB = pkgMap.get(row.packageBId!);
    if (!pkgA || !pkgB || !row.verdictText) return false;
    return !sameModel(row.aiModel, resolveModel(getEffectiveTier([pkgA.name, pkgB.name])).model);
  }).length;
  console.log(
    `  Stale comparisons: ${stale.length}/${rows.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: rows.length };
}

async function findStalePackages() {
  const t = Date.now();
  console.log("  Fetching packages + AI content...");
  const [allPkgs, existing] = await Promise.all([
    db
      .select({ id: packages.id, name: packages.name, latestVersion: packages.latestVersion })
      .from(packages),
    db.select().from(packageAiContent),
  ]);
  console.log(`  ${allPkgs.length} packages, ${existing.length} existing AI rows (${elapsed(t)})`);

  const existingMap = new Map(existing.map((e) => [e.packageId, e]));
  let modelStale = 0;
  const stale = allPkgs
    .filter((pkg) => {
      const ai = existingMap.get(pkg.id);
      const expectedModel = resolveModel(getPackageOverride(pkg.name)?.tier).model;
      if (ai && !sameModel(ai.aiModel, expectedModel)) modelStale++;
      return isPackageContentStale({
        hasContent: !!ai?.summary && !!ai.whenToUse && !!ai.whenNotToUse,
        sameModel: sameModel(ai?.aiModel, expectedModel),
        sameVersion: pkg.latestVersion === ai?.versionWhenGenerated,
        storedFingerprint: ai?.groundingFingerprint ?? null,
        expectedFingerprint: expectedPackageFingerprint(pkg.id, pkg.name, pkg.latestVersion),
        force: FORCE,
      });
    })
    .map((pkg) => pkg.id);

  console.log(
    `  Stale packages: ${stale.length}/${allPkgs.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: allPkgs.length };
}

async function findStaleCategories() {
  const t = Date.now();
  console.log("  Fetching categories...");
  const [allCats, memberships] = await Promise.all([
    db.select().from(categories),
    db
      .select({
        categoryId: packageCategories.categoryId,
        packageId: packages.id,
        name: packages.name,
        latestVersion: packages.latestVersion,
      })
      .from(packageCategories)
      .innerJoin(packages, eq(packageCategories.packageId, packages.id)),
  ]);
  const membersByCategory = new Map<number, typeof memberships>();
  for (const membership of memberships) {
    const members = membersByCategory.get(membership.categoryId) ?? [];
    members.push(membership);
    membersByCategory.set(membership.categoryId, members);
  }
  const stale = allCats.filter((category) => {
    const members = membersByCategory.get(category.id) ?? [];
    const packageFingerprints = members.map((member) => ({
      packageId: member.packageId,
      fingerprint: expectedPackageFingerprint(member.packageId, member.name, member.latestVersion),
    }));
    const expectedFingerprint = packageFingerprints.every((item) => item.fingerprint)
      ? buildCategoryFingerprint(
          packageFingerprints.map((item) => ({
            packageId: item.packageId,
            fingerprint: item.fingerprint!,
          })),
          getCategoryOverride(category.slug)?.context ?? ""
        )
      : null;
    const expectedModel = resolveModel(
      getEffectiveTier(members.map((member) => member.name))
    ).model;
    return isCategoryContentStale({
      hasContent: !!category.description,
      sameModel: sameModel(category.aiModel, expectedModel),
      storedFingerprint: category.groundingFingerprint,
      expectedFingerprint,
      generatedAt: category.generatedAt,
      now: new Date(),
      force: FORCE,
    });
  });
  const modelStale = stale.filter((category) => {
    const members = membersByCategory.get(category.id) ?? [];
    return (
      !!category.description &&
      !sameModel(
        category.aiModel,
        resolveModel(getEffectiveTier(members.map((member) => member.name))).model
      )
    );
  }).length;
  console.log(
    `  Stale categories: ${stale.length}/${allCats.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""} (${elapsed(t)})`
  );
  return {
    stale,
    total: allCats.length,
    sourceCountByCategory: new Map(
      [...membersByCategory].map(([categoryId, members]) => [categoryId, members.length])
    ),
  };
}

const MAX_GROUNDED_GENERATION_CALLS = 3;
const MAX_GROUNDING_VERIFICATION_CALLS = 2;
const MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS = 1_200;
const CORRECTION_PROMPT_OVERHEAD_CHARS = 12_000;

function estimateGroundedItemCost(input: {
  itemCount: number;
  basePromptChars: number;
  maxOutputTokens: number;
  sourceCount: number;
  model?: string;
}): { tokens: number; cost: number } {
  const sourceChars = input.sourceCount * MAX_PROMPT_GROUNDING_CHARS;
  const generationPromptChars =
    input.itemCount * (input.basePromptChars + CORRECTION_PROMPT_OVERHEAD_CHARS) + sourceChars;
  const verifierPromptChars = sourceChars + input.itemCount * (input.maxOutputTokens * 4 + 4_000);
  const generationOutputTokens = input.itemCount * input.maxOutputTokens;
  const verifierOutputTokens = input.itemCount * MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS;
  const cost =
    MAX_GROUNDED_GENERATION_CALLS *
      estimateCost(generationPromptChars, generationOutputTokens, input.model) +
    MAX_GROUNDING_VERIFICATION_CALLS *
      estimateCost(verifierPromptChars, verifierOutputTokens, input.model);
  const tokens =
    MAX_GROUNDED_GENERATION_CALLS *
      (Math.ceil(generationPromptChars / 4) + generationOutputTokens) +
    MAX_GROUNDING_VERIFICATION_CALLS * (Math.ceil(verifierPromptChars / 4) + verifierOutputTokens);
  return { tokens, cost };
}

function estimateTokens(
  compCount: number,
  pkgCount: number,
  catCount: number,
  catSourceCount: number,
  model?: string
): { tokens: number; cost: number; minutes: number } {
  const estimates = [
    estimateGroundedItemCost({
      itemCount: compCount,
      basePromptChars: 3_000,
      maxOutputTokens: 3_500,
      sourceCount: compCount * 2,
      model,
    }),
    estimateGroundedItemCost({
      itemCount: pkgCount,
      basePromptChars: 2_200,
      maxOutputTokens: 1_500,
      sourceCount: pkgCount,
      model,
    }),
    estimateGroundedItemCost({
      itemCount: catCount,
      basePromptChars: 1_600 + (catCount > 0 ? Math.ceil(catSourceCount / catCount) * 20_000 : 0),
      maxOutputTokens: 600,
      sourceCount: catSourceCount,
      model,
    }),
  ];

  const totalTokens = estimates.reduce((total, estimate) => total + estimate.tokens, 0);
  const cost = estimates.reduce((total, estimate) => total + estimate.cost, 0);

  const callsPerMinute = 20;
  const totalCalls =
    (compCount + pkgCount + catCount) *
    (MAX_GROUNDED_GENERATION_CALLS + MAX_GROUNDING_VERIFICATION_CALLS);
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
  staleRows: Awaited<ReturnType<typeof findStaleComparisons>>["stale"]
) {
  const MAX_ATTEMPTS = 1;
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

    for (let i = 0; i < pendingRows.length; i++) {
      const row = pendingRows[i];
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
        const context = buildComparisonContext(row.slug, pkgARow.name, pkgBRow.name);
        const sourcesA = getPackageGroundingSources(
          pkgARow.id,
          pkgARow.name,
          pkgARow.latestVersion,
          pkgACtx
        );
        const sourcesB = getPackageGroundingSources(
          pkgBRow.id,
          pkgBRow.name,
          pkgBRow.latestVersion,
          pkgBCtx
        );
        if (sourcesA.length === 0 || sourcesB.length === 0) {
          warnGroundingUnavailable("comparison", row.slug, "missing_package_source");
          failedThisRound.push(row);
          continue;
        }
        const sources = [...sourcesA, ...sourcesB];
        if (compOverride?.context) {
          for (const packageName of [pkgARow.name, pkgBRow.name]) {
            sources.push({
              packageName,
              kind: "editorial_context",
              text: compOverride.context,
              hash: hashGroundingText(compOverride.context),
            });
          }
        }
        const sourceA = groundingByPackageId.get(pkgARow.id)!;
        const sourceB = groundingByPackageId.get(pkgBRow.id)!;
        const fingerprint = buildComparisonFingerprint(
          [sourceA.sourceHash, sourceB.sourceHash],
          context ?? ""
        );
        const groundedPkgA = { ...pkgAData, grounding: sourcesA };
        const groundedPkgB = { ...pkgBData, grounding: sourcesB };
        const prompt = buildComparisonPrompt(groundedPkgA, groundedPkgB, context);
        const generated = await generateWithGroundingValidation({
          prompt,
          sources,
          inputSchema: comparisonContentInputSchema,
          outputSchema: comparisonContentSchema,
          validateShape: (content) =>
            validateComparisonContent(content, groundedPkgA, groundedPkgB),
          generate: (activePrompt, schema) =>
            generateJSON(
              activePrompt.system,
              activePrompt.user,
              activePrompt.maxTokens,
              schema,
              modelConfig
            ),
          verify: (verificationPrompt, schema) =>
            generateJSON(
              verificationPrompt.system,
              verificationPrompt.user,
              verificationPrompt.maxTokens,
              schema,
              modelConfig
            ),
          persist: async (data, model) => {
            await db
              .update(comparisons)
              .set({
                verdictText: data.verdict,
                comparisonData: data.criteria,
                versionA: pkgARow.latestVersion,
                versionB: pkgBRow.latestVersion,
                aiModel: model,
                groundingFingerprint: fingerprint,
                generatedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(comparisons.id, row.id));
          },
        });

        groundingRunStats.verifierCorrections += generated.groundingCorrections;
        if (!generated.ok) {
          if (generated.reason === "grounding_verification_failed") {
            groundingRunStats.finalVerificationFailures++;
          }
          console.warn(
            `  [${i + 1}/${totalThisRound}] SKIP ${row.slug} — ${generated.reason}: ${generated.violations.join("; ")}`
          );
          failedThisRound.push(row);
          continue;
        }

        success++;
        const criteriaCount = Object.keys(generated.data.criteria).length;
        const stats = getUsageStats();
        console.info(
          `  [${i + 1}/${totalThisRound}] ✓ ${row.slug} — ${criteriaCount} criteria, ${generated.usage.promptTokens}+${generated.usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
        );

        if (i < pendingRows.length - 1) await delay(500);
      } catch (e) {
        if (e instanceof BudgetExceededError) throw e;
        console.warn(
          `  [${i + 1}/${totalThisRound}] ERR ${row.slug}: ${(e as Error).message} (${elapsed(t)})`
        );
        failedThisRound.push(row);
      }
    }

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
      console.log(
        `  [${i + 1}/${staleIds.length}] ${pkgRow.name} — ${modelConfig.model}${override?.context ? " +context" : ""}`
      );

      const pkgData = await getPackageData(pkgRow, weeklyDownloadsByPackage);
      const sources = getPackageGroundingSources(
        pkgRow.id,
        pkgRow.name,
        pkgRow.latestVersion,
        override?.context
      );
      const fingerprint = expectedPackageFingerprint(pkgRow.id, pkgRow.name, pkgRow.latestVersion);
      if (sources.length === 0 || !fingerprint) {
        warnGroundingUnavailable("package", pkgRow.name, "missing_package_source");
        errors++;
        continue;
      }
      const groundedPkg = { ...pkgData, grounding: sources };
      const prompt = buildPackageSummaryPrompt(groundedPkg, override?.context);
      const generated = await generateWithGroundingValidation({
        prompt,
        sources,
        inputSchema: packageSummaryInputSchema,
        outputSchema: packageSummarySchema,
        validateShape: validatePackageSummaryContent,
        generate: (activePrompt, schema) =>
          generateJSON(
            activePrompt.system,
            activePrompt.user,
            activePrompt.maxTokens,
            schema,
            modelConfig
          ),
        verify: (verificationPrompt, schema) =>
          generateJSON(
            verificationPrompt.system,
            verificationPrompt.user,
            verificationPrompt.maxTokens,
            schema,
            modelConfig
          ),
        persist: async (data, model) => {
          await db
            .insert(packageAiContent)
            .values({
              packageId: pkgId,
              summary: data.summary,
              whenToUse: data.whenToUse,
              whenNotToUse: data.whenNotToUse,
              versionWhenGenerated: pkgRow.latestVersion,
              aiModel: model,
              groundingFingerprint: fingerprint,
              groundedFacts: data.groundingClaims,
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
                groundingFingerprint: fingerprint,
                groundedFacts: data.groundingClaims,
                generatedAt: new Date(),
              },
            });
        },
      });

      groundingRunStats.verifierCorrections += generated.groundingCorrections;
      if (!generated.ok) {
        if (generated.reason === "grounding_verification_failed") {
          groundingRunStats.finalVerificationFailures++;
        }
        console.warn(
          `  [${i + 1}/${staleIds.length}] SKIP ${pkgRow.name} — ${generated.reason}: ${generated.violations.join("; ")} (${elapsed(t)})`
        );
        errors++;
        continue;
      }

      success++;
      const stats = getUsageStats();
      console.log(
        `  [${i + 1}/${staleIds.length}] ✓ ${pkgRow.name} — ${generated.usage.promptTokens}+${generated.usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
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

  console.log(`  Package summaries done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function generateCategoryOverviews(
  staleCats: Awaited<ReturnType<typeof findStaleCategories>>["stale"]
) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();
  const refreshedPackageAi = await db.select().from(packageAiContent);
  const packageAiByPackageId = new Map(refreshedPackageAi.map((row) => [row.packageId, row]));

  for (let i = 0; i < staleCats.length; i++) {
    const cat = staleCats[i];
    const t = Date.now();
    try {
      const pkgRows = await db
        .select({ id: packages.id, name: packages.name, latestVersion: packages.latestVersion })
        .from(packageCategories)
        .innerJoin(packages, eq(packageCategories.packageId, packages.id))
        .where(eq(packageCategories.categoryId, cat.id));

      const weeklyDownloadsByPackage = await getWeeklyDownloadMap(pkgRows.map((p) => p.id));
      const catTier = getEffectiveTier(pkgRows.map((p) => p.name));

      const catOverride = getCategoryOverride(cat.slug);
      const modelConfig = resolveModel(catTier);
      console.log(
        `  [${i + 1}/${staleCats.length}] ${cat.slug} — ${pkgRows.length} pkgs, ${modelConfig.model}${catOverride?.context ? " +context" : ""}`
      );
      const packageList: Array<{
        name: string;
        weeklyDownloads: number | null;
        facts: Array<{ packageName: string; claim: string; evidence: string }>;
      }> = [];
      const sources: GroundingSource[] = [];
      const packageFingerprints: Array<{ packageId: number; fingerprint: string }> = [];
      let missingReason: string | null = null;

      for (const pkg of pkgRows) {
        const ai = packageAiByPackageId.get(pkg.id);
        const expectedFingerprint = expectedPackageFingerprint(pkg.id, pkg.name, pkg.latestVersion);
        const factsResult = groundingClaimSchema.array().safeParse(ai?.groundedFacts);
        if (
          !ai?.groundingFingerprint ||
          !expectedFingerprint ||
          ai.groundingFingerprint !== expectedFingerprint ||
          !factsResult.success ||
          factsResult.data.length === 0
        ) {
          missingReason = `missing_current_facts:${pkg.name}`;
          break;
        }
        const packageSources = getPackageGroundingSources(
          pkg.id,
          pkg.name,
          pkg.latestVersion,
          getPackageOverride(pkg.name)?.context
        );
        if (packageSources.length === 0) {
          missingReason = `missing_package_source:${pkg.name}`;
          break;
        }
        sources.push(...packageSources);
        if (catOverride?.context) {
          sources.push({
            packageName: pkg.name,
            kind: "editorial_context",
            text: catOverride.context,
            hash: hashGroundingText(catOverride.context),
          });
        }
        packageList.push({
          name: pkg.name,
          weeklyDownloads: weeklyDownloadsByPackage.get(pkg.id) ?? null,
          facts: factsResult.data,
        });
        packageFingerprints.push({ packageId: pkg.id, fingerprint: ai.groundingFingerprint });
      }

      if (missingReason || packageList.length === 0) {
        warnGroundingUnavailable("category", cat.slug, missingReason ?? "empty_category");
        errors++;
        continue;
      }

      const fingerprint = buildCategoryFingerprint(packageFingerprints, catOverride?.context ?? "");
      const prompt = buildCategoryOverviewPrompt(cat.name, packageList, catOverride?.context);
      const generated = await generateWithGroundingValidation({
        prompt,
        sources,
        inputSchema: categoryOverviewInputSchema,
        outputSchema: categoryOverviewSchema,
        validateShape: validateCategoryOverviewContent,
        generate: (activePrompt, schema) =>
          generateJSON(
            activePrompt.system,
            activePrompt.user,
            activePrompt.maxTokens,
            schema,
            modelConfig
          ),
        verify: (verificationPrompt, schema) =>
          generateJSON(
            verificationPrompt.system,
            verificationPrompt.user,
            verificationPrompt.maxTokens,
            schema,
            modelConfig
          ),
        persist: async (data, model) => {
          await db
            .update(categories)
            .set({
              description: data.overview,
              aiModel: model,
              groundingFingerprint: fingerprint,
              generatedAt: new Date(),
            })
            .where(eq(categories.id, cat.id));
        },
      });

      groundingRunStats.verifierCorrections += generated.groundingCorrections;
      if (!generated.ok) {
        if (generated.reason === "grounding_verification_failed") {
          groundingRunStats.finalVerificationFailures++;
        }
        console.warn(
          `  [${i + 1}/${staleCats.length}] SKIP ${cat.slug} — ${generated.reason}: ${generated.violations.join("; ")} (${elapsed(t)})`
        );
        errors++;
        continue;
      }

      success++;
      const stats = getUsageStats();
      console.log(
        `  [${i + 1}/${staleCats.length}] ✓ ${cat.slug} — ${generated.usage.promptTokens}+${generated.usage.completionTokens} tok, $${stats.totalCost.toFixed(4)} cumul (${elapsed(t)})`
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

  console.log(`  Category overviews done: ${success} OK, ${errors} errors (${elapsed(stepStart)})`);
  return { success, errors };
}

async function main() {
  const mainStart = Date.now();
  console.log("=== AI Content Generation ===");
  await warmupDb();
  const [groundingRows, packageIds] = await Promise.all([
    db.select().from(packageGrounding),
    db.select({ id: packages.id }).from(packages),
  ]);
  groundingByPackageId = new Map(groundingRows.map((row) => [row.packageId, row]));
  groundingRunStats.npmSources = groundingRows.filter(
    (row) => row.sourceKind === "npm_readme"
  ).length;
  groundingRunStats.githubSources = groundingRows.filter(
    (row) => row.sourceKind === "github_readme"
  ).length;
  groundingRunStats.missingSources = Math.max(0, packageIds.length - groundingRows.length);

  const overrides = loadOverrides();
  const defaultModel = resolveModel();
  const tier1Model = resolveModel("tier1");
  const tier1PkgCount = Object.values(overrides.packages).filter((p) => p.tier === "tier1").length;

  console.log(`Default model: ${defaultModel.model}`);
  console.log(
    `Tier 1 model:  ${tier1Model.model}${tier1Model.baseURL ? ` (${new URL(tier1Model.baseURL).hostname})` : ""}`
  );
  console.log(`Tier 1 packages: ${tier1PkgCount}`);
  console.log(`Budget limit: $${parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.50").toFixed(2)}`);
  if (TIER_FILTER) console.log(`Tier filter: ${TIER_FILTER}`);
  console.log();

  if (!DRY_RUN) {
    console.log("Step 0: Validating models...");
    const modelsToValidate = new Map<string, ReturnType<typeof resolveModel>>();
    modelsToValidate.set(defaultModel.model, defaultModel);
    if (tier1Model.model !== defaultModel.model) {
      modelsToValidate.set(tier1Model.model, tier1Model);
    }

    for (const [name, config] of modelsToValidate) {
      const t = Date.now();
      console.log(`  Validating ${name}...`);
      const valid = await validateModel(config);
      if (!valid) {
        console.error(`Error: Model '${name}' not available.`);
        process.exit(1);
      }
      console.log(`  ${name} OK (${elapsed(t)})`);
    }
    console.log();
  }

  console.log("Step 1: Ensuring comparison pairs...");
  const pairsCreated = DRY_RUN ? 0 : await ensureComparisonPairs();
  process.stdout.write(
    DRY_RUN ? "  Skipped in dry-run mode\n\n" : `  Done — ${pairsCreated} unique pairs\n\n`
  );

  console.log("Step 2: Finding stale content...");
  const compResult = await findStaleComparisons();
  const pkgResult = await findStalePackages();
  const catResult = await findStaleCategories();

  let filteredComps = compResult.stale;
  let filteredPkgIds = pkgResult.stale;
  let filteredCats = catResult.stale;

  if (TIER_FILTER) {
    const t = Date.now();
    console.log(`\n  Filtering by tier: ${TIER_FILTER}`);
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

    console.log(
      `  Comparisons:  ${compResult.stale.length} stale → ${filteredComps.length} matching`
    );
    console.log(
      `  Packages:     ${pkgResult.stale.length} stale → ${filteredPkgIds.length} matching`
    );
    console.log(
      `  Categories:   ${catResult.stale.length} stale → ${filteredCats.length} matching`
    );
    console.log(`  (${elapsed(t)})`);
  }

  const runAll = ONLY.size === 0;
  const estCompCount = runAll || ONLY.has("comparisons") ? filteredComps.length : 0;
  const estPkgCount = runAll || ONLY.has("packages") ? filteredPkgIds.length : 0;
  const estCatCount = runAll || ONLY.has("categories") ? filteredCats.length : 0;
  const estCatSourceCount =
    runAll || ONLY.has("categories")
      ? filteredCats.reduce(
          (total, category) => total + (catResult.sourceCountByCategory.get(category.id) ?? 0),
          0
        )
      : 0;

  const estimateModels = TIER_FILTER
    ? [resolveModel(TIER_FILTER).model]
    : [...new Set([defaultModel.model, tier1Model.model])];
  const estimates = estimateModels.map((model) =>
    estimateTokens(estCompCount, estPkgCount, estCatCount, estCatSourceCount, model)
  );
  const est = estimates.reduce((highest, candidate) =>
    candidate.cost > highest.cost ? candidate : highest
  );
  if (estimateModels.length > 1) {
    process.stdout.write(
      "  Note: Cost estimate uses the higher configured model list-price projection\n"
    );
  }

  console.log();
  if (ONLY.size > 0) console.log(`Filter: --only=${[...ONLY].join(",")}`);
  console.log("Items to generate:");
  console.log(
    `  Comparisons:        ${estCompCount} (of ${compResult.total} total)${estCompCount === 0 && filteredComps.length > 0 ? " [skipped]" : ""}`
  );
  console.log(
    `  Package summaries:  ${estPkgCount} (of ${pkgResult.total} total)${estPkgCount === 0 && filteredPkgIds.length > 0 ? " [skipped]" : ""}`
  );
  console.log(
    `  Category overviews: ${estCatCount} (of ${catResult.total} total)${estCatCount === 0 && filteredCats.length > 0 ? " [skipped]" : ""}`
  );
  console.log();
  console.log(`Estimated tokens: ~${Math.round(est.tokens / 1000)}K`);
  console.log(`Estimated cost:   ~$${est.cost.toFixed(2)}`);
  console.log(`Estimated time:   ~${est.minutes} min`);
  console.log();

  const totalToGenerate = estCompCount + estPkgCount + estCatCount;

  if (totalToGenerate === 0) {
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
    if (filteredComps.length > 0 && (runAll || ONLY.has("comparisons"))) {
      console.log(`\nStep 4: Generating comparisons (${filteredComps.length})...`);
      compStats = await generateComparisons(filteredComps);
    }

    if (filteredPkgIds.length > 0 && (runAll || ONLY.has("packages"))) {
      console.log(`\nStep 5: Generating package summaries (${filteredPkgIds.length})...`);
      pkgStats = await generatePackageSummaries(filteredPkgIds);
    }

    if (filteredCats.length > 0 && (runAll || ONLY.has("categories"))) {
      console.log(`\nStep 6: Generating category overviews (${filteredCats.length})...`);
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
  console.log("\n=== Summary ===");
  console.log(`Comparisons:        ${compStats.success} OK, ${compStats.errors} errors`);
  console.log(`Package summaries:  ${pkgStats.success} OK, ${pkgStats.errors} errors`);
  console.log(`Category overviews: ${catStats.success} OK, ${catStats.errors} errors`);
  console.log(
    `Grounding sources:   ${groundingRunStats.npmSources} npm, ${groundingRunStats.githubSources} GitHub, ${groundingRunStats.missingSources} missing`
  );
  console.log(
    `Grounding checks:    ${groundingRunStats.missingSkips} missing skips, ${groundingRunStats.verifierCorrections} corrections, ${groundingRunStats.finalVerificationFailures} final failures`
  );
  console.log();
  console.log(
    `Tokens used: ${usage.promptTokens.toLocaleString()} input + ${usage.completionTokens.toLocaleString()} output`
  );
  console.log(`Total cost:  $${usage.totalCost.toFixed(4)}`);
  console.log(`Budget:      $${usage.totalCost.toFixed(4)} / $${usage.budgetLimit.toFixed(2)}`);
  console.log(`Total time:  ${elapsed(mainStart)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

import { fileURLToPath } from "node:url";
import { z } from "zod";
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
  packageFacts,
} from "../src/lib/schema";
import { eq, desc, inArray } from "drizzle-orm";
import { estimateCost } from "./lib/openai";
import {
  buildContentAuditPrompt,
  buildFactsCategoryOverviewPrompt,
  buildFactsComparisonPrompt,
  buildFactsPackageSummaryPrompt,
  validateMetricClaims,
  type FactsFirstWriterPayload,
  type PackageData,
} from "./lib/prompts";
import {
  validateCategoryOverviewContent,
  validateComparisonContentShape,
  validatePackageSummaryContent,
  type CategoryOverviewContent,
  type ComparisonContent,
  type ContentValidationResult,
  type PackageSummaryContent,
} from "./lib/ai-content-shape";
import {
  categoryOverviewInputSchema,
  comparisonContentInputSchema,
  constrainFactReferenceIds,
  contentAuditResponseSchema,
  factsFirstCategoryOverviewSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
  packageSummaryInputSchema,
  type FactsFirstCategoryOverview,
  type FactsFirstComparisonContent,
  type FactsFirstPackageSummary,
} from "./lib/ai-response-schemas";
import {
  getPackageOverride,
  getCategoryOverride,
  getEffectiveTier,
  buildComparisonContext,
  resolveRolePolicy,
  sameModel,
} from "./lib/ai-overrides";
import { delay } from "./lib/api";
import * as readline from "readline";
import { hashGroundingText } from "./lib/package-grounding";
import {
  buildFactsBasedCategoryFingerprint,
  buildFactsBasedComparisonFingerprint,
  buildFactsBasedPackageFingerprint,
  isCategoryContentStaleByFacts,
  isComparisonContentStaleByFacts,
  isPackageContentStaleByFacts,
} from "./lib/ai-staleness";
import {
  buildExpectedPackageFactsFields,
  buildPackageFactsFingerprint,
  isPackageFactsCurrent,
  verifiedPackageFactSchema,
  type PackageFactsFreshnessFields,
  type VerifiedPackageFact,
} from "./lib/package-facts";
import {
  callStructuredRole,
  preflightRoleModel,
  RoleCallError,
  type RoleModelPolicy,
  type RoleTransportClient,
  type StructuredRoleCall,
} from "./lib/ai-model-policy";
import { createOpenRouterClient, buildStrictResponseFormat } from "./lib/ai-canary-openrouter";
import {
  generateGroundedContent,
  type ContentAuditAdapter,
  type ContentWriterAdapter,
  type PromptConfig,
} from "./lib/grounded-content";
import { runLegacyAiGeneration } from "./lib/legacy-ai-content";

type DbModule = Awaited<typeof import("./lib/db")>;
let db: DbModule["db"];

const args = process.argv.slice(2);
export type GenerationMode = "legacy" | "facts-first";

export function resolveGenerationMode(args: string[]): GenerationMode {
  const legacy = args.includes("--legacy");
  const factsFirst = args.includes("--facts-first");
  if (legacy && factsFirst) {
    throw new Error("--legacy and --facts-first cannot be combined");
  }
  return factsFirst ? "facts-first" : "legacy";
}

const GENERATION_MODE = resolveGenerationMode(args);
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

export interface TaskGroundingRow {
  packageVersion: string;
  sourceHash: string;
}

export interface TaskFactRow {
  packageVersion: string;
  groundingFingerprint: string;
  sourceHash: string;
  spanAlgorithmVersion: string;
  factSchemaVersion: string;
  extractionModel: string;
  extractionPromptVersion: string;
  verificationModel: string;
  verificationPromptVersion: string;
  facts: unknown;
}

export interface TaskPolicies {
  extractorModel: string;
  verifierModel: string;
  extractorPromptVersion: string;
  verifierPromptVersion: string;
}

export type GenerationSkipCode =
  | "missing_grounding"
  | "stale_grounding"
  | "missing_facts"
  | "stale_facts"
  | "invalid_facts";

export type GenerationTaskResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: GenerationSkipCode; member?: string };

export function buildFactFingerprintFromRow(row: TaskFactRow, editorialHash: string): string {
  return buildPackageFactsFingerprint({
    sourceHash: row.sourceHash,
    editorialHash,
    spanAlgorithmVersion: row.spanAlgorithmVersion,
    factSchemaVersion: row.factSchemaVersion,
    extractionPromptVersion: row.extractionPromptVersion,
    extractionModel: row.extractionModel,
    verificationPromptVersion: row.verificationPromptVersion,
    verificationModel: row.verificationModel,
  });
}

function storedFactFields(row: TaskFactRow): PackageFactsFreshnessFields {
  return {
    packageVersion: row.packageVersion,
    groundingFingerprint: row.groundingFingerprint,
    sourceHash: row.sourceHash,
    spanAlgorithmVersion: row.spanAlgorithmVersion,
    factSchemaVersion: row.factSchemaVersion,
    extractionModel: row.extractionModel,
    extractionPromptVersion: row.extractionPromptVersion,
    verificationModel: row.verificationModel,
    verificationPromptVersion: row.verificationPromptVersion,
  };
}

export interface MemberFactsInput {
  name: string;
  latestVersion: string | null;
  grounding?: TaskGroundingRow;
  factRow?: TaskFactRow;
  editorialContext?: string;
  policies: TaskPolicies;
}

export type ResolvedMemberFacts =
  | { ok: true; facts: VerifiedPackageFact[]; factFingerprint: string }
  | { ok: false; code: GenerationSkipCode };

export function resolveMemberFacts(input: MemberFactsInput): ResolvedMemberFacts {
  if (!input.grounding) return { ok: false, code: "missing_grounding" };
  if (!input.latestVersion || input.grounding.packageVersion !== input.latestVersion) {
    return { ok: false, code: "stale_grounding" };
  }
  if (!input.factRow) return { ok: false, code: "missing_facts" };
  const editorialHash = hashGroundingText(input.editorialContext ?? "");
  const expected = buildExpectedPackageFactsFields({
    packageVersion: input.grounding.packageVersion,
    sourceHash: input.grounding.sourceHash,
    latestVersion: input.latestVersion,
    editorialHash,
    extractionModel: input.policies.extractorModel,
    verificationModel: input.policies.verifierModel,
    extractionPromptVersion: input.policies.extractorPromptVersion,
    verificationPromptVersion: input.policies.verifierPromptVersion,
  });
  if (!expected || !isPackageFactsCurrent({ stored: storedFactFields(input.factRow), expected })) {
    return { ok: false, code: "stale_facts" };
  }
  const parsedFacts = verifiedPackageFactSchema.array().min(1).safeParse(input.factRow.facts);
  if (!parsedFacts.success) return { ok: false, code: "invalid_facts" };
  return {
    ok: true,
    facts: parsedFacts.data,
    factFingerprint: buildFactFingerprintFromRow(input.factRow, editorialHash),
  };
}

export interface PackageGenerationTaskInput {
  packageId: number;
  packageName: string;
  latestVersion: string | null;
  grounding?: TaskGroundingRow;
  factRow?: TaskFactRow;
  editorialContext?: string;
  policies: TaskPolicies;
  packageData: PackageData;
}

export interface PackageGenerationTask {
  kind: "package";
  editorialContext?: string;
  packageId: number;
  packageName: string;
  prompt: PromptConfig;
  factsByPackage: Map<string, VerifiedPackageFact[]>;
  metrics: PackageData;
  inputSchema: typeof packageSummaryInputSchema;
  outputSchema: typeof factsFirstPackageSummarySchema;
  requiredAuditPaths: (content: FactsFirstPackageSummary) => string[];
  validateShape: (content: PackageSummaryContent) => ContentValidationResult;
  fingerprint: string;
}

export function buildPackageGenerationTask(
  input: PackageGenerationTaskInput
): GenerationTaskResult<PackageGenerationTask> {
  const member = resolveMemberFacts({
    name: input.packageName,
    latestVersion: input.latestVersion,
    grounding: input.grounding,
    factRow: input.factRow,
    editorialContext: input.editorialContext,
    policies: input.policies,
  });
  if (!member.ok) return { ok: false, code: member.code };

  const editorialHash = hashGroundingText(input.editorialContext ?? "");
  return {
    ok: true,
    kind: "package",
    editorialContext: input.editorialContext,
    packageId: input.packageId,
    packageName: input.packageName,
    prompt: buildFactsPackageSummaryPrompt(),
    factsByPackage: new Map([[input.packageName, member.facts]]),
    metrics: input.packageData,
    inputSchema: packageSummaryInputSchema,
    outputSchema: factsFirstPackageSummarySchema,
    requiredAuditPaths: () => ["summary", "whenToUse", "whenNotToUse"],
    validateShape: (content) => validatePackageSummaryContent(content),
    fingerprint: buildFactsBasedPackageFingerprint(member.factFingerprint, editorialHash),
  };
}

export interface ComparisonMemberTaskInput {
  packageId: number;
  name: string;
  latestVersion: string | null;
  grounding?: TaskGroundingRow;
  factRow?: TaskFactRow;
  editorialContext?: string;
  data: PackageData;
}

export interface ComparisonGenerationTask {
  kind: "comparison";
  editorialContext?: string;
  slug: string;
  prompt: PromptConfig;
  factsByPackage: Map<string, VerifiedPackageFact[]>;
  metrics: { a: PackageData; b: PackageData };
  inputSchema: typeof comparisonContentInputSchema;
  outputSchema: typeof factsFirstComparisonContentSchema;
  requiredAuditPaths: (content: FactsFirstComparisonContent) => string[];
  validateShape: (content: ComparisonContent) => ContentValidationResult;
  validateMetrics: (content: FactsFirstComparisonContent) => ContentValidationResult;
  fingerprint: string;
}

export function buildComparisonGenerationTask(input: {
  slug: string;
  packageA: ComparisonMemberTaskInput;
  packageB: ComparisonMemberTaskInput;
  context: string;
  policies: TaskPolicies;
}): GenerationTaskResult<ComparisonGenerationTask> {
  const memberA = resolveMemberFacts({
    name: input.packageA.name,
    latestVersion: input.packageA.latestVersion,
    grounding: input.packageA.grounding,
    factRow: input.packageA.factRow,
    editorialContext: input.packageA.editorialContext,
    policies: input.policies,
  });
  if (!memberA.ok) return { ok: false, code: memberA.code, member: input.packageA.name };
  const memberB = resolveMemberFacts({
    name: input.packageB.name,
    latestVersion: input.packageB.latestVersion,
    grounding: input.packageB.grounding,
    factRow: input.packageB.factRow,
    editorialContext: input.packageB.editorialContext,
    policies: input.policies,
  });
  if (!memberB.ok) return { ok: false, code: memberB.code, member: input.packageB.name };

  return {
    ok: true,
    kind: "comparison",
    editorialContext: input.context,
    slug: input.slug,
    prompt: buildFactsComparisonPrompt(),
    factsByPackage: new Map([
      [input.packageA.name, memberA.facts],
      [input.packageB.name, memberB.facts],
    ]),
    metrics: { a: input.packageA.data, b: input.packageB.data },
    inputSchema: comparisonContentInputSchema,
    outputSchema: factsFirstComparisonContentSchema,
    requiredAuditPaths: (content) => [
      "verdict",
      ...Object.keys(content.criteria).flatMap((name) => [
        `criteria.${name}.a`,
        `criteria.${name}.b`,
      ]),
    ],
    validateShape: (content) =>
      validateComparisonContentShape(content, input.packageA.data, input.packageB.data),
    validateMetrics: (content) =>
      validateMetricClaims(content.verdict, input.packageA.data, input.packageB.data),
    fingerprint: buildFactsBasedComparisonFingerprint(
      [memberA.factFingerprint, memberB.factFingerprint],
      input.context
    ),
  };
}

export interface CategoryMemberTaskInput {
  packageId: number;
  name: string;
  latestVersion: string | null;
  grounding?: TaskGroundingRow;
  factRow?: TaskFactRow;
  editorialContext?: string;
  data: PackageData;
}

export interface CategoryGenerationTask {
  kind: "category";
  editorialContext?: string;
  categoryId: number;
  categorySlug: string;
  prompt: PromptConfig;
  factsByPackage: Map<string, VerifiedPackageFact[]>;
  metrics: PackageData[];
  inputSchema: typeof categoryOverviewInputSchema;
  outputSchema: typeof factsFirstCategoryOverviewSchema;
  requiredAuditPaths: (content: FactsFirstCategoryOverview) => string[];
  validateShape: (content: CategoryOverviewContent) => ContentValidationResult;
  fingerprint: string;
}

export function buildCategoryGenerationTask(input: {
  categoryId: number;
  categorySlug: string;
  categoryName: string;
  members: CategoryMemberTaskInput[];
  context: string;
  policies: TaskPolicies;
}): GenerationTaskResult<CategoryGenerationTask> {
  const factsByPackage = new Map<string, VerifiedPackageFact[]>();
  const factFingerprints: Array<{ packageId: number; factFingerprint: string }> = [];
  const metrics: PackageData[] = [];

  for (const member of input.members) {
    const resolved = resolveMemberFacts({
      name: member.name,
      latestVersion: member.latestVersion,
      grounding: member.grounding,
      factRow: member.factRow,
      editorialContext: member.editorialContext,
      policies: input.policies,
    });
    if (!resolved.ok) return { ok: false, code: resolved.code, member: member.name };
    factsByPackage.set(member.name, resolved.facts);
    factFingerprints.push({
      packageId: member.packageId,
      factFingerprint: resolved.factFingerprint,
    });
    metrics.push(member.data);
  }

  return {
    ok: true,
    kind: "category",
    editorialContext: input.context,
    categoryId: input.categoryId,
    categorySlug: input.categorySlug,
    prompt: buildFactsCategoryOverviewPrompt(),
    factsByPackage,
    metrics,
    inputSchema: categoryOverviewInputSchema,
    outputSchema: factsFirstCategoryOverviewSchema,
    requiredAuditPaths: () => ["overview"],
    validateShape: (content) => validateCategoryOverviewContent(content),
    fingerprint: buildFactsBasedCategoryFingerprint(factFingerprints, input.context),
  };
}

export function buildPackagePersistValues(input: {
  packageId: number;
  content: FactsFirstPackageSummary;
  model: string;
  fingerprint: string;
  version: string | null;
}) {
  return {
    packageId: input.packageId,
    summary: input.content.summary,
    whenToUse: input.content.whenToUse,
    whenNotToUse: input.content.whenNotToUse,
    versionWhenGenerated: input.version,
    aiModel: input.model,
    groundingFingerprint: input.fingerprint,
    generatedAt: new Date(),
  };
}

export function buildComparisonPersistValues(input: {
  content: FactsFirstComparisonContent;
  versionA: string | null;
  versionB: string | null;
  model: string;
  fingerprint: string;
}) {
  return {
    verdictText: input.content.verdict,
    comparisonData: input.content.criteria,
    versionA: input.versionA,
    versionB: input.versionB,
    aiModel: input.model,
    groundingFingerprint: input.fingerprint,
    generatedAt: new Date(),
    updatedAt: new Date(),
  };
}

export function buildCategoryPersistValues(input: {
  content: FactsFirstCategoryOverview;
  model: string;
  fingerprint: string;
}) {
  return {
    description: input.content.overview,
    aiModel: input.model,
    groundingFingerprint: input.fingerprint,
    generatedAt: new Date(),
  };
}

function matchesTier(tier: string | undefined, filter: string): boolean {
  if (filter === "default") return !tier || tier === "default";
  return tier === filter;
}

type PackageGroundingRow = typeof packageGrounding.$inferSelect;
type PackageFactsRow = typeof packageFacts.$inferSelect;

let groundingByPackageId = new Map<number, PackageGroundingRow>();
let factsByPackageId = new Map<number, PackageFactsRow>();
const generationRunStats = {
  npmSources: 0,
  githubSources: 0,
  missingSources: 0,
  missingSkips: 0,
  writerCorrections: 0,
  finalFailures: 0,
};

function warnGenerationSkip(contentType: string, identifier: string, reason: string): void {
  generationRunStats.missingSkips++;
  console.warn(`::warning title=AI facts unavailable::${contentType} ${identifier} ${reason}`);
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

type PackageRowForData = Pick<
  typeof packages.$inferSelect,
  "id" | "name" | "description" | "latestVersion" | "license" | "unpackedSize"
>;

async function getPackageData(
  pkgRow: PackageRowForData,
  weeklyDownloadsByPackage?: Map<number, number>
): Promise<PackageData> {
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

function editorialHashFor(packageName: string): string {
  return hashGroundingText(getPackageOverride(packageName)?.context ?? "");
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

async function findStaleComparisons(writerModel: string, taskPolicies: TaskPolicies) {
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
    const factsA = currentFactFingerprint(pkgA, taskPolicies);
    const factsB = currentFactFingerprint(pkgB, taskPolicies);
    const context = buildComparisonContext(row.slug, pkgA.name, pkgB.name) ?? "";
    return isComparisonContentStaleByFacts({
      hasContent: !!row.verdictText && !!row.comparisonData,
      sameModel: sameModel(row.aiModel, writerModel),
      versionsMatch: pkgA.latestVersion === row.versionA && pkgB.latestVersion === row.versionB,
      storedFingerprint: row.groundingFingerprint,
      factFingerprints: factsA && factsB ? [factsA, factsB] : null,
      context,
      force: FORCE,
    });
  });

  const modelStale = stale.filter((row) => {
    const pkgA = pkgMap.get(row.packageAId!);
    const pkgB = pkgMap.get(row.packageBId!);
    if (!pkgA || !pkgB || !row.verdictText) return false;
    return !sameModel(row.aiModel, writerModel);
  }).length;
  console.log(
    `  Stale comparisons: ${stale.length}/${rows.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: rows.length };
}

function currentFactFingerprint(
  pkg: { id: number; name: string; latestVersion: string | null },
  taskPolicies: TaskPolicies
): string | null {
  const grounding = groundingByPackageId.get(pkg.id);
  const factRow = factsByPackageId.get(pkg.id);
  if (!grounding || !factRow) return null;
  const editorialHash = editorialHashFor(pkg.name);
  const expected = buildExpectedPackageFactsFields({
    packageVersion: grounding.packageVersion,
    sourceHash: grounding.sourceHash,
    latestVersion: pkg.latestVersion,
    editorialHash,
    extractionModel: taskPolicies.extractorModel,
    verificationModel: taskPolicies.verifierModel,
  });
  if (!expected || !isPackageFactsCurrent({ stored: storedFactFields(factRow), expected })) {
    return null;
  }
  return buildFactFingerprintFromRow(factRow, editorialHash);
}

async function findStalePackages(writerModel: string, taskPolicies: TaskPolicies) {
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
      if (ai && !sameModel(ai.aiModel, writerModel)) modelStale++;
      const editorialHash = editorialHashFor(pkg.name);
      return isPackageContentStaleByFacts({
        hasContent: !!ai?.summary && !!ai.whenToUse && !!ai.whenNotToUse,
        sameModel: sameModel(ai?.aiModel, writerModel),
        sameVersion: pkg.latestVersion === ai?.versionWhenGenerated,
        storedFingerprint: ai?.groundingFingerprint ?? null,
        factFingerprint: currentFactFingerprint(pkg, taskPolicies),
        editorialHash,
        force: FORCE,
      });
    })
    .map((pkg) => pkg.id);

  console.log(
    `  Stale packages: ${stale.length}/${allPkgs.length}${modelStale > 0 ? ` (${modelStale} model upgrade)` : ""}`
  );
  return { stale, total: allPkgs.length };
}

async function findStaleCategories(writerModel: string, taskPolicies: TaskPolicies) {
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
    const factFingerprints = members
      .map((member) => {
        const fingerprint = currentFactFingerprint(
          { id: member.packageId, name: member.name, latestVersion: member.latestVersion },
          taskPolicies
        );
        return fingerprint ? { packageId: member.packageId, factFingerprint: fingerprint } : null;
      })
      .filter((item) => item !== null) as Array<{ packageId: number; factFingerprint: string }>;
    return isCategoryContentStaleByFacts({
      hasContent: !!category.description,
      sameModel: sameModel(category.aiModel, writerModel),
      storedFingerprint: category.groundingFingerprint,
      members: factFingerprints,
      context: getCategoryOverride(category.slug)?.context ?? "",
      generatedAt: category.generatedAt,
      now: new Date(),
      force: FORCE,
    });
  });
  const modelStale = stale.filter(
    (category) => !!category.description && !sameModel(category.aiModel, writerModel)
  ).length;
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
const CORRECTION_PROMPT_OVERHEAD_CHARS = 12_000;

function estimateGroundedItemCost(input: {
  itemCount: number;
  basePromptChars: number;
  maxOutputTokens: number;
  sourceCount: number;
  model?: string;
}): { tokens: number; cost: number } {
  const generationPromptChars =
    input.itemCount * (input.basePromptChars + CORRECTION_PROMPT_OVERHEAD_CHARS);
  const auditPromptChars = input.itemCount * (input.maxOutputTokens * 4 + 2_000);
  const generationOutputTokens = input.itemCount * input.maxOutputTokens;
  const auditOutputTokens = input.itemCount * 1_200;
  const cost =
    MAX_GROUNDED_GENERATION_CALLS *
      estimateCost(generationPromptChars, generationOutputTokens, input.model) +
    MAX_GROUNDING_VERIFICATION_CALLS *
      estimateCost(auditPromptChars, auditOutputTokens, input.model);
  const tokens =
    MAX_GROUNDED_GENERATION_CALLS *
      (Math.ceil(generationPromptChars / 4) + generationOutputTokens) +
    MAX_GROUNDING_VERIFICATION_CALLS * (Math.ceil(auditPromptChars / 4) + auditOutputTokens);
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
      basePromptChars: 1_600,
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

interface ContentRoleAdapters {
  writeFor(kind: "comparison" | "package" | "category"): ContentWriterAdapter;
  audit: ContentAuditAdapter;
}

const CONTENT_RESPONSE_SCHEMAS: Record<
  "comparison" | "package" | "category",
  z.ZodType<unknown>
> = {
  package: factsFirstPackageSummarySchema,
  comparison: factsFirstComparisonContentSchema,
  category: factsFirstCategoryOverviewSchema,
};

export function createContentAdapters(input: {
  writerPolicy: RoleModelPolicy;
  auditorPolicy: RoleModelPolicy;
  client: RoleTransportClient;
  writerPreflight: { eligible: true; catalogModelId: string };
  auditorPreflight: { eligible: true; catalogModelId: string };
  writerMaxInputBytes?: number;
  auditorMaxInputBytes?: number;
  onSpend: (cost: number) => void;
}): ContentRoleAdapters {
  const formats: Record<
    "comparison" | "package" | "category",
    ReturnType<typeof buildStrictResponseFormat>
  > = {
    package: buildStrictResponseFormat(
      "facts_package_summary_response",
      factsFirstPackageSummarySchema
    ),
    comparison: buildStrictResponseFormat(
      "facts_comparison_response",
      factsFirstComparisonContentSchema
    ),
    category: buildStrictResponseFormat(
      "facts_category_overview_response",
      factsFirstCategoryOverviewSchema
    ),
  };
  const auditFormat = buildStrictResponseFormat(
    "content_audit_response",
    contentAuditResponseSchema
  );

  return {
    writeFor(kind) {
      const format = formats[kind];
      const writerPolicy = input.writerPolicy;
      const writerPreflight = input.writerPreflight;
      const reserveBudget = input.onSpend;
      const client = input.client;
      const responseSchema = CONTENT_RESPONSE_SCHEMAS[kind];
      const adapter: ContentWriterAdapter = {
        async write<T>(writeInput: {
          prompt: PromptConfig;
          payload: unknown;
          schema: z.ZodType<T>;
        }) {
          const payload = writeInput.payload as FactsFirstWriterPayload;
          const factIds = Object.values(payload.facts)
            .flat()
            .map((fact) => fact.id);
          const call = await callStructuredRole({
            policy: writerPolicy,
            schemaName: format.json_schema.name,
            jsonSchema: constrainFactReferenceIds(format.json_schema.schema, factIds),
            systemPrompt: writeInput.prompt.system,
            userPrompt: writeInput.prompt.buildUserPrompt(writeInput.payload),
            schema: responseSchema,
            preflight: writerPreflight,
            reserveBudget,
            client,
            maxInputBytes: input.writerMaxInputBytes,
          });
          return call as unknown as StructuredRoleCall<T>;
        },
      };
      return adapter;
    },
    audit: {
      async audit(auditInput: {
        content: unknown;
        factsByPackage: Map<string, VerifiedPackageFact[]>;
        metrics: unknown;
        requiredPaths: string[];
      }) {
        const prompt = buildContentAuditPrompt(auditInput);
        const factIds = [...auditInput.factsByPackage.values()].flat().map((fact) => fact.id);
        const call = await callStructuredRole({
          policy: input.auditorPolicy,
          schemaName: auditFormat.json_schema.name,
          jsonSchema: constrainFactReferenceIds(auditFormat.json_schema.schema, factIds),
          systemPrompt: prompt.system,
          userPrompt: prompt.user,
          schema: contentAuditResponseSchema,
          preflight: input.auditorPreflight,
          reserveBudget: input.onSpend,
          client: input.client,
          maxInputBytes: input.auditorMaxInputBytes,
        });
        return call;
      },
    },
  };
}

async function generateComparisons(
  staleRows: Awaited<ReturnType<typeof findStaleComparisons>>["stale"],
  adapters: ContentRoleAdapters,
  taskPolicies: TaskPolicies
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

        console.info(`  [${i + 1}/${totalThisRound}] ${row.slug}`);

        const [pkgAData, pkgBData] = await Promise.all([
          getPackageData(pkgARow, weeklyDownloadsByPackage),
          getPackageData(pkgBRow, weeklyDownloadsByPackage),
        ]);

        const context = buildComparisonContext(row.slug, pkgARow.name, pkgBRow.name) ?? "";
        const task = buildComparisonGenerationTask({
          slug: row.slug,
          packageA: {
            packageId: pkgARow.id,
            name: pkgARow.name,
            latestVersion: pkgARow.latestVersion,
            grounding: groundingByPackageId.get(pkgARow.id)
              ? {
                  packageVersion: groundingByPackageId.get(pkgARow.id)!.packageVersion,
                  sourceHash: groundingByPackageId.get(pkgARow.id)!.sourceHash,
                }
              : undefined,
            factRow: factsByPackageId.get(pkgARow.id),
            editorialContext: getPackageOverride(pkgARow.name)?.context,
            data: pkgAData,
          },
          packageB: {
            packageId: pkgBRow.id,
            name: pkgBRow.name,
            latestVersion: pkgBRow.latestVersion,
            grounding: groundingByPackageId.get(pkgBRow.id)
              ? {
                  packageVersion: groundingByPackageId.get(pkgBRow.id)!.packageVersion,
                  sourceHash: groundingByPackageId.get(pkgBRow.id)!.sourceHash,
                }
              : undefined,
            factRow: factsByPackageId.get(pkgBRow.id),
            editorialContext: getPackageOverride(pkgBRow.name)?.context,
            data: pkgBData,
          },
          context,
          policies: taskPolicies,
        });
        if (!task.ok) {
          warnGenerationSkip("comparison", row.slug, `${task.code}:${task.member ?? ""}`);
          failedThisRound.push(row);
          continue;
        }

        const generated = await generateGroundedContent({
          ...task,
          write: adapters.writeFor("comparison"),
          audit: adapters.audit,
          persist: async (data, model) => {
            await db
              .update(comparisons)
              .set(
                buildComparisonPersistValues({
                  content: data,
                  versionA: pkgARow.latestVersion,
                  versionB: pkgBRow.latestVersion,
                  model,
                  fingerprint: task.fingerprint,
                })
              )
              .where(eq(comparisons.id, row.id));
          },
        });

        generationRunStats.writerCorrections += generated.usage.corrections;
        if (!generated.ok) {
          generationRunStats.finalFailures++;
          console.warn(`  [${i + 1}/${totalThisRound}] SKIP ${row.slug} — ${generated.code}`);
          failedThisRound.push(row);
          continue;
        }

        success++;
        const criteriaCount = Object.keys(generated.content.criteria).length;
        console.info(
          `  [${i + 1}/${totalThisRound}] ✓ ${row.slug} — ${criteriaCount} criteria, ${generated.usage.tokens} tok, $${generated.usage.cost.toFixed(4)} (${elapsed(t)})`
        );

        if (i < pendingRows.length - 1) await delay(500);
      } catch (e) {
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

async function generatePackageSummaries(
  staleIds: number[],
  adapters: ContentRoleAdapters,
  taskPolicies: TaskPolicies
) {
  let success = 0;
  let errors = 0;
  const stepStart = Date.now();
  const weeklyDownloadsByPackage = await getWeeklyDownloadMap(staleIds);

  for (let i = 0; i < staleIds.length; i++) {
    const pkgId = staleIds[i];
    const t = Date.now();
    try {
      const [pkgRow] = await db.select().from(packages).where(eq(packages.id, pkgId));
      console.log(`  [${i + 1}/${staleIds.length}] ${pkgRow.name}`);

      const task = buildPackageGenerationTask({
        packageId: pkgId,
        packageName: pkgRow.name,
        latestVersion: pkgRow.latestVersion,
        grounding: groundingByPackageId.get(pkgId)
          ? {
              packageVersion: groundingByPackageId.get(pkgId)!.packageVersion,
              sourceHash: groundingByPackageId.get(pkgId)!.sourceHash,
            }
          : undefined,
        factRow: factsByPackageId.get(pkgId),
        editorialContext: getPackageOverride(pkgRow.name)?.context,
        policies: taskPolicies,
        packageData: await getPackageData(pkgRow, weeklyDownloadsByPackage),
      });
      if (!task.ok) {
        warnGenerationSkip("package", pkgRow.name, task.code);
        errors++;
        continue;
      }

      const generated = await generateGroundedContent({
        ...task,
        write: adapters.writeFor("package"),
        audit: adapters.audit,
        persist: async (data, model) => {
          await db
            .insert(packageAiContent)
            .values(
              buildPackagePersistValues({
                packageId: pkgId,
                content: data,
                model,
                fingerprint: task.fingerprint,
                version: pkgRow.latestVersion,
              })
            )
            .onConflictDoUpdate({
              target: packageAiContent.packageId,
              set: buildPackagePersistValues({
                packageId: pkgId,
                content: data,
                model,
                fingerprint: task.fingerprint,
                version: pkgRow.latestVersion,
              }),
            });
        },
      });

      generationRunStats.writerCorrections += generated.usage.corrections;
      if (!generated.ok) {
        generationRunStats.finalFailures++;
        console.warn(
          `  [${i + 1}/${staleIds.length}] SKIP ${pkgRow.name} — ${generated.code} (${elapsed(t)})`
        );
        errors++;
        continue;
      }

      success++;
      console.log(
        `  [${i + 1}/${staleIds.length}] ✓ ${pkgRow.name} — ${generated.usage.tokens} tok, $${generated.usage.cost.toFixed(4)} (${elapsed(t)})`
      );

      if (i < staleIds.length - 1) await delay(500);
    } catch (e) {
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
  staleCats: Awaited<ReturnType<typeof findStaleCategories>>["stale"],
  adapters: ContentRoleAdapters,
  taskPolicies: TaskPolicies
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
          latestVersion: packages.latestVersion,
          license: packages.license,
          unpackedSize: packages.unpackedSize,
        })
        .from(packageCategories)
        .innerJoin(packages, eq(packageCategories.packageId, packages.id))
        .where(eq(packageCategories.categoryId, cat.id));

      const weeklyDownloadsByPackage = await getWeeklyDownloadMap(pkgRows.map((p) => p.id));
      console.log(`  [${i + 1}/${staleCats.length}] ${cat.slug} — ${pkgRows.length} pkgs`);

      const members: CategoryMemberTaskInput[] = [];
      for (const pkgRow of pkgRows) {
        members.push({
          packageId: pkgRow.id,
          name: pkgRow.name,
          latestVersion: pkgRow.latestVersion,
          grounding: groundingByPackageId.get(pkgRow.id)
            ? {
                packageVersion: groundingByPackageId.get(pkgRow.id)!.packageVersion,
                sourceHash: groundingByPackageId.get(pkgRow.id)!.sourceHash,
              }
            : undefined,
          factRow: factsByPackageId.get(pkgRow.id),
          editorialContext: getPackageOverride(pkgRow.name)?.context,
          data: await getPackageData(pkgRow, weeklyDownloadsByPackage),
        });
      }

      const task = buildCategoryGenerationTask({
        categoryId: cat.id,
        categorySlug: cat.slug,
        categoryName: cat.name,
        members,
        context: getCategoryOverride(cat.slug)?.context ?? "",
        policies: taskPolicies,
      });
      if (!task.ok) {
        warnGenerationSkip("category", cat.slug, `${task.code}:${task.member ?? ""}`);
        errors++;
        continue;
      }

      const generated = await generateGroundedContent({
        ...task,
        write: adapters.writeFor("category"),
        audit: adapters.audit,
        persist: async (data, model) => {
          await db
            .update(categories)
            .set(
              buildCategoryPersistValues({ content: data, model, fingerprint: task.fingerprint })
            )
            .where(eq(categories.id, cat.id));
        },
      });

      generationRunStats.writerCorrections += generated.usage.corrections;
      if (!generated.ok) {
        generationRunStats.finalFailures++;
        console.warn(
          `  [${i + 1}/${staleCats.length}] SKIP ${cat.slug} — ${generated.code} (${elapsed(t)})`
        );
        errors++;
        continue;
      }

      success++;
      console.log(
        `  [${i + 1}/${staleCats.length}] ✓ ${cat.slug} — ${generated.usage.tokens} tok, $${generated.usage.cost.toFixed(4)} (${elapsed(t)})`
      );

      if (i < staleCats.length - 1) await delay(500);
    } catch (e) {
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
  if (GENERATION_MODE === "legacy") {
    await runLegacyAiGeneration();
    return;
  }
  const mainStart = Date.now();
  console.log("=== Facts-first AI Content Generation ===");

  const mode = DRY_RUN ? "dry-run" : "execution";
  const writerDiscovery = resolveRolePolicy("content_writer", mode);
  const auditorDiscovery = resolveRolePolicy("content_auditor", mode);
  const extractorDiscovery = resolveRolePolicy("fact_extractor", mode);
  const verifierDiscovery = resolveRolePolicy("fact_verifier", mode);
  const allPoliciesConfigured =
    writerDiscovery.ok && auditorDiscovery.ok && extractorDiscovery.ok && verifierDiscovery.ok;

  let dbModule: Awaited<typeof import("./lib/db")> | null = null;
  try {
    dbModule = await import("./lib/db");
    await dbModule.warmupDb();
    await dbModule.db.select({ packageId: packageFacts.packageId }).from(packageFacts).limit(1);
  } catch (error) {
    const message = (error as Error).message;
    console.error(
      `Facts-first AI generation requires migration 0012 and a reachable database. ${message}`
    );
    if (!allPoliciesConfigured) {
      console.error(
        "Role policies are unconfigured for fact extraction, fact verification, content writing, or content audit."
      );
    }
    process.exit(1);
  }
  db = dbModule.db;

  if (!allPoliciesConfigured) {
    console.error(
      "Role policies are unconfigured for fact extraction, fact verification, content writing, or content audit."
    );
    process.exit(1);
  }

  const writerPolicy = writerDiscovery.ok ? writerDiscovery.policy : null;
  const auditorPolicy = auditorDiscovery.ok ? auditorDiscovery.policy : null;
  const taskPolicies: TaskPolicies = {
    extractorModel: extractorDiscovery.ok ? extractorDiscovery.policy.model : "",
    verifierModel: verifierDiscovery.ok ? verifierDiscovery.policy.model : "",
    extractorPromptVersion: extractorDiscovery.ok ? extractorDiscovery.policy.promptVersion : "",
    verifierPromptVersion: verifierDiscovery.ok ? verifierDiscovery.policy.promptVersion : "",
  };
  const writerModel = writerPolicy?.model ?? "";

  const [groundingRows, factRows, packageIds] = await Promise.all([
    db.select().from(packageGrounding),
    db.select().from(packageFacts),
    db.select({ id: packages.id }).from(packages),
  ]);
  groundingByPackageId = new Map(groundingRows.map((row) => [row.packageId, row]));
  factsByPackageId = new Map(factRows.map((row) => [row.packageId, row]));
  generationRunStats.npmSources = groundingRows.filter(
    (row) => row.sourceKind === "npm_readme"
  ).length;
  generationRunStats.githubSources = groundingRows.filter(
    (row) => row.sourceKind === "github_readme"
  ).length;
  generationRunStats.missingSources = Math.max(0, packageIds.length - groundingRows.length);

  console.log(`Writer model: ${writerModel}`);
  console.log(`Auditor model: ${auditorPolicy?.model}`);
  console.log(`Budget limit: $${parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.50").toFixed(2)}`);
  if (TIER_FILTER) console.log(`Tier filter: ${TIER_FILTER}`);
  console.log();

  console.log("Step 1: Ensuring comparison pairs...");
  const pairsCreated = DRY_RUN ? 0 : await ensureComparisonPairs();
  process.stdout.write(
    DRY_RUN ? "  Skipped in dry-run mode\n\n" : `  Done — ${pairsCreated} unique pairs\n\n`
  );

  console.log("Step 2: Finding stale content...");
  const compResult = await findStaleComparisons(writerModel, taskPolicies);
  const pkgResult = await findStalePackages(writerModel, taskPolicies);
  const catResult = await findStaleCategories(writerModel, taskPolicies);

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

  const estimates = [
    estimateTokens(estCompCount, estPkgCount, estCatCount, estCatSourceCount, writerModel),
  ];
  const est = estimates[0]!;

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

  const writerPolicyResolved = resolveRolePolicy("content_writer", "execution");
  const auditorPolicyResolved = resolveRolePolicy("content_auditor", "execution");
  if (!writerPolicyResolved.ok || !auditorPolicyResolved.ok) {
    throw new Error("Content role policies are unconfigured");
  }

  console.log(`Preflighting role models...`);
  const [writerPreflight, auditorPreflight] = await Promise.all([
    preflightRoleModel(writerPolicyResolved.policy),
    preflightRoleModel(auditorPolicyResolved.policy),
  ]);
  const client = createOpenRouterClient(
    process.env.OPENROUTER_API_KEY ?? ""
  ) as unknown as RoleTransportClient;
  const budgetLimit = parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.50");
  let reserved = 0;
  const adapters = createContentAdapters({
    writerPolicy: writerPolicyResolved.policy,
    auditorPolicy: auditorPolicyResolved.policy,
    client,
    writerPreflight,
    auditorPreflight,
    onSpend: (cost) => {
      reserved += cost;
      if (reserved > budgetLimit) {
        throw new RoleCallError("budget_exceeded", reserved, null, null);
      }
    },
  });

  let compStats = { success: 0, errors: 0 };
  let pkgStats = { success: 0, errors: 0 };
  let catStats = { success: 0, errors: 0 };

  if (filteredComps.length > 0 && (runAll || ONLY.has("comparisons"))) {
    console.log(`\nStep 4: Generating comparisons (${filteredComps.length})...`);
    compStats = await generateComparisons(filteredComps, adapters, taskPolicies);
  }

  if (filteredPkgIds.length > 0 && (runAll || ONLY.has("packages"))) {
    console.log(`\nStep 5: Generating package summaries (${filteredPkgIds.length})...`);
    pkgStats = await generatePackageSummaries(filteredPkgIds, adapters, taskPolicies);
  }

  if (filteredCats.length > 0 && (runAll || ONLY.has("categories"))) {
    console.log(`\nStep 6: Generating category overviews (${filteredCats.length})...`);
    catStats = await generateCategoryOverviews(filteredCats, adapters, taskPolicies);
  }

  console.log("\n=== Summary ===");
  console.log(`Comparisons:        ${compStats.success} OK, ${compStats.errors} errors`);
  console.log(`Package summaries:  ${pkgStats.success} OK, ${pkgStats.errors} errors`);
  console.log(`Category overviews: ${catStats.success} OK, ${catStats.errors} errors`);
  console.log(
    `Grounding sources:   ${generationRunStats.npmSources} npm, ${generationRunStats.githubSources} GitHub, ${generationRunStats.missingSources} missing`
  );
  console.log(
    `Facts gates:         ${generationRunStats.missingSkips} skips, ${generationRunStats.writerCorrections} corrections, ${generationRunStats.finalFailures} final failures`
  );
  console.log();
  console.log(`Total time:  ${elapsed(mainStart)}`);
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

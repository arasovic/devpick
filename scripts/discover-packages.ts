import "dotenv/config";
import { db } from "./lib/db";
import {
  packages,
  categories,
  candidates,
  packageCategories,
  dailyDownloads,
} from "../src/lib/schema";
import { sql } from "drizzle-orm";
import { fetchWithRetry, delay, parseGithubUrl } from "./lib/api";
import { buildCategoryClassificationPrompt } from "./lib/prompts";
import { callModel, getUsageStats } from "./lib/openai";
import { resolveModel } from "./lib/ai-overrides";
import { categoryClassificationSchema } from "./lib/ai-response-schemas";
import { buildCandidateExclusionSets } from "./lib/candidate-exclusions";
import {
  parseGitHubRepository,
  parseNpmPointDownload,
  parseNpmRegistryPackage,
  parseNpmSearchResponse,
} from "./lib/external-schemas";
import { filterCandidate } from "./lib/package-filter";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";
import { emitWarningAnnotation, writeStepSummary } from "./lib/step-summary";
import {
  DISCOVERY_DETAILS_BATCH_SIZE,
  DISCOVERY_DETAILS_DELAY_MS,
  DISCOVERY_SEARCH_BATCH_SIZE,
  DISCOVERY_SEARCH_DELAY_MS,
  type DiscoveryRequestOutcome,
  type DiscoverySearchOutcome,
  createDiscoveryRequestStats,
  createDiscoverySearchStats,
  formatDiscoveryRequestSummary,
  formatDiscoverySearchSummary,
  parseDiscoveryPackageResponses,
  parseDiscoverySettledResponse,
  recordDiscoveryRequestOutcome,
  recordDiscoverySearchOutcome,
  shouldWarnAboutDiscoveryGithubStars,
  shouldWarnAboutDiscoveryRequests,
  shouldWarnAboutDiscoverySearch,
} from "./lib/discovery-search";
import {
  MAX_PACKAGES_PER_CATEGORY,
  calculateCategoryGrowthProjection,
  createDiscoveryTargetPlan,
  findCompleteAdoptionWindow,
  parseDiscoveryOptions,
  roundRobinByCategory,
} from "./lib/discovery-targeting";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_PAT_TOKEN;

if (!GITHUB_TOKEN) {
  console.warn("GitHub token not set; discovery will use unauthenticated GitHub API limits.");
}

const CATEGORY_SEARCH_TERMS: Record<string, string[]> = {
  "state-management": ["state management react", "state store javascript"],
  "css-framework": ["css framework", "css-in-js"],
  testing: ["testing framework javascript", "test runner node"],
  "http-client": ["http client javascript", "fetch wrapper node"],
  "orm-database": ["orm typescript", "database client node"],
  validation: ["schema validation typescript", "data validation javascript"],
  "ui-components": ["react component library", "ui kit react"],
  "meta-framework": ["javascript framework ssr", "fullstack framework react"],
  bundler: ["javascript bundler", "module bundler"],
  "date-time": ["date library javascript", "date formatting"],
  animation: ["animation library react", "javascript animation"],
  form: ["form library react", "form validation react"],
  routing: ["router react", "client-side routing"],
  auth: ["authentication library node", "auth session jwt"],
  "package-manager": ["package manager node", "javascript package manager"],
  linting: ["linter javascript", "code formatter"],
  monorepo: ["monorepo tool", "workspace manager javascript"],
  api: ["api framework typescript", "rest api builder node"],
  "file-upload": ["file upload node", "multipart upload"],
  email: ["email sending node", "email template react"],
  pdf: ["pdf generation node", "pdf renderer javascript"],
  icons: ["icon library react", "svg icons react"],
  markdown: ["markdown parser javascript", "mdx react"],
  websocket: ["websocket library node", "realtime communication"],
  image: ["image processing node", "image manipulation"],
  logging: ["logging library node", "logger javascript"],
  cli: ["cli framework node", "command line parser"],
  i18n: ["internationalization react", "i18n library javascript"],
  charts: ["chart library react", "data visualization javascript"],
  table: ["table component react", "data grid react"],
  "rich-text-editor": ["rich text editor react", "wysiwyg editor javascript"],
  "drag-drop": ["drag and drop react", "dnd library"],
  "toast-notification": ["toast notification react", "snackbar react"],
  "modal-dialog": ["modal dialog react", "dialog component accessible"],
  search: ["search library javascript", "full text search client"],
  caching: ["caching library node", "key value store"],
  queue: ["job queue node", "task queue redis"],
  "data-fetching": ["data fetching react", "react query hook"],
  "frontend-framework": ["frontend framework javascript", "javascript ui library"],
  "backend-framework": ["backend framework node", "http framework javascript"],
  runtime: ["javascript runtime", "node alternative runtime"],
  baas: ["backend as a service javascript", "firebase alternative"],
  payment: ["payment sdk javascript", "stripe alternative"],
  "serverless-db": ["serverless database driver", "edge database javascript"],
  "auth-management": ["auth management sdk", "identity management api"],
};

interface NpmSearchResult {
  package: {
    name: string;
    description?: string;
    keywords?: string[];
    links?: { repository?: string };
  };
  score: {
    detail: {
      quality: number;
      popularity: number;
      maintenance: number;
    };
  };
}

interface NpmSearchOutput {
  results: NpmSearchResult[];
  outcome: DiscoverySearchOutcome;
}

interface CategorizedSearchResult extends NpmSearchResult {
  name: string;
  sourceCategory: string;
}

interface CandidateEntry {
  name: string;
  description: string;
  suggestedCategory: string;
  weeklyDownloads: number;
  stars: number | null;
  npmPopularity: number;
  npmQuality: number;
  discoverySource: string;
  repositoryUrl: string | null;
  decision: string;
}

interface FilterStats {
  typesPackage: number;
  vendorScope: number;
  infraSuffix: number;
  infraDescription: number;
  subPackage: number;
  lowPopularity: number;
  lowQuality: number;
  alreadyExists: number;
  alreadyCandidate: number;
  blocked: number;
  registryFailed: number;
  deprecated: number;
  lowDownloads: number;
  lowStarRatio: number;
  passed: number;
}

function getWeekId(): string {
  const now = new Date();
  const target = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  target.setUTCDate(target.getUTCDate() + 4 - (target.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

async function searchNpm(query: string): Promise<NpmSearchOutput> {
  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=20`;
  const [fetchResult] = await Promise.allSettled([fetchWithRetry(url)]);
  const parsed = await parseDiscoverySettledResponse(fetchResult, parseNpmSearchResponse);
  if (!parsed.data) {
    console.warn(`  [WARN] npm search "${query}" → ${parsed.error}`);
    return { results: [], outcome: { ...parsed.outcome, resultCount: 0 } };
  }
  return {
    results: parsed.data,
    outcome: { ...parsed.outcome, resultCount: parsed.data.length },
  };
}

async function fetchPackageDetails(name: string): Promise<{
  details: {
    deprecated?: string;
    weeklyDownloads: number;
    repositoryUrl: string | null;
  } | null;
  registryOutcome: DiscoveryRequestOutcome;
  downloadOutcome: DiscoveryRequestOutcome;
}> {
  const encodedName = name.replaceAll("/", "%2f");

  const [registryFetch, downloadsFetch] = await Promise.allSettled([
    fetchWithRetry(`https://registry.npmjs.org/${encodedName}/latest`),
    fetchWithRetry(`https://api.npmjs.org/downloads/point/last-week/${encodedName}`),
  ]);
  const { registry: registryResult, downloads: downloadsResult } =
    await parseDiscoveryPackageResponses(
      registryFetch,
      downloadsFetch,
      parseNpmRegistryPackage,
      parseNpmPointDownload
    );

  if (!downloadsResult.data) {
    console.warn(`  [WARN] downloads ${name} → ${downloadsResult.error} (using 0)`);
  }
  if (!registryResult.data) {
    console.error(`  [ERROR] registry ${name} → ${registryResult.error}`);
    return {
      details: null,
      registryOutcome: registryResult.outcome,
      downloadOutcome: downloadsResult.outcome,
    };
  }

  const repoUrl = registryResult.data.repositoryUrl;
  const parsedRepoUrl = parseGithubUrl(repoUrl);
  return {
    details: {
      deprecated: registryResult.data.deprecated ?? undefined,
      weeklyDownloads: downloadsResult.data?.downloads ?? 0,
      repositoryUrl: parsedRepoUrl
        ? `https://github.com/${parsedRepoUrl.owner}/${parsedRepoUrl.repo}`
        : null,
    },
    registryOutcome: registryResult.outcome,
    downloadOutcome: downloadsResult.outcome,
  };
}

async function fetchGithubStars(repoUrl: string): Promise<number | null> {
  const parsed = parseGithubUrl(repoUrl);
  if (!parsed) return null;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
  };
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`;

  try {
    const res = await fetchWithRetry(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
      { headers }
    );

    if (!res.ok) {
      const message = `GitHub stars ${parsed.owner}/${parsed.repo} → HTTP ${res.status}`;
      if (shouldWarnAboutDiscoveryGithubStars(res.status)) {
        console.warn(`  [WARN] ${message}`);
      }
      return null;
    }
    return parseGitHubRepository(await res.json()).stars;
  } catch (err) {
    console.warn(
      `  [WARN] GitHub stars ${parsed.owner}/${parsed.repo} → ${(err as Error).message}`
    );
    return null;
  }
}

function loadBlocklist(): Set<string> {
  const blocklistPath = resolve("data/blocklist.json");
  if (!existsSync(blocklistPath)) {
    console.warn("[WARN] data/blocklist.json not found, using empty blocklist");
    return new Set();
  }
  try {
    const data = JSON.parse(readFileSync(blocklistPath, "utf-8"));
    const set = new Set<string>(data.packages ?? []);
    if (set.size > 0) console.info(`Blocklist: ${set.size} packages loaded`);
    return set;
  } catch (err) {
    console.error(`[ERROR] Failed to parse blocklist.json: ${(err as Error).message}`);
    return new Set();
  }
}

function printFilterStats(stats: FilterStats) {
  console.info("\nFilter breakdown:");
  if (stats.typesPackage > 0) console.info(`  @types/* package:        ${stats.typesPackage}`);
  if (stats.vendorScope > 0) console.info(`  Vendor/platform SDK:     ${stats.vendorScope}`);
  if (stats.infraSuffix > 0) console.info(`  Infra suffix:            ${stats.infraSuffix}`);
  if (stats.infraDescription > 0)
    console.info(`  Infra description:       ${stats.infraDescription}`);
  if (stats.subPackage > 0) console.info(`  Sub-package of existing: ${stats.subPackage}`);
  if (stats.lowPopularity > 0) console.info(`  Low popularity (<0.3):   ${stats.lowPopularity}`);
  if (stats.lowQuality > 0) console.info(`  Low quality (<0.3):      ${stats.lowQuality}`);
  if (stats.alreadyExists > 0) console.info(`  Already in packages:     ${stats.alreadyExists}`);
  if (stats.alreadyCandidate > 0)
    console.info(`  Already a candidate:     ${stats.alreadyCandidate}`);
  if (stats.blocked > 0) console.info(`  Blocklisted/rejected:    ${stats.blocked}`);
  if (stats.registryFailed > 0) console.info(`  Registry details failed: ${stats.registryFailed}`);
  if (stats.deprecated > 0) console.info(`  Deprecated:              ${stats.deprecated}`);
  if (stats.lowDownloads > 0) console.info(`  Low downloads (<10K/wk): ${stats.lowDownloads}`);
  if (stats.lowStarRatio > 0) console.info(`  Inflated downloads:      ${stats.lowStarRatio}`);
  console.info(`  Passed all filters:      ${stats.passed}`);
}

async function main() {
  const startTime = Date.now();
  const { dryRun, maxCandidates, categoryBudget, detailBudget, singleCategory } =
    parseDiscoveryOptions(process.argv.slice(2));

  const batchId = getWeekId();

  console.info(`=== Package Discovery (${batchId}) ===`);
  console.info(`Mode: ${dryRun ? "DRY RUN" : "LIVE"}`);
  console.info(`Max candidates: ${maxCandidates}`);
  console.info(`Category budget: ${singleCategory ? 1 : categoryBudget}`);
  console.info(`Detail budget: ${detailBudget}`);
  if (singleCategory) console.info(`Category filter: ${singleCategory}`);
  console.info();

  console.info("Connecting to database...");
  let allPackages, allCategories, existingCandidates, categoryPackageCounts, downloadDayCoverage;
  try {
    [allPackages, allCategories, existingCandidates, categoryPackageCounts, downloadDayCoverage] =
      await Promise.all([
        db.select({ name: packages.name }).from(packages),
        db
          .select({ id: categories.id, slug: categories.slug, name: categories.name })
          .from(categories),
        db.select({ name: candidates.name, status: candidates.status }).from(candidates),
        db
          .select({
            categoryId: packageCategories.categoryId,
            count: sql<number>`count(*)`.as("count"),
          })
          .from(packageCategories)
          .groupBy(packageCategories.categoryId),
        db
          .select({
            day: dailyDownloads.day,
            packageCount: sql<number>`count(distinct ${dailyDownloads.packageId})`.as(
              "package_count"
            ),
          })
          .from(dailyDownloads)
          .groupBy(dailyDownloads.day)
          .orderBy(sql`${dailyDownloads.day} desc`)
          .limit(30),
      ]);
  } catch (err) {
    console.error(`[FATAL] Database connection failed: ${(err as Error).message}`);
    console.error("Check DATABASE_URL environment variable");
    process.exit(1);
  }

  console.info(
    `Database: ${allPackages.length} packages, ${allCategories.length} categories, ${existingCandidates.length} existing candidates`
  );

  const existingNames = new Set(allPackages.map((p) => p.name));
  const fileBlocklist = loadBlocklist();
  const { candidateNames, blockedNames } = buildCandidateExclusionSets(
    existingCandidates,
    fileBlocklist
  );

  console.info(
    `Exclusions: ${existingNames.size} existing + ${candidateNames.size} candidates + ${blockedNames.size} blocked\n`
  );

  const categoryCountMap = new Map<number, number>();
  for (const row of categoryPackageCounts) {
    categoryCountMap.set(row.categoryId, Number(row.count));
  }

  const adoptionDownloadMap = new Map<number, number>();
  const adoptionWindow = findCompleteAdoptionWindow(
    downloadDayCoverage.map((row) => ({
      day: row.day,
      packageCount: Number(row.packageCount),
    })),
    allPackages.length
  );
  const adoptionStartDate = adoptionWindow?.startDate ?? null;
  const adoptionEndDate = adoptionWindow?.endDate ?? null;
  if (adoptionStartDate && adoptionEndDate) {
    const categoryAdoption = await db
      .select({
        categoryId: packageCategories.categoryId,
        downloads: sql<number>`coalesce(sum(${dailyDownloads.downloads}), 0)`.as("downloads"),
      })
      .from(packageCategories)
      .innerJoin(dailyDownloads, sql`${dailyDownloads.packageId} = ${packageCategories.packageId}`)
      .where(
        sql`${dailyDownloads.day} >= ${adoptionStartDate} and ${dailyDownloads.day} <= ${adoptionEndDate}`
      )
      .groupBy(packageCategories.categoryId);
    for (const row of categoryAdoption) {
      adoptionDownloadMap.set(row.categoryId, Number(row.downloads));
    }
  }

  const targetPlan = createDiscoveryTargetPlan(
    allCategories.map((category) => ({
      ...category,
      packageCount: categoryCountMap.get(category.id) ?? 0,
      adoptionDownloads: adoptionDownloadMap.get(category.id) ?? 0,
      searchTerms: CATEGORY_SEARCH_TERMS[category.slug] ?? [],
    })),
    categoryBudget,
    singleCategory,
    batchId
  );
  const targetCategories = targetPlan.targets;

  console.info(
    `Targeting mode: ${adoptionEndDate ? `coverage + npm adoption proxy (${adoptionStartDate}..${adoptionEndDate})` : "coverage-only"}`
  );
  console.info(`Selected categories: ${targetCategories.length}/${allCategories.length}`);
  for (const target of targetCategories) {
    console.info(
      `  ${target.slug}: ${target.packageCount}/${MAX_PACKAGES_PER_CATEGORY}, ${target.adoptionDownloads.toLocaleString()} downloads`
    );
  }
  if (targetPlan.skippedFull.length > 0) {
    console.info(`Full categories skipped: ${targetPlan.skippedFull.join(", ")}`);
  }
  for (const slug of targetPlan.skippedMissingTerms) {
    console.warn(`  [WARN] No search terms defined for category "${slug}"`);
  }
  const targetingRows = targetCategories
    .map(
      (target) =>
        `| ${target.slug} | ${target.selection} | ${target.packageCount}/${MAX_PACKAGES_PER_CATEGORY} | ${target.availableSlots} | ${target.adoptionDownloads.toLocaleString("en-US")} |`
    )
    .join("\n");
  const targetingSummary = `**Targeting mode:** ${
    adoptionEndDate
      ? `coverage + npm adoption proxy (${adoptionStartDate}..${adoptionEndDate})`
      : "coverage-only (download data unavailable)"
  }

| Category | Selection | Coverage | Open slots | 7-day npm downloads |
|----------|-----------|----------|------------|---------------------|
${targetingRows || "| — | — | — | — | — |"}

**Budgets:** ${targetCategories.length} categories · ${targetPlan.searchTasks.length} npm queries · ${detailBudget} candidate enrichments`;

  const filterStats: FilterStats = {
    typesPackage: 0,
    vendorScope: 0,
    infraSuffix: 0,
    infraDescription: 0,
    subPackage: 0,
    lowPopularity: 0,
    lowQuality: 0,
    alreadyExists: 0,
    alreadyCandidate: 0,
    blocked: 0,
    registryFailed: 0,
    deprecated: 0,
    lowDownloads: 0,
    lowStarRatio: 0,
    passed: 0,
  };

  let rawCount = 0;
  let dedupCount = 0;
  const filteredCandidates: {
    name: string;
    description: string;
    keywords: string[];
    npmPopularity: number;
    npmQuality: number;
    repositoryUrl: string | null;
    sourceCategories: string[];
  }[] = [];

  const searchTasks = targetPlan.searchTasks;
  console.info(
    `Searching npm: ${targetCategories.length} categories, ${searchTasks.length} queries\n`
  );

  const searchStats = createDiscoverySearchStats(searchTasks.length);
  const categorizedResults = new Map<string, CategorizedSearchResult[]>(
    targetCategories.map((category) => [category.slug, []])
  );
  for (let i = 0; i < searchTasks.length; i += DISCOVERY_SEARCH_BATCH_SIZE) {
    const batch = searchTasks.slice(i, i + DISCOVERY_SEARCH_BATCH_SIZE);
    const batchResults = await Promise.all(batch.map(({ term }) => searchNpm(term)));
    for (let index = 0; index < batchResults.length; index++) {
      const output = batchResults[index];
      const task = batch[index];
      recordDiscoverySearchOutcome(searchStats, output.outcome);
      rawCount += output.results.length;
      const queue = categorizedResults.get(task.categorySlug) ?? [];
      queue.push(
        ...output.results.map((result) => ({
          ...result,
          name: result.package.name,
          sourceCategory: task.categorySlug,
        }))
      );
      categorizedResults.set(task.categorySlug, queue);
    }
    if (i + DISCOVERY_SEARCH_BATCH_SIZE < searchTasks.length)
      await delay(DISCOVERY_SEARCH_DELAY_MS);
  }

  const orderedSearchResults = roundRobinByCategory(
    targetCategories.map((category) => category.slug),
    categorizedResults
  );
  dedupCount = orderedSearchResults.length;

  for (const result of orderedSearchResults) {
    const name = result.package.name;

    if (name.startsWith("@types/")) {
      filterStats.typesPackage++;
      continue;
    }
    if (existingNames.has(name)) {
      filterStats.alreadyExists++;
      continue;
    }
    if (candidateNames.has(name)) {
      filterStats.alreadyCandidate++;
      continue;
    }
    if (blockedNames.has(name)) {
      filterStats.blocked++;
      continue;
    }
    if (result.score.detail.popularity < 0.3) {
      filterStats.lowPopularity++;
      continue;
    }
    if (result.score.detail.quality < 0.3) {
      filterStats.lowQuality++;
      continue;
    }

    const description = result.package.description ?? "";
    const smartFilter = filterCandidate(name, description, existingNames);
    if (smartFilter) {
      const key = (
        {
          vendor_scope: "vendorScope",
          infra_suffix: "infraSuffix",
          infra_description: "infraDescription",
          sub_package: "subPackage",
          low_star_ratio: "lowStarRatio",
        } as const
      )[smartFilter];
      filterStats[key]++;
      continue;
    }

    filteredCandidates.push({
      name,
      description,
      keywords: result.package.keywords ?? [],
      npmPopularity: Math.round(result.score.detail.popularity * 100),
      npmQuality: Math.round(result.score.detail.quality * 100),
      repositoryUrl: result.package.links?.repository ?? null,
      sourceCategories: result.sourceCategories,
    });
  }

  console.info(
    `Raw: ${rawCount} → Dedup: ${dedupCount} → Pre-filter: ${filteredCandidates.length}`
  );
  if (shouldWarnAboutDiscoverySearch(searchStats)) {
    const warning = `Discovery npm search degraded: ${searchStats.http429} HTTP 429, ${searchStats.httpErrors} HTTP errors, ${searchStats.networkErrors} network errors, ${searchStats.schemaErrors} schema errors`;
    console.warn(`[WARN] ${warning}`);
    emitWarningAnnotation(warning);
  }
  if (searchStats.empty > 0)
    console.warn(`[WARN] ${searchStats.empty} search queries returned 0 results`);

  const detailedCandidates: {
    name: string;
    description: string;
    keywords: string[];
    npmPopularity: number;
    npmQuality: number;
    weeklyDownloads: number;
    stars: number | null;
    repositoryUrl: string | null;
    sourceCategories: string[];
  }[] = [];
  const registryStats = createDiscoveryRequestStats();
  const downloadStats = createDiscoveryRequestStats();

  console.info("\nFetching package details...");
  const detailsBudget = filteredCandidates.slice(0, detailBudget);

  for (let i = 0; i < detailsBudget.length; i += DISCOVERY_DETAILS_BATCH_SIZE) {
    if (detailedCandidates.length >= maxCandidates * 2) break;
    const batch = detailsBudget.slice(i, i + DISCOVERY_DETAILS_BATCH_SIZE);

    const enriched = await Promise.all(
      batch.map(async (candidate) => {
        const { details, registryOutcome, downloadOutcome } = await fetchPackageDetails(
          candidate.name
        );
        if (!details)
          return {
            candidate,
            details: null,
            repoUrl: null,
            stars: null,
            registryOutcome,
            downloadOutcome,
          };
        const repoUrl = details.repositoryUrl || candidate.repositoryUrl;
        const stars = repoUrl ? await fetchGithubStars(repoUrl) : null;
        return { candidate, details, repoUrl, stars, registryOutcome, downloadOutcome };
      })
    );

    for (const {
      candidate,
      details,
      repoUrl,
      stars,
      registryOutcome,
      downloadOutcome,
    } of enriched) {
      recordDiscoveryRequestOutcome(registryStats, registryOutcome);
      recordDiscoveryRequestOutcome(downloadStats, downloadOutcome);
      if (detailedCandidates.length >= maxCandidates * 2) break;

      if (!details) {
        filterStats.registryFailed++;
        continue;
      }
      if (details.deprecated) {
        filterStats.deprecated++;
        console.info(`  ✗ ${candidate.name} → deprecated`);
        continue;
      }
      if (details.weeklyDownloads < 10_000) {
        filterStats.lowDownloads++;
        console.info(
          `  ✗ ${candidate.name} → ${details.weeklyDownloads.toLocaleString()}/wk (below 10K threshold)`
        );
        continue;
      }

      const starCheck = filterCandidate(
        candidate.name,
        candidate.description,
        existingNames,
        details.weeklyDownloads,
        stars
      );
      if (starCheck === "low_star_ratio") {
        filterStats.lowStarRatio++;
        console.info(
          `  ✗ ${candidate.name} → ${details.weeklyDownloads.toLocaleString()}/wk but only ${stars?.toLocaleString() ?? 0} stars (inflated downloads)`
        );
        continue;
      }

      filterStats.passed++;

      detailedCandidates.push({
        ...candidate,
        weeklyDownloads: details.weeklyDownloads,
        stars,
        repositoryUrl: repoUrl,
      });

      console.info(
        `  ✓ ${candidate.name} (${details.weeklyDownloads.toLocaleString()}/wk${stars != null ? `, ${stars.toLocaleString()} stars` : ""})`
      );
    }

    if (i + DISCOVERY_DETAILS_BATCH_SIZE < detailsBudget.length)
      await delay(DISCOVERY_DETAILS_DELAY_MS);
  }

  if (shouldWarnAboutDiscoveryRequests(registryStats)) {
    const warning = `Discovery npm registry degraded: ${registryStats.http429} HTTP 429, ${registryStats.httpErrors} HTTP errors, ${registryStats.networkErrors} network errors, ${registryStats.schemaErrors} schema errors`;
    console.warn(`[WARN] ${warning}`);
    emitWarningAnnotation(warning);
  }
  if (shouldWarnAboutDiscoveryRequests(downloadStats)) {
    const warning = `Discovery npm downloads degraded: ${downloadStats.http429} HTTP 429, ${downloadStats.httpErrors} HTTP errors, ${downloadStats.networkErrors} network errors, ${downloadStats.schemaErrors} schema errors`;
    console.warn(`[WARN] ${warning}`);
    emitWarningAnnotation(warning);
  }

  printFilterStats(filterStats);
  console.info(`\nDetailed candidates: ${detailedCandidates.length}`);

  if (detailedCandidates.length === 0) {
    console.info("\nNo candidates passed all filters. Nothing to classify.");
    const report = {
      generatedAt: new Date().toISOString(),
      batch: batchId,
      stats: {
        totalCandidates: 0,
        existingPackages: existingNames.size,
        candidatePoolComparisonPotential: 0,
        candidatePoolCoveragePotential: 0,
        rawResults: rawCount,
        deduplicatedResults: dedupCount,
        preFilteredCandidates: filteredCandidates.length,
        detailCandidatesAttempted: registryStats.total,
      },
      targeting: {
        mode: adoptionEndDate ? "coverage_adoption_proxy" : "coverage_only",
        adoptionStartDate,
        adoptionEndDate,
        categoryBudget: targetCategories.length,
        searchBudget: targetPlan.searchTasks.length,
        detailCandidateBudget: detailBudget,
        categories: targetCategories.map((target) => target.slug),
      },
      candidates: [],
    };
    writeFileSync(resolve("data/candidates.json"), JSON.stringify(report, null, 2) + "\n");
    const earlyDuration = ((Date.now() - startTime) / 1000).toFixed(1);
    console.info(`\nDuration: ${earlyDuration}s`);
    writeStepSummary(`## Discovery — ${batchId}

⚠ No candidates passed smart filter. Nothing to classify.

${targetingSummary}

| Stage | Count |
|-------|-------|
| Raw results | ${rawCount} |
| Deduplicated results | ${dedupCount} |
| Pre-filter candidates | ${filteredCandidates.length} |
| Candidate enrichments attempted | ${registryStats.total} |
| Smart-filter passed | 0 |
| AI classified | 0 |

**npm search:**

${formatDiscoverySearchSummary(searchStats)}

**npm registry and downloads:**

${formatDiscoveryRequestSummary("npm registry", registryStats)}

${formatDiscoveryRequestSummary("npm downloads", downloadStats)}

⏱ ${earlyDuration}s
`);
    return;
  }

  const classificationModel = resolveModel();
  console.info(`\nClassifying with AI (${classificationModel.model})...`);
  const classifiedCandidates: CandidateEntry[] = [];
  const categoryDistribution = new Map<string, number>();
  let aiErrors = 0;
  let aiSkippedNoCategory = 0;
  let aiSkippedFull = 0;

  const AI_BATCH = 5;
  for (let i = 0; i < detailedCandidates.length; i += AI_BATCH) {
    if (classifiedCandidates.length >= maxCandidates) break;
    const batch = detailedCandidates.slice(i, i + AI_BATCH);

    const aiResults = await Promise.all(
      batch.map(async (candidate) => {
        const sourceCategories = targetCategories.filter((category) =>
          candidate.sourceCategories.includes(category.slug)
        );
        if (sourceCategories.length === 0) {
          return {
            candidate,
            data: null,
            error: new Error("Candidate target categories are unavailable"),
          };
        }
        const prompt = buildCategoryClassificationPrompt(
          candidate.name,
          candidate.description,
          candidate.keywords,
          sourceCategories.map((category) => ({ slug: category.slug, name: category.name }))
        );
        try {
          const { data } = await callModel(
            prompt.system,
            prompt.user,
            prompt.maxTokens,
            categoryClassificationSchema,
            classificationModel
          );
          return { candidate, data, error: null as Error | null };
        } catch (err) {
          return { candidate, data: null, error: err as Error };
        }
      })
    );

    for (const { candidate, data, error } of aiResults) {
      if (classifiedCandidates.length >= maxCandidates) break;

      if (error || !data) {
        aiErrors++;
        console.error(
          `  [ERROR] AI classification ${candidate.name} → ${error?.message ?? "no data"}`
        );
        continue;
      }

      if (data.category === "none" || data.confidence === "low") {
        aiSkippedNoCategory++;
        console.info(
          `  ✗ ${candidate.name} → no matching category (confidence: ${data.confidence})`
        );
        continue;
      }

      const matchedCat = targetCategories.find((c) => c.slug === data.category);
      if (!matchedCat || !candidate.sourceCategories.includes(data.category)) {
        aiErrors++;
        console.info(
          `  ✗ ${candidate.name} → AI returned out-of-target category "${data.category}"`
        );
        continue;
      }

      const currentCount = categoryCountMap.get(matchedCat.id) ?? 0;
      if (currentCount >= MAX_PACKAGES_PER_CATEGORY) {
        aiSkippedFull++;
        console.info(
          `  ✗ ${candidate.name} → ${data.category} FULL (${currentCount}/${MAX_PACKAGES_PER_CATEGORY})`
        );
        continue;
      }

      const pendingCount = categoryDistribution.get(data.category) ?? 0;
      categoryDistribution.set(data.category, pendingCount + 1);

      classifiedCandidates.push({
        name: candidate.name,
        description: candidate.description,
        suggestedCategory: data.category,
        weeklyDownloads: candidate.weeklyDownloads,
        stars: candidate.stars,
        npmPopularity: candidate.npmPopularity,
        npmQuality: candidate.npmQuality,
        discoverySource: "npm_search",
        repositoryUrl: candidate.repositoryUrl,
        decision: "pending",
      });

      console.info(`  ✓ ${candidate.name} → ${data.category} (${data.confidence})`);
    }
  }

  const growthProjection = [...categoryDistribution.entries()].reduce(
    (projection, [slug, count]) => {
      const category = allCategories.find((candidate) => candidate.slug === slug);
      const existing = category ? (categoryCountMap.get(category.id) ?? 0) : 0;
      const categoryProjection = calculateCategoryGrowthProjection(existing, count);
      return {
        additions: projection.additions + categoryProjection.additions,
        comparisons: projection.comparisons + categoryProjection.comparisons,
      };
    },
    { additions: 0, comparisons: 0 }
  );
  const projectedComparisons = growthProjection.comparisons;

  const usage = getUsageStats();

  console.info(`\n=== Results ===`);
  console.info(`Classified: ${classifiedCandidates.length}`);
  const aiProcessed = classifiedCandidates.length + aiErrors + aiSkippedNoCategory + aiSkippedFull;
  if (aiErrors > 0) {
    const warning = `Discovery AI classification failed for ${aiErrors} of ${aiProcessed} candidates`;
    console.warn(`[WARN] ${warning}`);
    emitWarningAnnotation(warning);
  }
  if (aiSkippedNoCategory > 0) console.info(`AI no-category: ${aiSkippedNoCategory}`);
  if (aiSkippedFull > 0) console.info(`AI category-full: ${aiSkippedFull}`);
  console.info(
    `AI cost: $${usage.totalCost.toFixed(4)} (${usage.promptTokens + usage.completionTokens} tokens)`
  );
  console.info(`\nCategory distribution:`);
  for (const [slug, count] of categoryDistribution.entries()) {
    const cat = allCategories.find((c) => c.slug === slug);
    const existing = cat ? (categoryCountMap.get(cat.id) ?? 0) : 0;
    console.info(
      `  ${slug}: ${count} candidates for ${MAX_PACKAGES_PER_CATEGORY - existing} open slots (current ${existing}/${MAX_PACKAGES_PER_CATEGORY})`
    );
  }
  console.info(`Candidate-pool comparison potential: ${projectedComparisons}`);

  if (!dryRun && classifiedCandidates.length > 0) {
    console.info("\nWriting to DB...");
    const dbRows = classifiedCandidates.map((c) => ({
      name: c.name,
      description: c.description,
      discoverySource: c.discoverySource,
      suggestedCategory: c.suggestedCategory,
      npmPopularity: c.npmPopularity,
      npmQuality: c.npmQuality,
      weeklyDownloads: c.weeklyDownloads,
      stars: c.stars,
      repositoryUrl: c.repositoryUrl,
      status: "pending" as const,
      batchId,
    }));

    const insertedRows = await db
      .insert(candidates)
      .values(dbRows)
      .onConflictDoUpdate({
        target: candidates.name,
        set: {
          description: sql`excluded.description`,
          discoverySource: sql`excluded.discovery_source`,
          suggestedCategory: sql`excluded.suggested_category`,
          npmPopularity: sql`excluded.npm_popularity`,
          npmQuality: sql`excluded.npm_quality`,
          weeklyDownloads: sql`excluded.weekly_downloads`,
          stars: sql`excluded.stars`,
          repositoryUrl: sql`excluded.repository_url`,
          batchId: sql`excluded.batch_id`,
        },
      })
      .returning({ name: candidates.name });
    if (insertedRows.length !== dbRows.length) {
      throw new Error("candidate discovery write did not persist every classified candidate");
    }
    console.info(`Written: ${insertedRows.length} candidates to DB`);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    batch: batchId,
    stats: {
      totalCandidates: classifiedCandidates.length,
      existingPackages: existingNames.size,
      candidatePoolComparisonPotential: projectedComparisons,
      candidatePoolCoveragePotential: growthProjection.additions,
      rawResults: rawCount,
      deduplicatedResults: dedupCount,
      preFilteredCandidates: filteredCandidates.length,
      detailCandidatesAttempted: registryStats.total,
    },
    targeting: {
      mode: adoptionEndDate ? "coverage_adoption_proxy" : "coverage_only",
      adoptionStartDate,
      adoptionEndDate,
      categoryBudget: targetCategories.length,
      searchBudget: targetPlan.searchTasks.length,
      detailCandidateBudget: detailBudget,
      categories: targetCategories.map((target) => target.slug),
    },
    candidates: classifiedCandidates,
  };

  const reportPath = resolve("data/candidates.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.info(`\nReport: data/candidates.json (${classifiedCandidates.length} candidates)`);

  const duration = ((Date.now() - startTime) / 1000).toFixed(1);
  console.info(`Duration: ${duration}s`);

  const distRows = [...categoryDistribution.entries()]
    .map(([slug, count]) => {
      const cat = allCategories.find((c) => c.slug === slug);
      const existing = cat ? (categoryCountMap.get(cat.id) ?? 0) : 0;
      return `| ${slug} | ${count} | ${existing}/${MAX_PACKAGES_PER_CATEGORY} | ${MAX_PACKAGES_PER_CATEGORY - existing} |`;
    })
    .join("\n");

  writeStepSummary(`## Discovery — ${batchId}

${targetingSummary}

**npm search:**

${formatDiscoverySearchSummary(searchStats)}

**npm registry and downloads:**

${formatDiscoveryRequestSummary("npm registry", registryStats)}

${formatDiscoveryRequestSummary("npm downloads", downloadStats)}

| Stage | Count |
|-------|-------|
| Raw results | ${rawCount} |
| Deduplicated results | ${dedupCount} |
| Pre-filter candidates | ${filteredCandidates.length} |
| Candidate enrichments attempted | ${registryStats.total} |
| Smart-filter passed | ${filterStats.passed} |
| AI classified | ${classifiedCandidates.length} |
| AI errors | ${aiErrors} |
| AI no-category | ${aiSkippedNoCategory} |
| AI category-full | ${aiSkippedFull} |
| Candidate-pool coverage potential | ${growthProjection.additions} |
| Candidate-pool comparison potential | ${projectedComparisons} |

⏱ ${duration}s · 💰 $${usage.totalCost.toFixed(4)}

**Pending evaluation by category:**

| Category | Candidates | Current | Open slots |
|----------|------------|---------|------------|
${distRows}
`);

  if (aiErrors > 0 && aiErrors === aiProcessed) {
    throw new Error(`AI classification failed for all ${aiErrors} candidates`);
  }

  if (dryRun) {
    console.info("\nDRY RUN complete — no DB changes made");
  }
}

main().catch((err) => {
  console.error(`\n[FATAL] Discovery failed: ${err.message}`);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});

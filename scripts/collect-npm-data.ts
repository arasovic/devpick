import { db, warmupDb } from "./lib/db";
import { packages, dailyDownloads, monthlyDownloads, packageGrounding } from "../src/lib/schema";
import { eq, sql } from "drizzle-orm";
import {
  createRequestThrottle,
  delay,
  encodePackageName,
  parseGithubUrl,
  fetchWithRetry,
} from "./lib/api";
import {
  aggregateCompleteMonthlyDownloads,
  assessDownloadCoverage,
  getCombinedDownloadRange,
  getDownloadCollectionFailure,
  getLastCompletedMonthlyDownloadRange,
  getLastYearDownloadRange,
  mergeBulkDownloads,
  planDownloadRequests,
  sliceDownloadRange,
  splitDownloadRange,
  type BulkDownloadResponse,
  type DownloadDay,
  type DownloadRange,
} from "./lib/npm-downloads";
import {
  parseNpmBulkDownloadRange,
  parseNpmDownloadRange,
  parseNpmPackageDates,
  parseNpmRegistryDocument,
  parseNpmRegistryPackage,
} from "./lib/external-schemas";
import {
  type ExistingGroundingSnapshot,
  isKnownGroundingGap,
  prepareGroundingSnapshot,
  readBoundedResponse,
} from "./lib/grounding-collection";

const NPM_DOWNLOAD_REQUEST_INTERVAL_MS = 3000;
const NPM_DOWNLOAD_ATTEMPTS = 5;
const beforeDownloadRequest = createRequestThrottle(NPM_DOWNLOAD_REQUEST_INTERVAL_MS);

async function fetchRegistryData(name: string) {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}/latest`;
  const res = await fetchWithRetry(url);
  if (!res.ok) return null;
  return parseNpmRegistryPackage(await res.json());
}

async function fetchPackageDates(name: string): Promise<{ created: Date; modified: Date } | null> {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 3, 30_000);
  if (!res.ok) return null;
  return parseNpmPackageDates(await res.json());
}

async function fetchRegistryDocument(name: string) {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 3, 30_000);
  if (!res.ok) throw new Error(`http_${res.status}`);
  return parseNpmRegistryDocument(JSON.parse(await readBoundedResponse(res)));
}

function toExistingGrounding(
  row: typeof packageGrounding.$inferSelect | undefined
): ExistingGroundingSnapshot | null {
  if (!row || (row.sourceKind !== "npm_readme" && row.sourceKind !== "github_readme")) return null;
  return {
    packageVersion: row.packageVersion,
    sourceKind: row.sourceKind,
    sourceUrl: row.sourceUrl,
    sourceText: row.sourceText,
    sourceHash: row.sourceHash,
  };
}

function groundingFailureClass(error: unknown): string {
  if (error instanceof Error) {
    if (/^http_\d+$/u.test(error.message)) return error.message;
    if (error.message === "response_too_large") return "response_too_large";
    if (error instanceof SyntaxError) return "invalid_json";
    if (error.message.includes("schema invalid")) return "invalid_schema";
  }
  return "collection_failed";
}

function requireCompleteDownloads(
  name: string,
  downloads: DownloadDay[],
  range: DownloadRange
): DownloadDay[] {
  const coverage = assessDownloadCoverage(downloads, range);
  if (!coverage.complete) {
    throw new Error(
      `npm downloads incomplete for ${name}: ${coverage.receivedDays}/${coverage.expectedDays} days, ${coverage.firstDay ?? "none"}..${coverage.lastDay ?? "none"}`
    );
  }
  return downloads;
}

async function fetchDownloads(name: string, range: DownloadRange): Promise<DownloadDay[]> {
  const url = `https://api.npmjs.org/downloads/range/${range.start}:${range.end}/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, NPM_DOWNLOAD_ATTEMPTS, 15_000, beforeDownloadRequest);
  if (!res.ok) throw new Error(`npm downloads HTTP ${res.status} for ${name}`);
  return requireCompleteDownloads(name, parseNpmDownloadRange(await res.json()), range);
}

async function fetchBulkDownloadRange(
  names: string[],
  range: DownloadRange
): Promise<BulkDownloadResponse> {
  const url = `https://api.npmjs.org/downloads/range/${range.start}:${range.end}/${names.join(",")}`;
  const res = await fetchWithRetry(url, {}, NPM_DOWNLOAD_ATTEMPTS, 30_000, beforeDownloadRequest);
  if (!res.ok)
    throw new Error(`npm bulk downloads HTTP ${res.status} for ${names.length} packages`);
  return parseNpmBulkDownloadRange(await res.json());
}

async function fetchBulkDownloads(
  batches: string[][],
  range: DownloadRange
): Promise<Map<string, DownloadDay[] | Error>> {
  const results = new Map<string, DownloadDay[] | Error>();
  for (const names of batches) {
    try {
      const responses: BulkDownloadResponse[] = [];
      for (const chunk of splitDownloadRange(range)) {
        responses.push(await fetchBulkDownloadRange(names, chunk));
      }
      for (const [name, result] of mergeBulkDownloads(names, responses)) results.set(name, result);
    } catch (error) {
      console.error(`npm bulk downloads failed for ${names.length} packages`, error);
      const failure = error instanceof Error ? error : new Error(String(error));
      for (const name of names) results.set(name, failure);
    }
  }
  return results;
}

function takeBulkDownloads(
  name: string,
  result: DownloadDay[] | Error,
  range: DownloadRange
): DownloadDay[] {
  if (result instanceof Error) throw result;
  return requireCompleteDownloads(name, result, range);
}

function parseNamesFilter(): Set<string> | null {
  const arg = process.argv.find((a) => a.startsWith("--names="));
  if (!arg) return null;
  const names = arg
    .slice("--names=".length)
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  return names.length > 0 ? new Set(names) : null;
}

async function main() {
  const namesFilter = parseNamesFilter();
  const dailyRange = getLastYearDownloadRange();
  const monthlyRange = getLastCompletedMonthlyDownloadRange();
  const downloadRange = getCombinedDownloadRange(dailyRange, monthlyRange);
  await warmupDb();
  const allRows = await db.select().from(packages);
  const groundingRows = await db.select().from(packageGrounding);
  const groundingByPackageId = new Map(groundingRows.map((row) => [row.packageId, row]));
  const allPackages = namesFilter ? allRows.filter((p) => namesFilter.has(p.name)) : allRows;
  if (namesFilter) {
    console.info(`Filtered to ${allPackages.length}/${allRows.length} packages via --names`);
  }
  console.info(`Collecting npm data for ${allPackages.length} packages...`);

  const downloadPlan = planDownloadRequests(allPackages.map((pkg) => pkg.name));
  const bulkDownloads = await fetchBulkDownloads(downloadPlan.bulkBatches, downloadRange);
  console.info(
    `npm downloads: ${bulkDownloads.size} packages in ${downloadPlan.bulkBatches.length} bulk batches, ${downloadPlan.singleNames.length} single requests`
  );

  let success = 0;
  let errors = 0;
  let versionChanges = 0;
  let dailyComplete = 0;
  let monthlyComplete = 0;
  let groundingWrites = 0;
  let groundingFailures = 0;
  let knownGroundingFailures = 0;

  for (const pkg of allPackages) {
    try {
      const registry = await fetchRegistryData(pkg.name);

      let fetchedDates = false;

      if (registry) {
        const repoUrl = registry.repositoryUrl;

        const github = parseGithubUrl(repoUrl);

        if (pkg.latestVersion && pkg.latestVersion !== registry.version) {
          console.log(`  Version change: ${pkg.name} ${pkg.latestVersion} → ${registry.version}`);
          versionChanges++;
        }

        await db
          .update(packages)
          .set({
            description: registry.description ?? null,
            latestVersion: registry.version ?? null,
            license: registry.license,
            homepage: registry.homepage ?? null,
            repositoryUrl:
              repoUrl
                ?.replace(/^git\+/, "")
                .replace(/\.git(#.*)?$/, "")
                .replace(/^git:\/\//, "https://")
                .replace(/^ssh:\/\/git@github\.com\//, "https://github.com/") ?? null,
            repositoryDirectory: registry.repositoryDirectory,
            githubOwner: github?.owner ?? null,
            githubRepo: github?.repo ?? null,
            unpackedSize: registry.unpackedSize,
            registryKeywords: registry.keywords ?? null,
            deprecated: registry.deprecated ?? null,
            updatedAt: new Date(),
          })
          .where(eq(packages.id, pkg.id));

        const existingGrounding = toExistingGrounding(groundingByPackageId.get(pkg.id));
        if (!existingGrounding || existingGrounding.packageVersion !== registry.version) {
          try {
            const document = await fetchRegistryDocument(pkg.name);
            if (document.readme) {
              const snapshot = prepareGroundingSnapshot({
                packageId: pkg.id,
                packageName: pkg.name,
                version: registry.version,
                npmReadme: {
                  text: document.readme,
                  url: `https://registry.npmjs.org/${encodePackageName(pkg.name)}`,
                },
                githubReadme: null,
                existing: existingGrounding,
              });
              if (snapshot) {
                await db
                  .insert(packageGrounding)
                  .values(snapshot)
                  .onConflictDoUpdate({
                    target: packageGrounding.packageId,
                    set: {
                      packageVersion: sql`excluded.package_version`,
                      sourceKind: sql`excluded.source_kind`,
                      sourceUrl: sql`excluded.source_url`,
                      sourceText: sql`excluded.source_text`,
                      sourceHash: sql`excluded.source_hash`,
                      fetchedAt: sql`now()`,
                    },
                  });
                groundingByPackageId.set(pkg.id, {
                  id: groundingByPackageId.get(pkg.id)?.id ?? 0,
                  ...snapshot,
                  fetchedAt: new Date(),
                });
                groundingWrites++;
              }
            }
          } catch (error) {
            groundingFailures++;
            const failureClass = groundingFailureClass(error);
            if (isKnownGroundingGap(pkg.name, failureClass)) {
              knownGroundingFailures++;
              console.log(`  Known grounding gap: ${pkg.name} ${failureClass}`);
            } else {
              console.warn(
                `::warning title=npm grounding collection failed::${pkg.name} ${failureClass}`
              );
            }
          }
        }
      }

      if (!pkg.firstPublished || !pkg.lastPublished) {
        const dates = await fetchPackageDates(pkg.name);
        if (dates) {
          fetchedDates = true;
          await db
            .update(packages)
            .set({ firstPublished: dates.created, lastPublished: dates.modified })
            .where(eq(packages.id, pkg.id));
        }
        await delay(500);
      }

      const bulkResult = bulkDownloads.get(pkg.name);
      const downloads = bulkResult
        ? takeBulkDownloads(pkg.name, bulkResult, downloadRange)
        : await fetchDownloads(pkg.name, downloadRange);
      const daily = sliceDownloadRange(downloads, dailyRange);

      const batchSize = 100;
      for (let i = 0; i < daily.length; i += batchSize) {
        const batch = daily.slice(i, i + batchSize);
        await db
          .insert(dailyDownloads)
          .values(
            batch.map((d) => ({
              packageId: pkg.id,
              day: d.day,
              downloads: d.downloads,
            }))
          )
          .onConflictDoUpdate({
            target: [dailyDownloads.packageId, dailyDownloads.day],
            set: { downloads: sql`excluded.downloads` },
          });
      }
      dailyComplete++;

      const monthlyDaily = sliceDownloadRange(downloads, monthlyRange);
      const monthly = aggregateCompleteMonthlyDownloads(monthlyDaily);
      if (monthly.length > 0) {
        await db
          .insert(monthlyDownloads)
          .values(
            monthly.map((m) => ({
              packageId: pkg.id,
              month: m.month,
              downloads: m.downloads,
            }))
          )
          .onConflictDoUpdate({
            target: [monthlyDownloads.packageId, monthlyDownloads.month],
            set: { downloads: sql`excluded.downloads` },
          });
      }
      monthlyComplete++;

      success++;
      const dateTag = fetchedDates ? " +dates" : "";
      console.log(
        `  [${success + errors}/${allPackages.length}] ${pkg.name} ✓ (${daily.length} days${dateTag})`
      );
    } catch (err) {
      errors++;
      console.error(`  [${success + errors}/${allPackages.length}] ${pkg.name} ✗`, err);
    }

    await delay(500);
  }

  const total = success + errors;
  const errorRate = total > 0 ? errors / total : 0;
  console.log(
    `\nDone: ${success} success, ${errors} errors, ${versionChanges} version changes, ${groundingWrites} grounding writes, ${groundingFailures} grounding failures (${knownGroundingFailures} known; error rate: ${(errorRate * 100).toFixed(1)}%)`
  );

  const coverageFailure = getDownloadCollectionFailure({
    packageCount: allPackages.length,
    dailyComplete,
    monthlyComplete,
  });
  if (coverageFailure) {
    console.error(coverageFailure);
    process.exit(1);
  }

  if (errorRate > 0.2) {
    console.error("Error rate exceeded 20%, exiting with failure");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("collect-npm-data failed:", err);
  process.exit(1);
});

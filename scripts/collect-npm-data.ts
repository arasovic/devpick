import { db, warmupDb } from "./lib/db";
import { packages, dailyDownloads, monthlyDownloads } from "../src/lib/schema";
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
  getDownloadCollectionFailure,
  getLastCompletedMonthlyDownloadRange,
  getLastYearDownloadRange,
  type DownloadRange,
} from "./lib/npm-downloads";

const NPM_DOWNLOAD_REQUEST_INTERVAL_MS = 1100;
const beforeDownloadRequest = createRequestThrottle(NPM_DOWNLOAD_REQUEST_INTERVAL_MS);

async function fetchRegistryData(name: string) {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}/latest`;
  const res = await fetchWithRetry(url);
  if (!res.ok) return null;
  return res.json();
}

async function fetchPackageDates(name: string): Promise<{ created: Date; modified: Date } | null> {
  const url = `https://registry.npmjs.org/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 3, 30_000);
  if (!res.ok) return null;
  const data = await res.json();
  const time = data?.time;
  if (!time?.created || !time?.modified) return null;
  return { created: new Date(time.created), modified: new Date(time.modified) };
}

async function fetchDownloads(
  name: string,
  range: DownloadRange
): Promise<{ day: string; downloads: number }[]> {
  const url = `https://api.npmjs.org/downloads/range/${range.start}:${range.end}/${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 3, 15_000, beforeDownloadRequest);
  if (!res.ok) throw new Error(`npm downloads HTTP ${res.status} for ${name}`);
  const data = await res.json();
  const downloads = Array.isArray(data.downloads) ? data.downloads : [];
  const coverage = assessDownloadCoverage(downloads, range);
  if (!coverage.complete) {
    throw new Error(
      `npm downloads incomplete for ${name}: ${coverage.receivedDays}/${coverage.expectedDays} days, ${coverage.firstDay ?? "none"}..${coverage.lastDay ?? "none"}`
    );
  }
  return downloads;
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
  await warmupDb();
  const allRows = await db.select().from(packages);
  const allPackages = namesFilter ? allRows.filter((p) => namesFilter.has(p.name)) : allRows;
  if (namesFilter) {
    console.info(`Filtered to ${allPackages.length}/${allRows.length} packages via --names`);
  }
  console.info(`Collecting npm data for ${allPackages.length} packages...`);

  let success = 0;
  let errors = 0;
  let versionChanges = 0;
  let dailyComplete = 0;
  let monthlyComplete = 0;

  for (const pkg of allPackages) {
    try {
      const registry = await fetchRegistryData(pkg.name);

      let fetchedDates = false;

      if (registry) {
        const repoUrl =
          typeof registry.repository === "string"
            ? registry.repository
            : (registry.repository?.url ?? null);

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
            license:
              (typeof registry.license === "string"
                ? registry.license
                : (registry.license?.type ?? null)
              )?.slice(0, 255) ?? null,
            homepage: registry.homepage ?? null,
            repositoryUrl:
              repoUrl
                ?.replace(/^git\+/, "")
                .replace(/\.git(#.*)?$/, "")
                .replace(/^git:\/\//, "https://")
                .replace(/^ssh:\/\/git@github\.com\//, "https://github.com/") ?? null,
            githubOwner: github?.owner ?? null,
            githubRepo: github?.repo ?? null,
            unpackedSize: registry.dist?.unpackedSize ?? null,
            registryKeywords: registry.keywords ?? null,
            deprecated: registry.deprecated ?? null,
            updatedAt: new Date(),
          })
          .where(eq(packages.id, pkg.id));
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

      const daily = await fetchDownloads(pkg.name, dailyRange);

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

      const monthlyDaily = await fetchDownloads(pkg.name, monthlyRange);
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
    `\nDone: ${success} success, ${errors} errors, ${versionChanges} version changes (error rate: ${(errorRate * 100).toFixed(1)}%)`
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

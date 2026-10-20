import "dotenv/config";
import { db, warmupDb } from "./lib/db";
import { packages, githubStats, packageGrounding } from "../src/lib/schema";
import { and, isNotNull, sql } from "drizzle-orm";
import { delay, fetchWithRetry } from "./lib/api";
import { parseGitHubReadme, parseGitHubRepository } from "./lib/external-schemas";
import { writeStepSummary } from "./lib/step-summary";
import {
  type ExistingGroundingSnapshot,
  isKnownGroundingGap,
  prepareGroundingSnapshot,
  readBoundedResponse,
  isUsableCurrentGroundingSnapshot,
  shouldWarnGroundingUnavailable,
  summarizeGroundingCoverage,
} from "./lib/grounding-collection";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

if (!GITHUB_TOKEN) {
  console.error("GITHUB_TOKEN is required");
  process.exit(1);
}

const headers: HeadersInit = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${GITHUB_TOKEN}`,
};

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

function buildReadmeApiUrl(owner: string, repo: string, directory: string | null): string {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  if (!directory) return base;
  const segments = directory.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("/")
    )
  ) {
    throw new Error("invalid_repository_directory");
  }
  return `${base}/${segments.map(encodeURIComponent).join("/")}`;
}

function groundingFailureClass(error: unknown): string {
  if (error instanceof Error) {
    if (/^http_\d+$/u.test(error.message)) return error.message;
    if (error.message === "response_too_large") return "response_too_large";
    if (error.message === "invalid_repository_directory") return error.message;
    if (error.message === "insufficient_readme") return error.message;
    if (error instanceof SyntaxError) return "invalid_json";
    if (error.message.includes("schema invalid")) return "invalid_schema";
  }
  return "collection_failed";
}

const knownGroundingGaps = new Set<string>();

function warnIfGroundingUnavailable(
  packageName: string,
  existing: ExistingGroundingSnapshot | null,
  expectedVersion: string | null,
  error: unknown
): void {
  if (!shouldWarnGroundingUnavailable(existing, expectedVersion, packageName)) return;
  const failureClass = groundingFailureClass(error);
  if (isKnownGroundingGap(packageName, failureClass)) {
    knownGroundingGaps.add(packageName);
    console.log(`  Known grounding gap: ${packageName} ${failureClass}`);
    return;
  }
  console.warn(`::warning title=Grounding source unavailable::${packageName} ${failureClass}`);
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
  await warmupDb();
  const allRows = await db
    .select()
    .from(packages)
    .where(and(isNotNull(packages.githubOwner), isNotNull(packages.githubRepo)));
  const groundingRows = await db.select().from(packageGrounding);
  const groundingByPackageId = new Map(groundingRows.map((row) => [row.packageId, row]));
  const githubPackages = namesFilter ? allRows.filter((p) => namesFilter.has(p.name)) : allRows;
  if (namesFilter) {
    console.info(`Filtered to ${githubPackages.length}/${allRows.length} packages via --names`);
  }
  console.info(`Collecting GitHub data for ${githubPackages.length} packages...`);

  let success = 0;
  let errors = 0;
  let groundingWrites = 0;

  for (const pkg of githubPackages) {
    try {
      const url = `https://api.github.com/repos/${pkg.githubOwner}/${pkg.githubRepo}`;
      const res = await fetchWithRetry(url, { headers });

      const remaining = parseInt(res.headers.get("x-ratelimit-remaining") ?? "5000");
      if (remaining < 100) {
        const resetAt = parseInt(res.headers.get("x-ratelimit-reset") ?? "0") * 1000;
        const waitMs = Math.max(resetAt - Date.now(), 0) + 1000;
        console.warn(`Rate limit low (${remaining}), waiting ${waitMs}ms`);
        await delay(waitMs);
      }

      if (!res.ok) {
        errors++;
        warnIfGroundingUnavailable(
          pkg.name,
          toExistingGrounding(groundingByPackageId.get(pkg.id)),
          pkg.latestVersion,
          new Error(`http_${res.status}`)
        );
        console.error(
          `  [${success + errors}/${githubPackages.length}] ${pkg.name} ✗ (${res.status})`
        );
        await delay(100);
        continue;
      }

      const data = parseGitHubRepository(await res.json());

      await db
        .insert(githubStats)
        .values({
          packageId: pkg.id,
          stars: data.stars,
          forks: data.forks,
          openIssues: data.openIssues,
          subscribers: data.subscribers,
          lastPush: data.lastPush,
          language: data.language,
          topics: data.topics,
          archived: data.archived,
        })
        .onConflictDoUpdate({
          target: githubStats.packageId,
          set: {
            stars: sql`excluded.stars`,
            forks: sql`excluded.forks`,
            openIssues: sql`excluded.open_issues`,
            subscribers: sql`excluded.subscribers`,
            lastPush: sql`excluded.last_push`,
            language: sql`excluded.language`,
            topics: sql`excluded.topics`,
            archived: sql`excluded.archived`,
            fetchedAt: sql`now()`,
          },
        });

      const existingGrounding = toExistingGrounding(groundingByPackageId.get(pkg.id));
      const hasCurrentNpmGrounding =
        existingGrounding?.sourceKind === "npm_readme" &&
        isUsableCurrentGroundingSnapshot(existingGrounding, pkg.latestVersion, pkg.name);
      if (!hasCurrentNpmGrounding) {
        try {
          const packageVersion = pkg.latestVersion ?? existingGrounding?.packageVersion;
          if (!packageVersion) throw new Error("missing_package_version");
          const readmeUrl = buildReadmeApiUrl(
            pkg.githubOwner!,
            pkg.githubRepo!,
            pkg.repositoryDirectory
          );
          const readmeResponse = await fetchWithRetry(readmeUrl, { headers });
          if (!readmeResponse.ok) throw new Error(`http_${readmeResponse.status}`);
          const readme = parseGitHubReadme(JSON.parse(await readBoundedResponse(readmeResponse)));
          const snapshot = prepareGroundingSnapshot({
            packageId: pkg.id,
            packageName: pkg.name,
            version: packageVersion,
            npmReadme: null,
            githubReadme: { text: readme.text, url: readme.url },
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
          } else {
            warnIfGroundingUnavailable(
              pkg.name,
              existingGrounding,
              pkg.latestVersion,
              new Error("insufficient_readme")
            );
          }
        } catch (error) {
          warnIfGroundingUnavailable(pkg.name, existingGrounding, pkg.latestVersion, error);
        }
      }

      success++;
      console.log(
        `  [${success + errors}/${githubPackages.length}] ${pkg.name} ✓ (★ ${data.stars})`
      );
    } catch (err) {
      errors++;
      warnIfGroundingUnavailable(
        pkg.name,
        toExistingGrounding(groundingByPackageId.get(pkg.id)),
        pkg.latestVersion,
        err
      );
      console.error(`  [${success + errors}/${githubPackages.length}] ${pkg.name} ✗`, err);
    }

    await delay(100);
  }

  const total = success + errors;
  const errorRate = total > 0 ? errors / total : 0;
  const coverage = summarizeGroundingCoverage(
    githubPackages,
    new Map(
      [...groundingByPackageId].map(([packageId, row]) => [packageId, toExistingGrounding(row)])
    )
  );
  const npmGrounding = coverage.npm;
  const githubGrounding = coverage.github;
  const missingGrounding = coverage.missing;
  console.log(
    `\nDone: ${success} success, ${errors} errors, ${groundingWrites} grounding writes (grounding: ${npmGrounding} npm, ${githubGrounding} GitHub, ${missingGrounding} missing, ${knownGroundingGaps.size} known gaps; error rate: ${(errorRate * 100).toFixed(1)}%)`
  );
  writeStepSummary(
    `### GitHub grounding\n\n${npmGrounding} npm, ${githubGrounding} GitHub, ${missingGrounding} missing (${knownGroundingGaps.size} known gaps)\n`
  );

  if (errorRate > 0.2) {
    console.error("Error rate exceeded 20%, exiting with failure");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("collect-github-data failed:", err);
  process.exit(1);
});

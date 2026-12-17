import { db, warmupDb } from "./lib/db";
import { parseNamesFilter } from "./lib/cli-args";
import { packages, githubStats } from "../src/lib/schema";
import { and, isNotNull, sql } from "drizzle-orm";
import { delay, fetchWithRetry } from "./lib/api";
import { parseGitHubRepository } from "./lib/external-schemas";
import { emitWarningAnnotation } from "./lib/step-summary";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

if (!GITHUB_TOKEN) {
  console.error("GITHUB_TOKEN is required");
  process.exit(1);
}

const headers: HeadersInit = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${GITHUB_TOKEN}`,
};

async function main() {
  const namesFilter = parseNamesFilter(process.argv.slice(2));
  await warmupDb();
  const allRows = await db
    .select()
    .from(packages)
    .where(and(isNotNull(packages.githubOwner), isNotNull(packages.githubRepo)));
  const githubPackages = namesFilter ? allRows.filter((p) => namesFilter.has(p.name)) : allRows;
  if (namesFilter) {
    console.info(`Filtered to ${githubPackages.length}/${allRows.length} packages via --names`);
  }
  console.info(`Collecting GitHub data for ${githubPackages.length} packages...`);

  let success = 0;
  let errors = 0;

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
        if (res.status !== 404) {
          emitWarningAnnotation(`GitHub repository fetch failed: ${pkg.name} HTTP ${res.status}`);
        }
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

      success++;
      console.log(
        `  [${success + errors}/${githubPackages.length}] ${pkg.name} ✓ (★ ${data.stars})`
      );
    } catch (err) {
      errors++;
      emitWarningAnnotation(
        `GitHub repository fetch failed: ${pkg.name} ${err instanceof Error ? err.message : String(err)}`
      );
      console.error(`  [${success + errors}/${githubPackages.length}] ${pkg.name} ✗`, err);
    }

    await delay(100);
  }

  const total = success + errors;
  const errorRate = total > 0 ? errors / total : 0;
  console.log(
    `\nDone: ${success} success, ${errors} errors (error rate: ${(errorRate * 100).toFixed(1)}%)`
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

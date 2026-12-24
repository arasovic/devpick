import { sql as drizzleSql } from "drizzle-orm";
import { db, sql, warmupDb } from "./lib/db";
import { validateMetricClaims, type PackageData } from "./lib/ai/prompts";
import { weeklyDownloadsWindow } from "../src/lib/downloads";
import { dailyDownloads } from "../src/lib/schema";

const FIX = process.argv.includes("--fix");

async function main() {
  await warmupDb();
  const comparisons = await sql`
    SELECT c.id, c.slug, c.verdict_text,
           c.package_a_id, c.package_b_id
    FROM comparisons c
    WHERE c.comparison_data IS NOT NULL
      AND c.verdict_text IS NOT NULL
    ORDER BY c.slug
  `;

  const packageIds = new Set<number>();
  for (const c of comparisons) {
    packageIds.add(c.package_a_id);
    packageIds.add(c.package_b_id);
  }

  const [packages, githubRows, bundleRows, downloadRows] = await Promise.all([
    sql`SELECT id, name, description, latest_version, license, unpacked_size FROM packages WHERE id = ANY(${[...packageIds]})`,
    sql`SELECT package_id, stars, forks, open_issues, last_push, topics FROM github_stats WHERE package_id = ANY(${[...packageIds]})`,
    sql`SELECT package_id, gzip_size_bytes FROM bundle_stats WHERE package_id = ANY(${[...packageIds]})`,
    db
      .select({
        packageId: dailyDownloads.packageId,
        total: drizzleSql<number>`cast(sum(${dailyDownloads.downloads}) as integer)`,
      })
      .from(dailyDownloads)
      .where(weeklyDownloadsWindow)
      .groupBy(dailyDownloads.packageId),
  ]);

  const pkgMap = new Map<number, Record<string, unknown>>();
  for (const p of packages) pkgMap.set(p.id, p);

  const ghMap = new Map<number, Record<string, unknown>>();
  for (const g of githubRows) ghMap.set(g.package_id, g);

  const bundleMap = new Map<number, Record<string, unknown>>();
  for (const b of bundleRows) bundleMap.set(b.package_id, b);

  const dlMap = new Map<number, number>();
  for (const d of downloadRows) if (d.packageId !== null) dlMap.set(d.packageId, d.total);

  function buildPkgData(pkgId: number): PackageData | null {
    const pkg = pkgMap.get(pkgId);
    if (!pkg) return null;
    const gh = ghMap.get(pkgId);
    const bundle = bundleMap.get(pkgId);
    return {
      name: pkg.name as string,
      description: pkg.description as string | null,
      latestVersion: pkg.latest_version as string | null,
      license: pkg.license as string | null,
      weeklyDownloads: dlMap.get(pkgId) ?? null,
      stars: (gh?.stars as number) ?? null,
      forks: (gh?.forks as number) ?? null,
      openIssues: (gh?.open_issues as number) ?? null,
      lastPush: gh?.last_push ? new Date(gh.last_push as string) : null,
      unpackedSize: pkg.unpacked_size as number | null,
      gzipSizeBytes: (bundle?.gzip_size_bytes as number) ?? null,
    };
  }

  let clean = 0;
  let violated = 0;
  const violations: { id: number; slug: string; issues: string[] }[] = [];

  for (const c of comparisons) {
    const pkgA = buildPkgData(c.package_a_id);
    const pkgB = buildPkgData(c.package_b_id);
    if (!pkgA || !pkgB) continue;

    const result = validateMetricClaims(c.verdict_text, pkgA, pkgB);
    if (result.valid) {
      clean++;
    } else {
      violated++;
      violations.push({ id: c.id, slug: c.slug, issues: result.violations });
    }
  }

  if (violations.length > 0) {
    console.log("\n=== COMPARISONS WITH METRIC VIOLATIONS ===\n");
    for (const v of violations) {
      console.log(`${v.slug}:`);
      for (const issue of v.issues) console.log(`  ${issue}`);
      console.log();
    }

    if (FIX) {
      const ids = violations.map((v) => v.id);
      await sql`UPDATE comparisons SET ai_model = NULL WHERE id = ANY(${ids})`;
      console.log(`Marked ${ids.length} comparison(s) as stale (ai_model → NULL)`);
    }
  }

  console.log(
    `Audited ${comparisons.length} comparisons: ${clean} clean, ${violated} with violations${FIX && violated > 0 ? " (fixed)" : ""}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

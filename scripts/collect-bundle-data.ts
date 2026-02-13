import { db } from "./lib/db";
import { packages, bundleStats } from "../src/lib/schema";
import { eq, desc, sql } from "drizzle-orm";
import { delay, encodePackageName, fetchWithRetry, parseSize } from "./lib/api";

async function getLatestBundleStat(packageId: number) {
  const rows = await db
    .select()
    .from(bundleStats)
    .where(eq(bundleStats.packageId, packageId))
    .orderBy(desc(bundleStats.fetchedAt))
    .limit(1);
  return rows[0] ?? null;
}

type BundleResult = {
  minSizeBytes: number | null;
  gzipSizeBytes: number | null;
  installSizeBytes: number | null;
  dependencyCount: number | null;
  version: string | null;
  source: string;
};

async function tryBundlejs(name: string): Promise<BundleResult | null> {
  const url = `https://deno.bundlejs.com/?q=${encodePackageName(name)}`;
  const res = await fetchWithRetry(url, {}, 1);
  if (!res.ok) return null;

  const data = await res.json();
  if (!data || data.error) return null;

  return {
    minSizeBytes: data.size?.rawUncompressedSize ?? null,
    gzipSizeBytes: data.size?.rawCompressedSize ?? null,
    installSizeBytes: data.installSize?.total
      ? parseSize(data.installSize.total)
      : null,
    dependencyCount: data.installSize?.packages?.length ?? null,
    version: data.version?.split("@").pop() ?? null,
    source: "bundlejs",
  };
}

async function tryBundlephobia(
  name: string,
  version: string | null,
): Promise<BundleResult | null> {
  const pkg = version ? `${name}@${version}` : name;
  const url = `https://bundlephobia.com/api/size?package=${encodePackageName(pkg)}`;
  const res = await fetchWithRetry(url, {}, 1);
  if (!res.ok) return null;

  const data = await res.json();
  if (!data || !data.size) return null;

  return {
    minSizeBytes: data.size ?? null,
    gzipSizeBytes: data.gzip ?? null,
    installSizeBytes: null,
    dependencyCount: data.dependencyCount ?? null,
    version: data.version ?? null,
    source: "bundlephobia",
  };
}

function parseTimeBudget(): number {
  const arg = process.argv.find((a) => a.startsWith("--time-budget="));
  if (arg) return parseInt(arg.split("=")[1], 10);
  return 250_000;
}

async function main() {
  const timeBudget = parseTimeBudget();
  const startTime = Date.now();
  const allPackages = await db.select().from(packages);
  console.log(
    `Collecting bundle data for ${allPackages.length} packages (time budget: ${(timeBudget / 1000).toFixed(0)}s)...`,
  );

  let success = 0;
  let skipped = 0;
  let errors = 0;
  let stopped = false;

  for (const pkg of allPackages) {
    if (Date.now() - startTime > timeBudget) {
      stopped = true;
      console.log(`\nTime budget exhausted after ${success + skipped + errors}/${allPackages.length} packages`);
      break;
    }
    try {
      const existing = await getLatestBundleStat(pkg.id);
      if (existing && existing.version === pkg.latestVersion) {
        skipped++;
        console.log(
          `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} — skipped (same version)`,
        );
        await delay(100);
        continue;
      }

      let result = await tryBundlejs(pkg.name);

      if (!result) {
        await delay(200);
        result = await tryBundlephobia(pkg.name, pkg.latestVersion);
      }

      if (!result) {
        errors++;
        console.error(
          `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✗ (all sources failed)`,
        );
        await delay(200);
        continue;
      }

      await db
        .insert(bundleStats)
        .values({
          packageId: pkg.id,
          version: result.version ?? pkg.latestVersion,
          minSizeBytes: result.minSizeBytes,
          gzipSizeBytes: result.gzipSizeBytes,
          installSizeBytes: result.installSizeBytes,
          dependencyCount: result.dependencyCount,
          source: result.source,
        })
        .onConflictDoUpdate({
          target: bundleStats.packageId,
          set: {
            version: sql`excluded.version`,
            minSizeBytes: sql`excluded.min_size_bytes`,
            gzipSizeBytes: sql`excluded.gzip_size_bytes`,
            installSizeBytes: sql`excluded.install_size_bytes`,
            dependencyCount: sql`excluded.dependency_count`,
            source: sql`excluded.source`,
            fetchedAt: sql`now()`,
          },
        });

      success++;
      const sizeLabel =
        result.gzipSizeBytes != null
          ? `gzip: ${(result.gzipSizeBytes / 1000).toFixed(1)} kB`
          : "no gzip";
      console.log(
        `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✓ [${result.source}] (${sizeLabel})`,
      );
    } catch (err) {
      errors++;
      console.error(
        `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✗`,
        err,
      );
    }

    await delay(200);
  }

  const attempted = success + errors;
  const errorRate = attempted > 0 ? errors / attempted : 0;
  console.log(
    `\nDone: ${success} success, ${skipped} skipped, ${errors} errors (error rate: ${(errorRate * 100).toFixed(1)}%)${stopped ? " [time budget]" : ""}`,
  );
}

main().catch((err) => {
  console.error("collect-bundle-data failed:", err);
  process.exit(1);
});

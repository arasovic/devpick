import { db, warmupDb } from "./lib/db";
import { packages, bundleStats } from "../src/lib/schema";
import { sql } from "drizzle-orm";
import { parsePositiveInteger } from "./lib/cli-args";
import { delay, encodePackageName, fetchWithRetry, parseSize } from "./lib/api";
import { parseBundlejsResponse, parseBundlephobiaResponse } from "./lib/external-schemas";
import { runProviderFallback } from "./lib/provider-fallback";
import {
  FAIL_CACHE_DAYS,
  needsRemoteMeasurement,
  orderForRemoteMeasurement,
  rejectStubBundle,
} from "./lib/bundle-local-targets";
import { emitWarningAnnotation } from "./lib/step-summary";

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

  const data = parseBundlejsResponse(await res.json());
  if (!data) return null;

  return {
    minSizeBytes: data.minSizeBytes,
    gzipSizeBytes: data.gzipSizeBytes,
    installSizeBytes: data.installSize ? parseSize(data.installSize) : null,
    dependencyCount: data.dependencyCount,
    version: data.version,
    source: "bundlejs",
  };
}

async function tryBundlephobia(name: string, version: string | null): Promise<BundleResult | null> {
  const pkg = version ? `${name}@${version}` : name;
  const url = `https://bundlephobia.com/api/size?package=${encodePackageName(pkg)}`;
  const res = await fetchWithRetry(url, {}, 1);
  if (!res.ok) return null;

  const data = parseBundlephobiaResponse(await res.json());

  return {
    minSizeBytes: data.minSizeBytes,
    gzipSizeBytes: data.gzipSizeBytes,
    installSizeBytes: null,
    dependencyCount: data.dependencyCount ?? null,
    version: data.version ?? null,
    source: "bundlephobia",
  };
}

function parseTimeBudget(): number {
  const arg = process.argv.find((a) => a.startsWith("--time-budget="));
  if (!arg) return 250_000;
  return parsePositiveInteger(arg.slice("--time-budget=".length), "--time-budget");
}

async function main() {
  const timeBudget = parseTimeBudget();
  const startTime = Date.now();
  await warmupDb();
  const [allPackages, storedBundleStats] = await Promise.all([
    db.select().from(packages),
    db.select().from(bundleStats),
  ]);
  const bundleStatByPackage = new Map(storedBundleStats.map((stat) => [stat.packageId, stat]));
  const failCutoff = new Date(Date.now() - FAIL_CACHE_DAYS * 24 * 60 * 60 * 1000);
  console.log(
    `Collecting bundle data for ${allPackages.length} packages (time budget: ${(timeBudget / 1000).toFixed(0)}s)...`
  );

  let success = 0;
  let skipped = 0;
  let errors = 0;
  let stopped = false;

  for (const pkg of orderForRemoteMeasurement(allPackages, bundleStatByPackage)) {
    if (Date.now() - startTime > timeBudget) {
      stopped = true;
      console.log(
        `\nTime budget exhausted after ${success + skipped + errors}/${allPackages.length} packages`
      );
      break;
    }
    try {
      const existing = bundleStatByPackage.get(pkg.id);
      if (!needsRemoteMeasurement(existing, pkg.latestVersion, failCutoff)) {
        skipped++;
        console.log(
          `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} — skipped (same version)`
        );
        await delay(100);
        continue;
      }

      const result = await runProviderFallback(
        async () => rejectStubBundle(await tryBundlejs(pkg.name), pkg.unpackedSize),
        async () => {
          await delay(200);
          return rejectStubBundle(
            await tryBundlephobia(pkg.name, pkg.latestVersion),
            pkg.unpackedSize
          );
        },
        (provider, error) =>
          console.warn(
            `  ${pkg.name} ${provider === "primary" ? "bundlejs" : "bundlephobia"} failed: ${(error as Error).message}`
          )
      );

      if (!result) {
        errors++;
        console.error(
          `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✗ (all sources failed)`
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
        `  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✓ [${result.source}] (${sizeLabel})`
      );
    } catch (err) {
      errors++;
      console.error(`  [${success + skipped + errors}/${allPackages.length}] ${pkg.name} ✗`, err);
      emitWarningAnnotation(`Bundle stats write failed: ${pkg.name} ${(err as Error).message}`);
    }

    await delay(200);
  }

  const attempted = success + errors;
  const errorRate = attempted > 0 ? errors / attempted : 0;
  console.log(
    `\nDone: ${success} success, ${skipped} skipped, ${errors} errors (error rate: ${(errorRate * 100).toFixed(1)}%)${stopped ? " [time budget]" : ""}`
  );
}

main().catch((err) => {
  console.error("collect-bundle-data failed:", err);
  process.exit(1);
});

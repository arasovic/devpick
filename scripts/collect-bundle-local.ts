import { execFile } from "node:child_process";
import { builtinModules } from "node:module";
import { promisify } from "node:util";
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { gzipSync } from "zlib";
import * as esbuild from "esbuild";
import { db, warmupDb } from "./lib/db";
import { packages, bundleStats } from "../src/lib/schema";
import { sql } from "drizzle-orm";
import { delay } from "./lib/api";
import {
  assertBundleNpmVersion,
  getBundleInstallArgs,
  getBundleInstallEnv,
  isFile,
  resolvePackageEntryPath,
} from "./lib/bundle-local-hardening";
import {
  FAIL_CACHE_DAYS,
  isStubBundle,
  needsLocalMeasurement,
  shouldCacheInstallFailure,
} from "./lib/bundle-local-targets";
import { emitWarningAnnotation } from "./lib/step-summary";

const NODE_BUILTINS = builtinModules.flatMap((name) =>
  name.startsWith("node:") ? [name] : [name, `node:${name}`]
);

const execFileAsync = promisify(execFile);

const isDryRun = process.argv.includes("--dry-run");
const isForce = process.argv.includes("--force");

async function getTargetPackages() {
  const failCutoff = new Date(Date.now() - FAIL_CACHE_DAYS * 24 * 60 * 60 * 1000);

  const allPkgs = await db
    .select({
      id: packages.id,
      name: packages.name,
      latestVersion: packages.latestVersion,
      unpackedSize: packages.unpackedSize,
    })
    .from(packages);

  const existingStats = await db
    .select({
      packageId: bundleStats.packageId,
      version: bundleStats.version,
      source: bundleStats.source,
      fetchedAt: bundleStats.fetchedAt,
      minSizeBytes: bundleStats.minSizeBytes,
    })
    .from(bundleStats);

  const statsMap = new Map(existingStats.map((s) => [s.packageId, s]));

  return allPkgs
    .map((pkg) => ({ ...pkg, stat: statsMap.get(pkg.id) }))
    .filter((pkg) =>
      needsLocalMeasurement(pkg.stat, pkg.latestVersion, pkg.unpackedSize, failCutoff, isForce)
    );
}

function createTempDir(): string {
  return mkdtempSync(join(tmpdir(), "devpick-bundle-"));
}

function cleanupTempDir(dir: string) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

async function npmInstall(name: string, version: string | null, dir: string): Promise<void> {
  await execFileAsync("npm", getBundleInstallArgs(name, version), {
    cwd: dir,
    timeout: 60_000,
    env: getBundleInstallEnv(process.env),
  });
}

function resolveEntryPoint(name: string, dir: string): string | null {
  const pkgJsonPath = join(dir, "node_modules", name, "package.json");
  if (!existsSync(pkgJsonPath)) return null;

  try {
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf-8"));
    return resolvePackageEntryPath(pkgJson, join(dir, "node_modules", name), isFile);
  } catch {
    return null;
  }
}

async function tryEsbuildBrowser(
  entry: string,
  dir: string
): Promise<{ minBytes: number; gzipBytes: number } | null> {
  try {
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      platform: "browser",
      write: false,
      outdir: join(dir, "out"),
      logLevel: "silent",
    });

    if (!result.outputFiles?.length) return null;

    const code = result.outputFiles[0].contents;
    const gzipped = gzipSync(new Uint8Array(code));

    return { minBytes: code.byteLength, gzipBytes: gzipped.byteLength };
  } catch {
    return null;
  }
}

async function tryEsbuildNode(
  entry: string,
  dir: string
): Promise<{ minBytes: number; gzipBytes: number } | null> {
  try {
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      platform: "node",
      format: "esm",
      write: false,
      outdir: join(dir, "out"),
      external: NODE_BUILTINS,
      logLevel: "silent",
    });

    if (!result.outputFiles?.length) return null;

    const code = result.outputFiles[0].contents;
    const gzipped = gzipSync(new Uint8Array(code));

    return { minBytes: code.byteLength, gzipBytes: gzipped.byteLength };
  } catch {
    return null;
  }
}

function dirSizeBytes(dirPath: string): number {
  let total = 0;

  function walk(current: string) {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        total += statSync(full).size;
      }
    }
  }

  walk(dirPath);
  return total;
}

interface BundleLocalResult {
  minSizeBytes: number | null;
  gzipSizeBytes: number | null;
  installSizeBytes: number | null;
  source: string;
}

const FAILED_RESULT: BundleLocalResult = {
  minSizeBytes: null,
  gzipSizeBytes: null,
  installSizeBytes: null,
  source: "local-esbuild-failed",
};

async function processPackage(pkg: {
  id: number;
  name: string;
  latestVersion: string | null;
  unpackedSize: number | null;
}): Promise<BundleLocalResult> {
  const dir = createTempDir();

  try {
    await npmInstall(pkg.name, pkg.latestVersion, dir);

    const entry = resolveEntryPoint(pkg.name, dir);

    if (entry) {
      const browserResult = await tryEsbuildBrowser(entry, dir);
      if (browserResult && !isStubBundle(browserResult.minBytes, pkg.unpackedSize)) {
        return {
          minSizeBytes: browserResult.minBytes,
          gzipSizeBytes: browserResult.gzipBytes,
          installSizeBytes: null,
          source: "local-esbuild",
        };
      }

      const nodeResult = browserResult ? null : await tryEsbuildNode(entry, dir);
      if (nodeResult && !isStubBundle(nodeResult.minBytes, pkg.unpackedSize)) {
        return {
          minSizeBytes: nodeResult.minBytes,
          gzipSizeBytes: nodeResult.gzipBytes,
          installSizeBytes: null,
          source: "local-esbuild-node",
        };
      }
    }

    const nmPath = join(dir, "node_modules");
    if (existsSync(nmPath)) {
      const size = dirSizeBytes(nmPath);
      if (size > 0) {
        return {
          minSizeBytes: null,
          gzipSizeBytes: null,
          installSizeBytes: size,
          source: "local-install",
        };
      }
    }

    return FAILED_RESULT;
  } finally {
    cleanupTempDir(dir);
  }
}

const PARALLEL_WORKERS = 4;

async function persistResult(
  pkg: { id: number; latestVersion: string | null },
  result: BundleLocalResult
) {
  await db
    .insert(bundleStats)
    .values({
      packageId: pkg.id,
      version: pkg.latestVersion,
      minSizeBytes: result.minSizeBytes,
      gzipSizeBytes: result.gzipSizeBytes,
      installSizeBytes: result.installSizeBytes,
      dependencyCount: null,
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
}

async function main() {
  await warmupDb();
  const targets = await getTargetPackages();
  console.info(
    `Found ${targets.length} packages needing bundle measurement (missing or version-changed)${isForce ? " (force mode)" : ""}`
  );

  if (isDryRun) {
    for (const pkg of targets) {
      console.info(`  ${pkg.name}`);
    }
    console.info(`\nDry run complete. ${targets.length} packages would be processed.`);
    return;
  }

  assertBundleNpmVersion((await execFileAsync("npm", ["--version"])).stdout);

  if (targets.length === 0) {
    console.info("Nothing to process.");
    return;
  }

  let success = 0;
  let failed = 0;
  let processed = 0;

  for (let i = 0; i < targets.length; i += PARALLEL_WORKERS) {
    const batch = targets.slice(i, i + PARALLEL_WORKERS);

    const results = await Promise.all(
      batch.map(async (pkg) => {
        try {
          const result = await processPackage(pkg);
          return { pkg, result, error: null as Error | null };
        } catch (err) {
          return { pkg, result: null, error: err as Error };
        }
      })
    );

    for (const { pkg, result: measured, error } of results) {
      processed++;
      if (error || !measured) {
        console.error(`  [${processed}/${targets.length}] ${pkg.name} ✗`, error?.message);
        emitWarningAnnotation(`Local bundle measurement skipped: ${pkg.name} ${error?.message}`);
        if (!shouldCacheInstallFailure(pkg.stat, pkg.unpackedSize)) {
          failed++;
          continue;
        }
      }
      const result = measured ?? FAILED_RESULT;

      try {
        await persistResult(pkg, result);
      } catch (err) {
        failed++;
        console.error(`  [${processed}/${targets.length}] ${pkg.name} ✗ DB write`, err);
        emitWarningAnnotation(`Bundle stats write failed: ${pkg.name} ${(err as Error).message}`);
        continue;
      }

      if (result.source === "local-esbuild-failed") {
        failed++;
        console.info(`  [${processed}/${targets.length}] ${pkg.name} — cached as failed`);
      } else {
        success++;
        const label =
          result.gzipSizeBytes != null
            ? `gzip: ${(result.gzipSizeBytes / 1000).toFixed(1)} kB`
            : `install: ${((result.installSizeBytes ?? 0) / 1000).toFixed(1)} kB`;
        console.info(
          `  [${processed}/${targets.length}] ${pkg.name} ✓ [${result.source}] (${label})`
        );
      }
    }

    if (i + PARALLEL_WORKERS < targets.length) await delay(200);
  }

  console.info(`\nDone: ${success} success, ${failed} failed (${PARALLEL_WORKERS}-way parallel)`);
}

main().catch((err) => {
  console.error("collect-bundle-local failed:", err);
  process.exit(1);
});

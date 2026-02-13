import "dotenv/config";
import { execFileSync } from "child_process";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  statSync,
  existsSync,
} from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { gzipSync } from "zlib";
import * as esbuild from "esbuild";
import { db } from "./lib/db";
import { packages, bundleStats } from "../src/lib/schema";
import { sql } from "drizzle-orm";
import { delay } from "./lib/api";

const FAIL_CACHE_DAYS = 7;

const NODE_BUILTINS = [
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
];

const isDryRun = process.argv.includes("--dry-run");
const isForce = process.argv.includes("--force");

async function getTargetPackages() {
  const failCutoff = new Date(
    Date.now() - FAIL_CACHE_DAYS * 24 * 60 * 60 * 1000,
  );

  const allPkgs = await db
    .select({
      id: packages.id,
      name: packages.name,
      latestVersion: packages.latestVersion,
    })
    .from(packages);

  const existingStats = await db
    .select({
      packageId: bundleStats.packageId,
      source: bundleStats.source,
      fetchedAt: bundleStats.fetchedAt,
    })
    .from(bundleStats);

  const statsMap = new Map(existingStats.map((s) => [s.packageId, s]));

  return allPkgs.filter((pkg) => {
    const stat = statsMap.get(pkg.id);
    if (!stat) return true;
    if (stat.source === "local-esbuild-failed") {
      if (isForce) return true;
      return stat.fetchedAt ? new Date(stat.fetchedAt) < failCutoff : true;
    }
    return false;
  });
}

function createTempDir(): string {
  return mkdtempSync(join(tmpdir(), "devpick-bundle-"));
}

function cleanupTempDir(dir: string) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

function npmInstall(name: string, dir: string): boolean {
  try {
    execFileSync(
      "npm",
      ["install", name, "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock"],
      { cwd: dir, timeout: 60_000, stdio: "pipe" },
    );
    return true;
  } catch {
    return false;
  }
}

function resolveEntryPoint(name: string, dir: string): string | null {
  const pkgJsonPath = join(dir, "node_modules", name, "package.json");
  if (!existsSync(pkgJsonPath)) return null;

  try {
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf-8"));

    if (pkgJson.exports) {
      const root = pkgJson.exports["."];
      if (typeof root === "string")
        return join(dir, "node_modules", name, root);
      if (root?.import) {
        const imp =
          typeof root.import === "string" ? root.import : root.import?.default;
        if (imp) return join(dir, "node_modules", name, imp);
      }
      if (root?.default)
        return join(dir, "node_modules", name, root.default);
    }

    if (pkgJson.module)
      return join(dir, "node_modules", name, pkgJson.module);
    if (pkgJson.main) return join(dir, "node_modules", name, pkgJson.main);

    const indexPath = join(dir, "node_modules", name, "index.js");
    if (existsSync(indexPath)) return indexPath;

    return null;
  } catch {
    return null;
  }
}

async function tryEsbuildBrowser(
  entry: string,
  dir: string,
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
  dir: string,
): Promise<{ minBytes: number; gzipBytes: number } | null> {
  try {
    const external = [
      ...NODE_BUILTINS,
      ...NODE_BUILTINS.map((b) => `node:${b}`),
    ];

    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      platform: "node",
      write: false,
      outdir: join(dir, "out"),
      external,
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

async function processPackage(pkg: {
  id: number;
  name: string;
  latestVersion: string | null;
}): Promise<BundleLocalResult> {
  const dir = createTempDir();

  try {
    if (!npmInstall(pkg.name, dir)) {
      return {
        minSizeBytes: null,
        gzipSizeBytes: null,
        installSizeBytes: null,
        source: "local-esbuild-failed",
      };
    }

    const entry = resolveEntryPoint(pkg.name, dir);

    if (entry) {
      const browserResult = await tryEsbuildBrowser(entry, dir);
      if (browserResult) {
        return {
          minSizeBytes: browserResult.minBytes,
          gzipSizeBytes: browserResult.gzipBytes,
          installSizeBytes: null,
          source: "local-esbuild",
        };
      }

      const nodeResult = await tryEsbuildNode(entry, dir);
      if (nodeResult) {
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

    return {
      minSizeBytes: null,
      gzipSizeBytes: null,
      installSizeBytes: null,
      source: "local-esbuild-failed",
    };
  } finally {
    cleanupTempDir(dir);
  }
}

async function main() {
  const targets = await getTargetPackages();
  console.log(
    `Found ${targets.length} packages without bundle data${isForce ? " (force mode)" : ""}`,
  );

  if (isDryRun) {
    for (const pkg of targets) {
      console.log(`  ${pkg.name}`);
    }
    console.log(
      `\nDry run complete. ${targets.length} packages would be processed.`,
    );
    return;
  }

  if (targets.length === 0) {
    console.log("Nothing to process.");
    return;
  }

  let success = 0;
  let failed = 0;

  for (const pkg of targets) {
    try {
      const result = await processPackage(pkg);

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

      if (result.source === "local-esbuild-failed") {
        failed++;
        console.log(
          `  [${success + failed}/${targets.length}] ${pkg.name} — cached as failed`,
        );
      } else {
        success++;
        const label =
          result.gzipSizeBytes != null
            ? `gzip: ${(result.gzipSizeBytes / 1000).toFixed(1)} kB`
            : `install: ${((result.installSizeBytes ?? 0) / 1000).toFixed(1)} kB`;
        console.log(
          `  [${success + failed}/${targets.length}] ${pkg.name} ✓ [${result.source}] (${label})`,
        );
      }
    } catch (err) {
      failed++;
      console.error(
        `  [${success + failed}/${targets.length}] ${pkg.name} ✗`,
        err,
      );
    }

    await delay(500);
  }

  console.log(`\nDone: ${success} success, ${failed} failed`);
}

main().catch((err) => {
  console.error("collect-bundle-local failed:", err);
  process.exit(1);
});

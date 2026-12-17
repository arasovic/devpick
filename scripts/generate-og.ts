import "dotenv/config";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { db, warmupDb } from "./lib/db";
import { packageCategoryOrder, weeklyDownloadsWindow } from "../src/lib/downloads";
import * as s from "../src/lib/schema";
import { renderOgImage } from "../src/lib/og";
import {
  comparisonOg,
  packageOg,
  categoryOg,
  defaultOg,
  staticPageOg,
} from "../src/lib/og-templates";
import { formatNumber, formatBytes, truncateAtSentence } from "../src/lib/format";

const ROOT = process.cwd();
const CACHE_DIR = join(ROOT, ".og-cache");
const MANIFEST_PATH = join(CACHE_DIR, "manifest.json");
const TEMPLATE_FILES = [join(ROOT, "src/lib/og-templates.tsx"), join(ROOT, "src/lib/og.ts")];

const isDryRun = process.argv.includes("--dry-run");
const isForce = process.argv.includes("--force");

interface Manifest {
  templateHash: string;
  entries: Record<string, string>;
}

interface OgTask {
  path: string;
  dataHash: string;
  render: () => Promise<Buffer>;
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function computeTemplateHash(): string {
  const combined = TEMPLATE_FILES.map((f) => readFileSync(f, "utf-8")).join("\n");
  return sha256(combined);
}

function computeDataHash(templateVersion: string, props: Record<string, unknown>): string {
  return sha256(JSON.stringify({ templateVersion, ...props })).slice(0, 16);
}

function loadManifest(): Manifest | null {
  try {
    if (!existsSync(MANIFEST_PATH)) return null;
    return JSON.parse(readFileSync(MANIFEST_PATH, "utf-8"));
  } catch {
    return null;
  }
}

function saveManifest(manifest: Manifest): void {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

function shouldRegenerate(
  manifest: Manifest | null,
  templateHash: string,
  path: string,
  dataHash: string
): boolean {
  if (isForce) return true;
  if (!manifest) return true;
  if (manifest.templateHash !== templateHash) return true;
  if (manifest.entries[path] !== dataHash) return true;
  if (!existsSync(join(ROOT, "public", path))) return true;
  return false;
}

type StatEntry = { label: string; value: string };
type RawStatEntry = StatEntry & { raw: number };

function buildComparisonStats(
  weeklyDownloads: number | null,
  stars: number | null,
  gzipSizeBytes: number | null
): RawStatEntry[] {
  const out: RawStatEntry[] = [];
  if (weeklyDownloads != null)
    out.push({ label: "Downloads/wk", value: formatNumber(weeklyDownloads), raw: weeklyDownloads });
  if (stars != null) out.push({ label: "Stars", value: formatNumber(stars), raw: stars });
  if (gzipSizeBytes != null)
    out.push({ label: "Gzip", value: formatBytes(gzipSizeBytes), raw: gzipSizeBytes });
  return out;
}

function buildPackageStats(
  weeklyDownloads: number | null,
  stars: number | null,
  gzipSizeBytes: number | null,
  latestVersion: string | null
): StatEntry[] {
  const out: StatEntry[] = [];
  if (weeklyDownloads != null)
    out.push({ label: "Downloads/wk", value: formatNumber(weeklyDownloads) });
  if (stars != null) out.push({ label: "Stars", value: formatNumber(stars) });
  if (gzipSizeBytes != null) out.push({ label: "Gzip", value: formatBytes(gzipSizeBytes) });
  if (latestVersion) out.push({ label: "Version", value: latestVersion });
  return out.slice(0, 4);
}

async function fetchOgData() {
  const [packages, githubRows, bundleRows, weeklyRows, comparisons, cats, pkgCats] =
    await Promise.all([
      db
        .select({
          id: s.packages.id,
          name: s.packages.name,
          description: s.packages.description,
          latestVersion: s.packages.latestVersion,
        })
        .from(s.packages),
      db
        .select({
          packageId: s.githubStats.packageId,
          stars: s.githubStats.stars,
          forks: s.githubStats.forks,
        })
        .from(s.githubStats),
      db
        .select({ packageId: s.bundleStats.packageId, gzipSizeBytes: s.bundleStats.gzipSizeBytes })
        .from(s.bundleStats),
      db
        .select({
          packageId: s.dailyDownloads.packageId,
          total: sql`cast(sum(${s.dailyDownloads.downloads}) as bigint)`.mapWith(Number),
        })
        .from(s.dailyDownloads)
        .where(weeklyDownloadsWindow)
        .groupBy(s.dailyDownloads.packageId),
      db
        .select({
          id: s.comparisons.id,
          slug: s.comparisons.slug,
          packageAId: s.comparisons.packageAId,
          packageBId: s.comparisons.packageBId,
        })
        .from(s.comparisons),
      db
        .select({
          id: s.categories.id,
          slug: s.categories.slug,
          name: s.categories.name,
          description: s.categories.description,
        })
        .from(s.categories),
      db
        .select({
          packageId: s.packageCategories.packageId,
          categoryId: s.packageCategories.categoryId,
        })
        .from(s.packageCategories)
        .orderBy(packageCategoryOrder),
    ]);

  const pkgMap = new Map(packages.map((p) => [p.id, p]));
  const github = new Map(
    githubRows.filter((r) => r.packageId != null).map((r) => [r.packageId!, r])
  );
  const bundle = new Map(
    bundleRows.filter((r) => r.packageId != null).map((r) => [r.packageId!, r])
  );
  const weekly = new Map(
    weeklyRows.filter((r) => r.packageId != null).map((r) => [r.packageId!, r.total])
  );

  const catPkgIds = new Map<number, number[]>();
  for (const pc of pkgCats) {
    const list = catPkgIds.get(pc.categoryId) ?? [];
    list.push(pc.packageId);
    catPkgIds.set(pc.categoryId, list);
  }

  const catNameById = new Map(cats.map((c) => [c.id, c.name]));
  const pkgCategories = new Map<number, string[]>();
  for (const pc of pkgCats) {
    const name = catNameById.get(pc.categoryId);
    if (!name) continue;
    const list = pkgCategories.get(pc.packageId) ?? [];
    list.push(name);
    pkgCategories.set(pc.packageId, list);
  }

  return {
    packages,
    pkgMap,
    github,
    bundle,
    weekly,
    comparisons,
    cats,
    catPkgIds,
    pkgCategories,
  };
}

function pickComparisonCategory(
  pkgAId: number,
  pkgBId: number,
  pkgCategories: Map<number, string[]>
): string {
  const a = pkgCategories.get(pkgAId) ?? [];
  const b = pkgCategories.get(pkgBId) ?? [];
  const shared = a.find((c) => b.includes(c));
  return shared ?? a[0] ?? b[0] ?? "Comparison";
}

function pickPackageCategory(pkgId: number, pkgCategories: Map<number, string[]>): string {
  return pkgCategories.get(pkgId)?.[0] ?? "Package";
}

async function main() {
  console.log("OG Image Generator — Hash Cache");
  console.log(
    isDryRun
      ? "Mode: dry-run (no rendering)"
      : isForce
        ? "Mode: force (ignore cache)"
        : "Mode: normal (cache-aware)"
  );
  console.log();

  const templateHash = computeTemplateHash();
  const manifest = loadManifest();
  const newManifest: Manifest = { templateHash, entries: {} };

  if (manifest && manifest.templateHash !== templateHash) {
    console.log("Template files changed — full rebuild required");
    console.log();
  }

  console.log("Fetching data from database...");
  await warmupDb();
  const data = await fetchOgData();
  console.log(
    `  ${data.packages.length} packages, ${data.comparisons.length} comparisons, ${data.cats.length} categories`
  );
  console.log();

  const tasks: OgTask[] = [];

  for (const comp of data.comparisons) {
    if (comp.packageAId == null || comp.packageBId == null) continue;
    const pkgA = data.pkgMap.get(comp.packageAId);
    const pkgB = data.pkgMap.get(comp.packageBId);
    if (!pkgA || !pkgB) continue;

    const statsA = buildComparisonStats(
      data.weekly.get(comp.packageAId) ?? null,
      data.github.get(comp.packageAId)?.stars ?? null,
      data.bundle.get(comp.packageAId)?.gzipSizeBytes ?? null
    );
    const statsB = buildComparisonStats(
      data.weekly.get(comp.packageBId) ?? null,
      data.github.get(comp.packageBId)?.stars ?? null,
      data.bundle.get(comp.packageBId)?.gzipSizeBytes ?? null
    );

    const categoryName = pickComparisonCategory(
      comp.packageAId,
      comp.packageBId,
      data.pkgCategories
    );
    const props = { pkgAName: pkgA.name, pkgBName: pkgB.name, categoryName, statsA, statsB };
    const path = `og/${comp.slug}.png`;

    tasks.push({
      path,
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(comparisonOg(props)),
    });
  }

  for (const pkg of data.packages) {
    const gh = data.github.get(pkg.id);
    const bu = data.bundle.get(pkg.id);
    const stats = buildPackageStats(
      data.weekly.get(pkg.id) ?? null,
      gh?.stars ?? null,
      bu?.gzipSizeBytes ?? null,
      pkg.latestVersion ?? null
    );
    const description = pkg.description ? truncateAtSentence(pkg.description, 140) : null;

    const categoryName = pickPackageCategory(pkg.id, data.pkgCategories);
    const props = { name: pkg.name, description, categoryName, stats };
    const path = `og/pkg/${pkg.name}.png`;

    tasks.push({
      path,
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(packageOg(props)),
    });
  }

  for (const cat of data.cats) {
    const pkgIds = data.catPkgIds.get(cat.id) ?? [];
    const pkgIdSet = new Set(pkgIds);
    const comparisonCount = data.comparisons.filter(
      (c) =>
        c.packageAId != null &&
        c.packageBId != null &&
        pkgIdSet.has(c.packageAId) &&
        pkgIdSet.has(c.packageBId)
    ).length;

    const props = {
      name: cat.name,
      packageCount: pkgIds.length,
      comparisonCount,
      description: cat.description ? truncateAtSentence(cat.description, 140) : undefined,
    };
    const path = `og/best/${cat.slug}.png`;

    tasks.push({
      path,
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(categoryOg(props)),
    });
  }

  {
    const props = {
      totalPackages: data.packages.length,
      totalComparisons: data.comparisons.length,
      totalCategories: data.cats.length,
    };
    tasks.push({
      path: "og/default.png",
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(defaultOg(props)),
    });
  }

  {
    const props = {
      section: "all comparisons",
      title: "All npm package comparisons",
      description:
        "Browse side-by-side package decisions across categories, backed by npm downloads, GitHub activity, bundle data, and AI verdicts.",
      stats: [
        { label: "Comparisons", value: String(data.comparisons.length) },
        { label: "Categories", value: String(data.cats.length) },
      ],
    };
    tasks.push({
      path: "og/comparisons.png",
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(staticPageOg(props)),
    });
  }

  {
    const props = {
      section: "all packages",
      title: "All npm packages",
      description:
        "Scan curated npm packages by category with weekly downloads, bundle size, GitHub signals, and package-level insights.",
      stats: [
        { label: "Packages", value: String(data.packages.length) },
        { label: "Categories", value: String(data.cats.length) },
      ],
    };
    tasks.push({
      path: "og/packages.png",
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(staticPageOg(props)),
    });
  }

  {
    const props = {
      section: "methodology",
      title: "About devpick",
      description:
        "A data-driven package comparison system using npm registry data, GitHub activity, local bundle analysis, and grounded AI summaries.",
      stats: [
        { label: "Packages", value: String(data.packages.length) },
        { label: "Comparisons", value: String(data.comparisons.length) },
        { label: "Categories", value: String(data.cats.length) },
      ],
    };
    tasks.push({
      path: "og/about.png",
      dataHash: computeDataHash(templateHash, props),
      render: () => renderOgImage(staticPageOg(props)),
    });
  }

  let hits = 0;
  let misses = 0;
  let errors = 0;

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const needsRegen = shouldRegenerate(manifest, templateHash, task.path, task.dataHash);

    if (!needsRegen) {
      newManifest.entries[task.path] = task.dataHash;
      hits++;
      if (isDryRun) process.stdout.write(`  [${i + 1}/${tasks.length}] ${task.path} ⚡cached\n`);
      continue;
    }

    misses++;

    if (isDryRun) {
      process.stdout.write(`  [${i + 1}/${tasks.length}] ${task.path} → miss\n`);
      continue;
    }

    try {
      const png = await task.render();
      const fullPath = join(ROOT, "public", task.path);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, new Uint8Array(png));
      newManifest.entries[task.path] = task.dataHash;
      process.stdout.write(`  [${i + 1}/${tasks.length}] ${task.path} ✓\n`);
    } catch (err) {
      errors++;
      process.stdout.write(
        `  [${i + 1}/${tasks.length}] ${task.path} ✗ ${err instanceof Error ? err.message : err}\n`
      );
    }
  }

  if (!isDryRun) {
    saveManifest(newManifest);
  }

  console.log();
  console.log(
    `Done: ${tasks.length} total, ${hits} cached, ${misses} generated${errors > 0 ? `, ${errors} errors` : ""}`
  );

  if (errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

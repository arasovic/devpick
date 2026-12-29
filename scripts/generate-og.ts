import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getBuildData } from "../src/lib/build-data";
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

const isDryRun = process.argv.includes("--dry-run");

interface OgTask {
  path: string;
  render: () => Promise<Buffer>;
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
  const {
    packages,
    githubStats,
    bundleStats,
    weeklyDownloads,
    comparisons,
    categories: cats,
    packageCategories: pkgCats,
  } = await getBuildData();

  const pkgMap = new Map(packages.map((p) => [p.id, p]));
  const github = new Map(
    githubStats.filter((r) => r.packageId != null).map((r) => [r.packageId!, r])
  );
  const bundle = new Map(
    bundleStats.filter((r) => r.packageId != null).map((r) => [r.packageId!, r])
  );
  const weekly = new Map(
    weeklyDownloads.filter((r) => r.packageId != null).map((r) => [r.packageId!, r.total])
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
  console.log("OG Image Generator");
  console.log(isDryRun ? "Mode: dry-run (no rendering)" : "Mode: normal");
  console.log();

  console.log("Fetching data...");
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
      render: () => renderOgImage(staticPageOg(props)),
    });
  }

  let errors = 0;

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];

    if (isDryRun) {
      process.stdout.write(`  [${i + 1}/${tasks.length}] ${task.path}\n`);
      continue;
    }

    try {
      const png = await task.render();
      const fullPath = join(ROOT, "public", task.path);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, new Uint8Array(png));
      process.stdout.write(`  [${i + 1}/${tasks.length}] ${task.path} ✓\n`);
    } catch (err) {
      errors++;
      process.stdout.write(
        `  [${i + 1}/${tasks.length}] ${task.path} ✗ ${err instanceof Error ? err.message : err}\n`
      );
    }
  }

  console.log();
  console.log(`Done: ${tasks.length} total${errors > 0 ? `, ${errors} errors` : ""}`);

  if (errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

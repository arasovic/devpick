interface PackageData {
  name: string;
  description?: string | null;
  latestVersion?: string | null;
  license?: string | null;
  weeklyDownloads?: number | null;
  stars?: number | null;
  forks?: number | null;
  openIssues?: number | null;
  lastPush?: Date | null;
  unpackedSize?: number | null;
  gzipSizeBytes?: number | null;
  topics?: string[] | null;
  categoryNames?: string[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

function buildPackageBlock(pkg: PackageData, label?: string): string {
  const lines: string[] = [];
  const prefix = label ? `${label}: ` : "";

  lines.push(`${prefix}${pkg.name}`);
  if (pkg.description) lines.push(`  Description: ${truncate(pkg.description, 500)}`);
  if (pkg.latestVersion) lines.push(`  Version: ${pkg.latestVersion}`);
  if (pkg.license) lines.push(`  License: ${pkg.license}`);
  if (pkg.weeklyDownloads != null) lines.push(`  Weekly downloads: ${formatNumber(pkg.weeklyDownloads)}`);
  if (pkg.stars != null) lines.push(`  GitHub stars: ${formatNumber(pkg.stars)}`);
  if (pkg.forks != null) lines.push(`  GitHub forks: ${formatNumber(pkg.forks)}`);
  if (pkg.openIssues != null) lines.push(`  Open issues: ${formatNumber(pkg.openIssues)}`);
  if (pkg.lastPush) lines.push(`  Last updated: ${pkg.lastPush.toISOString().split("T")[0]}`);
  if (pkg.unpackedSize != null) lines.push(`  Unpacked size: ${formatBytes(pkg.unpackedSize)}`);
  if (pkg.gzipSizeBytes != null) lines.push(`  Bundle size (gzip): ${formatBytes(pkg.gzipSizeBytes)}`);
  if (pkg.topics?.length) lines.push(`  Topics: ${pkg.topics.join(", ")}`);
  if (pkg.categoryNames?.length) lines.push(`  Categories: ${pkg.categoryNames.join(", ")}`);

  return lines.join("\n");
}

export function buildComparisonPrompt(pkgA: PackageData, pkgB: PackageData) {
  const system =
    "You are a senior developer helping others choose between npm packages. Respond in English only. Output valid JSON.";

  const user = `Compare these two npm packages:

${buildPackageBlock(pkgA, "Package A")}

${buildPackageBlock(pkgB, "Package B")}

Only reference metrics explicitly listed above. Do not invent or estimate unlisted data.

Respond with JSON in this exact format:
{
  "verdict": "2-3 paragraphs comparing the packages with context-aware recommendations. Address different use cases and team sizes.",
  "criteria": {
    "criterion_name": { "a": "assessment for A", "b": "assessment for B", "winner": "a" | "b" | "tie" }
  }
}

Choose 8-12 criteria relevant to these specific packages (e.g. bundle size, learning curve, ecosystem, TypeScript support, performance, community, documentation, flexibility, etc).`;

  return { system, user, maxTokens: 800 };
}

export function buildPackageSummaryPrompt(pkg: PackageData) {
  const system =
    "You are a senior developer writing concise package guides. Respond in English only. Output valid JSON.";

  const user = `Write a developer guide for this npm package:

${buildPackageBlock(pkg)}

Only reference metrics explicitly listed above. Do not invent or estimate unlisted data.

Respond with JSON in this exact format:
{
  "summary": "2-3 sentence overview of what this package does and why developers use it.",
  "whenToUse": "2-3 sentences describing ideal use cases.",
  "whenNotToUse": "2-3 sentences describing when to avoid this package or choose alternatives."
}`;

  return { system, user, maxTokens: 500 };
}

export function buildCategoryOverviewPrompt(
  categoryName: string,
  packageList: { name: string; weeklyDownloads?: number | null }[],
) {
  const system =
    "You are a senior developer writing category landscape overviews. Respond in English only. Output valid JSON.";

  const pkgLines = packageList
    .map((p) => {
      const dl = p.weeklyDownloads != null ? ` (${formatNumber(p.weeklyDownloads)}/week)` : "";
      return `  - ${p.name}${dl}`;
    })
    .join("\n");

  const user = `Write an overview for the "${categoryName}" npm package category.

Packages in this category:
${pkgLines}

Respond with JSON in this exact format:
{
  "overview": "2-3 paragraph overview of this category landscape. Describe what problems these packages solve, the main approaches/paradigms, and general trends."
}`;

  return { system, user, maxTokens: 600 };
}

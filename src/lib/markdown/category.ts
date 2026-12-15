import { formatBundleSizeValue, getBundleSizeDisplay } from "../format";
import { getPackageStatusFromStats } from "../status";
import type { CategoryPageData } from "../types";
import { absoluteUrl, finish, metricNumber, tableCell, text } from "./hub";

export function renderCategoryMarkdown(category: CategoryPageData): string {
  const packages = [...category.packages].sort(
    (a, b) => (b.weeklyDownloads ?? 0) - (a.weeklyDownloads ?? 0)
  );
  const comparisons = [...category.comparisons].sort((a, b) => b.totalDownloads - a.totalDownloads);

  const lines = [
    `# ${text(category.name)}`,
    "",
    `> ${text(category.description ?? `${category.name} npm package category`)}`,
    "",
    `**Source**: ${absoluteUrl(`/best/${category.slug}`)}`,
    `**Total packages**: ${packages.length}`,
    "",
    "## Top picks",
    "",
    "| Package | Downloads/week | Bundle | Stars | Status |",
    "|---|---|---|---|---|",
  ];

  for (const pkg of packages) {
    const bundle = formatBundleSizeValue(getBundleSizeDisplay(pkg.bundle, pkg.unpackedSize));
    const status = getPackageStatusFromStats(pkg).toUpperCase();
    lines.push(
      `| [${tableCell(pkg.name)}](${absoluteUrl(`/pkg/${pkg.name}`)}) | ${metricNumber(pkg.weeklyDownloads)} | ${tableCell(bundle)} | ${metricNumber(pkg.github?.stars)} | ${status} |`
    );
  }

  if (comparisons.length > 0) {
    lines.push("", "## Comparisons in this category", "");
    for (const comparison of comparisons) {
      lines.push(
        `- ${text(comparison.packageAName)} vs ${text(comparison.packageBName)}: ${absoluteUrl(`/${comparison.slug}`)}`
      );
    }
  }

  return finish(lines);
}

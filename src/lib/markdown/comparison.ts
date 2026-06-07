import { formatNumber, getBundleSizeDisplay } from "../format";
import { getPackageStatus } from "../status";
import type { ComparisonPageData, PackageWithStats } from "../types";
import { absoluteUrl, finish, isoDate, tableCell, text, unknown } from "./hub";

export function renderComparisonMarkdown(comparison: ComparisonPageData): string {
  const { packageA, packageB } = comparison;
  const title = `${packageA.name} vs ${packageB.name}`;
  const summary =
    comparison.verdictText ??
    `${packageA.name} and ${packageB.name} compared with npm, GitHub, bundle, and generated verdict data.`;
  const criteriaEntries = comparison.criteria ? Object.entries(comparison.criteria) : [];

  const lines = [
    `# ${text(title)}`,
    "",
    `> ${text(summary)}`,
    "",
    `**Source**: ${absoluteUrl(`/${comparison.slug}`)}`,
    `**Last updated**: ${isoDate(comparison.generatedAt ?? comparison.createdAt)}`,
    "",
    "## Quick verdict",
    "",
    `**${packageA.name}**: ${text(packageA.ai?.whenToUse ?? packageA.ai?.summary ?? packageA.description)}`,
    "",
    `**${packageB.name}**: ${text(packageB.ai?.whenToUse ?? packageB.ai?.summary ?? packageB.description)}`,
    "",
    "## Metrics",
    "",
    `| Metric | ${tableCell(packageA.name)} | ${tableCell(packageB.name)} |`,
    "|---|---|---|",
    `| Downloads/week | ${metricNumber(packageA.weeklyDownloads)} | ${metricNumber(packageB.weeklyDownloads)} |`,
    `| GitHub stars | ${metricNumber(packageA.github?.stars)} | ${metricNumber(packageB.github?.stars)} |`,
    `| Bundle size | ${bundleSize(packageA)} | ${bundleSize(packageB)} |`,
    `| Latest version | ${tableCell(packageA.latestVersion)} | ${tableCell(packageB.latestVersion)} |`,
    `| Last published | ${tableCell(isoDate(packageA.lastPublished))} | ${tableCell(isoDate(packageB.lastPublished))} |`,
    `| Status | ${tableCell(status(packageA))} | ${tableCell(status(packageB))} |`,
  ];

  if (criteriaEntries.length > 0) {
    lines.push(
      "",
      "## Criteria",
      "",
      `| Criterion | ${tableCell(packageA.name)} | ${tableCell(packageB.name)} | Winner |`,
      "|---|---|---|---|"
    );
    for (const [name, criterion] of criteriaEntries) {
      lines.push(
        `| ${tableCell(name)} | ${tableCell(criterion.a)} | ${tableCell(criterion.b)} | ${tableCell(winnerLabel(criterion.winner, packageA.name, packageB.name))} |`
      );
    }
  }

  lines.push(
    "",
    "## Verdict",
    "",
    text(comparison.verdictText ?? summary),
    "",
    "## Related",
    "",
    `- ${packageA.name} detail: ${absoluteUrl(`/pkg/${packageA.name}`)}`,
    `- ${packageB.name} detail: ${absoluteUrl(`/pkg/${packageB.name}`)}`
  );

  const category = packageA.categories.find((cat) =>
    packageB.categories.some((other) => other.slug === cat.slug)
  );
  if (category) lines.push(`- ${category.name}: ${absoluteUrl(`/best/${category.slug}`)}`);

  return finish(lines);
}

function metricNumber(value: number | null | undefined): string {
  return value == null ? "Unknown" : formatNumber(value);
}

function bundleSize(pkg: PackageWithStats): string {
  const bundle = getBundleSizeDisplay(pkg.bundle, pkg.unpackedSize);
  return tableCell(bundle?.value);
}

function status(pkg: PackageWithStats): string {
  return getPackageStatus({
    deprecated: pkg.deprecated,
    archived: pkg.github?.archived,
    lastPublished: pkg.lastPublished,
  }).toUpperCase();
}

function winnerLabel(winner: "a" | "b" | "tie", packageA: string, packageB: string): string {
  if (winner === "a") return packageA;
  if (winner === "b") return packageB;
  return "Tie";
}

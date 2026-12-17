import { formatBundleSizeValue, getBundleSizeDisplay } from "../format";
import { getPackageStatusFromStats } from "../status";
import type { ComparisonPageData, PackageWithStats } from "../types";
import { absoluteUrl } from "../url";
import { bulletList, finish, isoDate, metricNumber, prose, tableCell, text } from "./hub";

export function renderComparisonMarkdown(comparison: ComparisonPageData): string {
  const { packageA, packageB } = comparison;
  const title = `${packageA.name} vs ${packageB.name}`;
  const summary = `${packageA.name} and ${packageB.name} compared with npm, GitHub, bundle, and generated verdict data.`;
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
    quickVerdict(packageA),
    "",
    quickVerdict(packageB),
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
    prose(comparison.verdictText ?? "No generated verdict yet."),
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

function quickVerdict(pkg: PackageWithStats): string {
  if (pkg.ai?.whenToUse) return `**${pkg.name}**:\n\n${bulletList(pkg.ai.whenToUse)}`;
  return `**${pkg.name}**: ${text(pkg.ai?.summary || pkg.description)}`;
}

function bundleSize(pkg: PackageWithStats): string {
  return tableCell(formatBundleSizeValue(getBundleSizeDisplay(pkg.bundle, pkg.unpackedSize)));
}

function status(pkg: PackageWithStats): string {
  return getPackageStatusFromStats(pkg).toUpperCase();
}

function winnerLabel(winner: "a" | "b" | "tie", packageA: string, packageB: string): string {
  if (winner === "a") return packageA;
  if (winner === "b") return packageB;
  return "Tie";
}

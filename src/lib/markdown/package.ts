import { formatBytes, formatNumber, getBundleSizeDisplay } from "../format";
import { getPackageStatus } from "../status";
import type { PackagePageData } from "../types";
import { absoluteUrl, finish, isoDate, tableCell, text } from "./hub";

export function renderPackageMarkdown(pkg: PackagePageData): string {
  const bundle = getBundleSizeDisplay(pkg.bundle, pkg.unpackedSize);
  const status = getPackageStatus({
    deprecated: pkg.deprecated,
    archived: pkg.github?.archived,
    lastPublished: pkg.lastPublished,
  }).toUpperCase();

  const lines = [
    `# ${text(pkg.name)}`,
    "",
    `> ${text(pkg.description ?? pkg.ai?.summary ?? `${pkg.name} package profile`)}`,
    "",
    `**Source**: ${absoluteUrl(`/pkg/${pkg.name}`)}`,
    `**Latest version**: ${text(pkg.latestVersion)} (published ${isoDate(pkg.lastPublished)})`,
    `**Status**: ${status}`,
    "",
    "## Metrics",
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Downloads/week | ${metricNumber(pkg.weeklyDownloads)} |`,
    `| GitHub stars | ${metricNumber(pkg.github?.stars)} |`,
    `| Bundle size | ${tableCell(bundle?.value)} |`,
    `| Unpacked size | ${pkg.unpackedSize == null ? "Unknown" : tableCell(formatBytes(pkg.unpackedSize))} |`,
    `| Dependencies | ${metricNumber(pkg.bundle?.dependencyCount)} |`,
    `| Last commit | ${tableCell(isoDate(pkg.github?.lastPush))} |`,
    "",
    "## About",
    "",
    text(
      pkg.ai?.summary ??
        pkg.description ??
        `${pkg.name} is tracked by devpick with npm, GitHub, and bundle metrics.`
    ),
  ];

  if (pkg.ai?.whenToUse) {
    lines.push("", "## When to use", "", text(pkg.ai.whenToUse));
  }

  if (pkg.ai?.whenNotToUse) {
    lines.push("", "## When not to use", "", text(pkg.ai.whenNotToUse));
  }

  if (pkg.categories.length > 0) {
    lines.push("", "## Categories", "");
    for (const category of pkg.categories) {
      lines.push(`- [${text(category.name)}](${absoluteUrl(`/best/${category.slug}`)})`);
    }
  }

  if (pkg.relatedComparisons.length > 0) {
    lines.push("", "## Comparisons", "");
    for (const comparison of pkg.relatedComparisons) {
      lines.push(
        `- vs ${text(comparison.otherPackageName)}: ${absoluteUrl(`/${comparison.slug}`)}`
      );
    }
  }

  return finish(lines);
}

function metricNumber(value: number | null | undefined): string {
  return value == null ? "Unknown" : formatNumber(value);
}

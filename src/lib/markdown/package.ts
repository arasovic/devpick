import { formatBundleSizeValue, formatBytes, getBundleSizeDisplay } from "../format";
import { getPackageStatusFromStats } from "../status";
import type { PackagePageData } from "../types";
import { absoluteUrl } from "../url";
import { bulletList, finish, isoDate, metricNumber, prose, tableCell, text } from "./hub";

export function renderPackageMarkdown(pkg: PackagePageData): string {
  const bundle = getBundleSizeDisplay(pkg.bundle, pkg.unpackedSize);
  const status = getPackageStatusFromStats(pkg).toUpperCase();

  const lines = [
    `# ${text(pkg.name)}`,
    "",
    `> ${text(pkg.description || pkg.ai?.summary || `${pkg.name} package profile`)}`,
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
    `| Bundle size | ${tableCell(formatBundleSizeValue(bundle))} |`,
  ];

  if (bundle?.label !== "Publish Size") {
    lines.push(
      `| Unpacked size | ${pkg.unpackedSize == null ? "Unknown" : tableCell(formatBytes(pkg.unpackedSize))} |`
    );
  }

  lines.push(
    `| Dependencies | ${metricNumber(pkg.bundle?.dependencyCount)} |`,
    `| Last commit | ${tableCell(isoDate(pkg.github?.lastPush))} |`,
    "",
    "## About",
    "",
    prose(
      pkg.ai?.summary ||
        pkg.description ||
        `${pkg.name} is tracked by devpick with npm, GitHub, and bundle metrics.`
    )
  );

  if (pkg.ai?.whenToUse) {
    lines.push("", "## When to use", "", bulletList(pkg.ai.whenToUse));
  }

  if (pkg.ai?.whenNotToUse) {
    lines.push("", "## When not to use", "", bulletList(pkg.ai.whenNotToUse));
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

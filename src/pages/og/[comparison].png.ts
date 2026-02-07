import type { APIRoute, GetStaticPaths } from "astro";
import { getAllComparisonsWithData } from "../../lib/queries";
import { renderOgImage, ogResponse } from "../../lib/og";
import { comparisonOg } from "../../lib/og-templates";
import { formatNumber, formatBytes } from "../../lib/format";
import type { PackageWithStats } from "../../lib/types";

function buildStats(pkg: PackageWithStats): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (pkg.weeklyDownloads != null) out.push({ label: "Downloads/wk", value: formatNumber(pkg.weeklyDownloads) });
  if (pkg.github?.stars != null) out.push({ label: "Stars", value: formatNumber(pkg.github.stars) });
  if (pkg.bundle?.gzipSizeBytes != null) out.push({ label: "Gzip", value: formatBytes(pkg.bundle.gzipSizeBytes) });
  return out.slice(0, 3);
}

export const getStaticPaths: GetStaticPaths = async () => {
  const comparisons = await getAllComparisonsWithData();
  return comparisons.map((c) => ({
    params: { comparison: c.slug },
    props: { comparison: c },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { comparison } = props as { comparison: Awaited<ReturnType<typeof getAllComparisonsWithData>>[number] };
  const png = await renderOgImage(
    comparisonOg({
      pkgAName: comparison.packageA.name,
      pkgBName: comparison.packageB.name,
      statsA: buildStats(comparison.packageA),
      statsB: buildStats(comparison.packageB),
    }),
  );
  return ogResponse(png);
};

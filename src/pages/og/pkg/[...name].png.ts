import type { APIRoute, GetStaticPaths } from "astro";
import { getAllPackagesWithData } from "../../../lib/queries";
import { renderOgImage, ogResponse } from "../../../lib/og";
import { packageOg } from "../../../lib/og-templates";
import { formatNumber, formatBytes } from "../../../lib/format";
import type { PackagePageData } from "../../../lib/types";

function buildStats(pkg: PackagePageData): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (pkg.weeklyDownloads != null) out.push({ label: "Downloads/wk", value: formatNumber(pkg.weeklyDownloads) });
  if (pkg.github?.stars != null) out.push({ label: "Stars", value: formatNumber(pkg.github.stars) });
  if (pkg.bundle?.gzipSizeBytes != null) out.push({ label: "Gzip", value: formatBytes(pkg.bundle.gzipSizeBytes) });
  if (pkg.github?.forks != null) out.push({ label: "Forks", value: formatNumber(pkg.github.forks) });
  return out.slice(0, 4);
}

export const getStaticPaths: GetStaticPaths = async () => {
  const packages = await getAllPackagesWithData();
  return packages.map((pkg) => ({
    params: { name: pkg.name },
    props: { pkg },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { pkg } = props as { pkg: PackagePageData };
  const png = await renderOgImage(
    packageOg({
      name: pkg.name,
      description: pkg.description,
      stats: buildStats(pkg),
    }),
  );
  return ogResponse(png);
};

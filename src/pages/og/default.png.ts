import type { APIRoute } from "astro";
import { getHomePageData } from "../../lib/queries";
import { renderOgImage, ogResponse } from "../../lib/og";
import { defaultOg } from "../../lib/og-templates";

export const GET: APIRoute = async () => {
  const data = await getHomePageData();
  const png = await renderOgImage(
    defaultOg({
      totalPackages: data.stats.packageCount,
      totalComparisons: data.stats.comparisonCount,
    }),
  );
  return ogResponse(png);
};

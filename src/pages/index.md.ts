import type { APIRoute } from "astro";
import { getHomePageData } from "../lib/queries";
import { formatCount } from "../lib/format";
import { markdownResponse, renderHubMarkdown } from "../lib/markdown/hub";

export const GET: APIRoute = async () => {
  const data = await getHomePageData();
  const markdown = renderHubMarkdown({
    title: "devpick",
    intro: `${data.stats.packageCount} packages, ${data.stats.comparisonCount} comparisons, and ${data.stats.categoryCount} categories for npm package decisions.`,
    sourcePath: "/",
    sections: [
      {
        heading: "Popular comparisons",
        links: data.popularComparisons.slice(0, 12).map((comparison) => ({
          label: `${comparison.packageAName} vs ${comparison.packageBName}`,
          path: `/${comparison.slug}`,
        })),
      },
      {
        heading: "Popular packages",
        links: data.popularPackages.map((pkg) => ({
          label: pkg.name,
          path: `/pkg/${pkg.name}`,
          description: `${pkg.weeklyDownloads} downloads/week`,
        })),
      },
      {
        heading: "Categories",
        links: data.categories.map((category) => ({
          label: category.name,
          path: `/best/${category.slug}`,
          description: formatCount(category.packageCount, "package"),
        })),
      },
    ],
  });

  return markdownResponse(markdown);
};

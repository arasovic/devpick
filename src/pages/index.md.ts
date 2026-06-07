import type { APIRoute } from "astro";
import { getHomePageData } from "../lib/queries";
import { renderHubMarkdown } from "../lib/markdown/hub";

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
          description: `${comparison.totalDownloads} downloads/week`,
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
          description: `${category.packageCount} packages`,
        })),
      },
    ],
  });

  return markdownResponse(markdown);
};

function markdownResponse(markdown: string): Response {
  return new Response(markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}

import type { APIRoute } from "astro";
import { renderHubMarkdown } from "../lib/markdown/hub";
import { getHomePageData } from "../lib/queries";

export const GET: APIRoute = async () => {
  const data = await getHomePageData();
  const markdown = renderHubMarkdown({
    title: "About devpick",
    intro: `devpick compares ${data.stats.packageCount} npm packages through ${data.stats.comparisonCount} comparisons across ${data.stats.categoryCount} categories.`,
    sourcePath: "/about",
    sections: [
      {
        heading: "Data sources",
        rows: [
          "npm Registry: downloads, versions, dates, license, and package metadata",
          "GitHub REST API: stars, forks, issues, repository status, and activity",
          "Local esbuild measurements: bundle size and dependency counts",
          "Build-time generated verdicts grounded in collected metrics",
        ],
      },
      {
        heading: "Methodology",
        body: "All data is collected through the nightly pipeline. Pages are generated statically and are designed for developers comparing npm packages.",
      },
      {
        heading: "Indexes",
        links: [
          { label: "All comparisons", path: "/comparisons" },
          { label: "All packages", path: "/packages" },
          { label: "All categories", path: "/best" },
        ],
      },
    ],
  });

  return new Response(markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

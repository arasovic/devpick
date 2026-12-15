import type { APIRoute } from "astro";
import { markdownResponse, renderHubMarkdown } from "../lib/markdown/hub";
import { formatCount } from "../lib/format";
import { getAllCategoriesWithData } from "../lib/queries";

export const GET: APIRoute = async () => {
  const categories = await getAllCategoriesWithData();
  const markdown = renderHubMarkdown({
    title: "All Categories",
    intro: `${categories.length} curated npm package categories with package counts, comparison counts, and weekly download signals.`,
    sourcePath: "/best",
    sections: [
      {
        heading: "Categories",
        links: categories
          .map((category) => ({
            label: category.name,
            path: `/best/${category.slug}`,
            description: `${formatCount(category.packages.length, "package")}, ${formatCount(category.comparisons.length, "comparison")}`,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
    ],
  });

  return markdownResponse(markdown);
};

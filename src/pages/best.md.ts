import type { APIRoute } from "astro";
import { renderHubMarkdown } from "../lib/markdown/hub";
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
            description: `${category.packages.length} packages, ${category.comparisons.length} comparisons`,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
    ],
  });

  return new Response(markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

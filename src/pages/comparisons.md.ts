import type { APIRoute } from "astro";
import { renderHubMarkdown } from "../lib/markdown/hub";
import { getAllCategoriesWithData } from "../lib/queries";

export const GET: APIRoute = async () => {
  const categories = await getAllCategoriesWithData();
  const categoriesWithComparisons = categories
    .filter((category) => category.comparisons.length > 0)
    .sort((a, b) => b.comparisons.length - a.comparisons.length);
  const totalComparisons = new Set(
    categoriesWithComparisons.flatMap((category) =>
      category.comparisons.map((comparison) => comparison.slug)
    )
  ).size;

  const markdown = renderHubMarkdown({
    title: "All Comparisons",
    intro: `${totalComparisons} side-by-side npm package comparisons across ${categoriesWithComparisons.length} categories.`,
    sourcePath: "/comparisons",
    sections: categoriesWithComparisons.map((category) => ({
      heading: category.name,
      links: category.comparisons.map((comparison) => ({
        label: `${comparison.packageAName} vs ${comparison.packageBName}`,
        path: `/${comparison.slug}`,
        description: `${comparison.totalDownloads} downloads/week`,
      })),
    })),
  });

  return new Response(markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

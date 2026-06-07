import type { APIRoute } from "astro";
import { renderHubMarkdown } from "../lib/markdown/hub";
import { getAllCategoriesWithData } from "../lib/queries";

export const GET: APIRoute = async () => {
  const categories = await getAllCategoriesWithData();
  const categoriesWithPackages = categories
    .filter((category) => category.packages.length > 0)
    .sort((a, b) => b.packages.length - a.packages.length);
  const packageNames = new Set(
    categoriesWithPackages.flatMap((category) => category.packages.map((pkg) => pkg.name))
  );

  const markdown = renderHubMarkdown({
    title: "All Packages",
    intro: `${packageNames.size} npm packages across ${categoriesWithPackages.length} categories with weekly downloads, bundle size, GitHub stars, and package insights.`,
    sourcePath: "/packages",
    sections: categoriesWithPackages.map((category) => ({
      heading: category.name,
      links: [...category.packages]
        .sort((a, b) => (b.weeklyDownloads ?? 0) - (a.weeklyDownloads ?? 0))
        .map((pkg) => ({
          label: pkg.name,
          path: `/pkg/${pkg.name}`,
          description:
            pkg.weeklyDownloads == null
              ? "downloads unknown"
              : `${pkg.weeklyDownloads} downloads/week`,
        })),
    })),
  });

  return new Response(markdown, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

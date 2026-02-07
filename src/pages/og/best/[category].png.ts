import type { APIRoute, GetStaticPaths } from "astro";
import { getAllCategoriesWithData } from "../../../lib/queries";
import { renderOgImage, ogResponse } from "../../../lib/og";
import { categoryOg } from "../../../lib/og-templates";
import type { CategoryPageData } from "../../../lib/types";

export const getStaticPaths: GetStaticPaths = async () => {
  const categories = await getAllCategoriesWithData();
  return categories.map((cat) => ({
    params: { category: cat.slug },
    props: { category: cat },
  }));
};

export const GET: APIRoute = async ({ props }) => {
  const { category } = props as { category: CategoryPageData };
  const sorted = [...category.packages].sort((a, b) => (b.weeklyDownloads ?? 0) - (a.weeklyDownloads ?? 0));
  const topNames = sorted.slice(0, 4).map((p) => p.name);
  const png = await renderOgImage(
    categoryOg({
      name: category.name,
      packageCount: category.packages.length,
      topPackageNames: topNames,
    }),
  );
  return ogResponse(png);
};

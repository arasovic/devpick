import type { APIRoute, GetStaticPaths } from "astro";
import { renderCategoryMarkdown } from "../../lib/markdown/category";
import { getAllCategoriesWithData } from "../../lib/queries";
import type { CategoryPageData } from "../../lib/types";

export const getStaticPaths: GetStaticPaths = async () => {
  const categories = await getAllCategoriesWithData();
  return categories.map((category) => ({
    params: { category: category.slug },
    props: { category },
  }));
};

export const GET: APIRoute = ({ props }) => {
  return new Response(renderCategoryMarkdown(props.category as CategoryPageData), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

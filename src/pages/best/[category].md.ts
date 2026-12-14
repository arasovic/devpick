import type { APIRoute, GetStaticPaths } from "astro";
import { markdownResponse } from "../../lib/markdown/hub";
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
  return markdownResponse(renderCategoryMarkdown(props.category as CategoryPageData));
};

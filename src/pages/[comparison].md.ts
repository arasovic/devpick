import type { APIRoute, GetStaticPaths } from "astro";
import { renderComparisonMarkdown } from "../lib/markdown/comparison";
import { getAllComparisonsWithData } from "../lib/queries";
import type { ComparisonPageData } from "../lib/types";

export const getStaticPaths: GetStaticPaths = async () => {
  const comparisons = await getAllComparisonsWithData();
  return comparisons.map((comparison) => ({
    params: { comparison: comparison.slug },
    props: { comparison },
  }));
};

export const GET: APIRoute = ({ props }) => {
  return new Response(renderComparisonMarkdown(props.comparison as ComparisonPageData), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

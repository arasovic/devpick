import type { APIRoute, GetStaticPaths } from "astro";
import { markdownResponse } from "../lib/markdown/hub";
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
  return markdownResponse(renderComparisonMarkdown(props.comparison as ComparisonPageData));
};

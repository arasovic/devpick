import type { APIRoute, GetStaticPaths } from "astro";
import { renderPackageMarkdown } from "../../lib/markdown/package";
import { getAllPackagesWithData } from "../../lib/queries";
import type { PackagePageData } from "../../lib/types";

export const getStaticPaths: GetStaticPaths = async () => {
  const packages = await getAllPackagesWithData();
  return packages.map((pkg) => ({
    params: { name: pkg.name },
    props: { pkg },
  }));
};

export const GET: APIRoute = ({ props }) => {
  return new Response(renderPackageMarkdown(props.pkg as PackagePageData), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
};

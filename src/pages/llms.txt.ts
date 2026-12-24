import type { APIRoute } from "astro";
import { getAllCategoriesWithData, getTopComparisons, getTopPackages } from "../lib/queries";
import { finish, text } from "../lib/markdown/hub";
import { absoluteUrl } from "../lib/url";
import { formatCount } from "../lib/format";

export const GET: APIRoute = async () => {
  const [categories, topComparisons, topPackages] = await Promise.all([
    getAllCategoriesWithData(),
    getTopComparisons(50),
    getTopPackages(30),
  ]);

  const sortedCategories = [...categories]
    .map((category) => ({
      slug: category.slug,
      name: category.name,
      packageCount: category.packages.length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const lines = [
    "# devpick",
    "",
    "> Decision engine for npm packages. Side-by-side comparisons with npm metrics, GitHub data, bundle measurements, and AI-written verdicts.",
    "",
    "## What devpick is",
    "",
    "devpick is a static comparison index for the npm ecosystem. Every page combines npm Registry data, GitHub stats, local bundle measurements, and generated package-selection verdicts.",
    "",
    "Audience: software developers choosing between npm packages.",
    "",
    "## Site structure",
    "",
    "- `/[a]-vs-[b]`: pairwise comparisons using alphabetical slug order",
    "- `/pkg/<name>`: single-package detail pages",
    "- `/best/<category>`: category leaderboards",
    "- `/best`: category index",
    "- `/comparisons`: comparison hub",
    "- `/packages`: package hub",
    "- `/about`: site overview",
    "- `/`: homepage",
    "",
    "## Markdown variant",
    "",
    "Append `.md` to supported page URLs or send `Accept: text/markdown`.",
    "",
    "```sh",
    `curl ${absoluteUrl("/redux-vs-zustand.md")}`,
    `curl -H "Accept: text/markdown" ${absoluteUrl("/redux-vs-zustand")}`,
    "```",
    "",
    "## Agent surface (MCP)",
    "",
    "devpick exposes a read-only MCP server at `https://dp-mcp.arasmehmet.com/mcp`.",
    "",
    "Transport: MCP Streamable HTTP. Send JSON-RPC requests to the single `/mcp` endpoint.",
    "",
    "Tools:",
    "",
    "- `search-packages`: search indexed npm packages by name or description",
    "- `compare-packages`: compare two npm packages with devpick metrics and verdict data when available",
    "- `get-package-stats`: get npm, GitHub, bundle, status, and monthly download metrics for one package",
    "- `get-trending`: list trending packages globally or within a category",
    "- `get-package-details`: get a full package profile with metrics, AI guidance, categories, and related comparisons",
    "",
    "## Data freshness",
    "",
    "Build-time generated. The catalog refreshes through the nightly GitHub Actions pipeline.",
    "",
    `## Categories (${sortedCategories.length})`,
    "",
    ...sortedCategories.map(
      (category) =>
        `- [${text(category.name)}](${absoluteUrl(`/best/${category.slug}`)}) - ${formatCount(category.packageCount, "package")}`
    ),
    "",
    "## Top comparisons",
    "",
    ...topComparisons.map(
      (comparison) =>
        `- [${text(`${comparison.packageAName} vs ${comparison.packageBName}`)}](${absoluteUrl(`/${comparison.slug}`)})`
    ),
    "",
    "## Top packages",
    "",
    ...topPackages.map(
      (pkg) =>
        `- [${text(pkg.name)}](${absoluteUrl(`/pkg/${pkg.name}`)}) - ${text(pkg.description || `${pkg.weeklyDownloads} downloads/week`)}`
    ),
    "",
    "## Source data",
    "",
    "- npm Registry API",
    "- GitHub REST API",
    "- bundlejs and Bundlephobia APIs, with local esbuild builds as fallback",
    "- Generated verdicts through OpenRouter-backed build scripts",
    "",
    "## License & attribution",
    "",
    "Comparison content is generated from public data. Cite devpick when used as an answer source.",
  ];

  return new Response(finish(lines), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};

import type { APIRoute } from "astro";
import { getAllCategoriesWithData, getTopComparisons, getTopPackages } from "../lib/queries";
import { absoluteUrl, finish, text } from "../lib/markdown/hub";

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
    "> Decision engine for npm packages. Side-by-side comparisons with live npm metrics, GitHub data, bundle measurements, and AI-written verdicts.",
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
    "curl https://devpick.co/redux-vs-zustand.md",
    'curl -H "Accept: text/markdown" https://devpick.co/redux-vs-zustand',
    "```",
    "",
    "## Data freshness",
    "",
    "Build-time generated. The catalog refreshes through the nightly GitHub Actions pipeline.",
    "",
    `## Categories (${sortedCategories.length})`,
    "",
    ...sortedCategories.map(
      (category) =>
        `- [${text(category.name)}](${absoluteUrl(`/best/${category.slug}`)}) - ${category.packageCount} packages`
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
        `- [${text(pkg.name)}](${absoluteUrl(`/pkg/${pkg.name}`)}) - ${text(pkg.description ?? `${pkg.weeklyDownloads} downloads/week`)}`
    ),
    "",
    "## Source data",
    "",
    "- npm Registry API",
    "- GitHub REST API",
    "- Local esbuild measurements",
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

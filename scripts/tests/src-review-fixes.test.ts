import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatBundleSizeValue, formatCount, formatNumber, safeJsonLd } from "../../src/lib/format";
import { renderCategoryMarkdown } from "../../src/lib/markdown/category";
import { renderComparisonMarkdown } from "../../src/lib/markdown/comparison";
import { renderPackageMarkdown } from "../../src/lib/markdown/package";
import type { PackageWithStats } from "../../src/lib/types";
import { isSameExternalPage } from "../../src/lib/url";

function makePackage(overrides: Partial<PackageWithStats> = {}): PackageWithStats {
  return {
    id: 1,
    name: "alpha",
    displayName: null,
    description: "Alpha package.",
    latestVersion: "1.0.0",
    license: "MIT",
    homepage: null,
    repositoryUrl: null,
    unpackedSize: 50_000,
    dependencyCount: null,
    deprecated: null,
    firstPublished: null,
    lastPublished: null,
    github: null,
    bundle: null,
    ai: null,
    categories: [],
    weeklyDownloads: 1_000,
    ...overrides,
  };
}

assert.equal(formatNumber(999_949_999), "999.9M");
assert.equal(formatNumber(999_950_000), "1.0B");
assert.equal(formatNumber(2_181_265_330), "2.2B");

assert.equal(formatCount(1, "package"), "1 package");
assert.equal(formatCount(0, "package"), "0 packages");
assert.equal(formatCount(2, "comparison"), "2 comparisons");

const breakout = safeJsonLd({ description: "<!--<script></script>" });
assert.ok(!breakout.includes("<"));
assert.deepEqual(JSON.parse(breakout), { description: "<!--<script></script>" });

assert.equal(formatBundleSizeValue({ label: "Gzip Size", value: "12.0 kB" }), "12.0 kB");
assert.equal(
  formatBundleSizeValue({ label: "Install Size", value: "466.0 MB" }),
  "466.0 MB (Install Size)"
);
assert.equal(formatBundleSizeValue(null), null);

assert.equal(
  isSameExternalPage("https://github.com/owner/repo#readme", "https://github.com/owner/repo"),
  true
);
assert.equal(
  isSameExternalPage("https://github.com/owner/repo/", "https://github.com/owner/repo"),
  true
);
assert.equal(isSameExternalPage("https://owner.dev/", "https://github.com/owner/repo"), false);
assert.equal(isSameExternalPage("https://owner.dev/", null), false);

const installSized = makePackage({
  name: "beta",
  dependencyCount: 0,
  bundle: {
    minSizeBytes: null,
    gzipSizeBytes: null,
    installSizeBytes: 466_000_000,
    source: null,
  },
  ai: { summary: "Beta summary.", whenToUse: "- Large apps\n- Teams", whenNotToUse: null },
  categories: [{ slug: "orm", name: "ORM" }],
});
const publishSized = makePackage({
  description: "",
  ai: { summary: "Alpha summary.", whenToUse: null, whenNotToUse: null },
  categories: [{ slug: "orm", name: "ORM" }],
});

const comparisonMarkdown = renderComparisonMarkdown({
  slug: "alpha-vs-beta",
  verdictText: "Pick alpha.",
  criteria: { API: { a: "Small", b: "Large" } },
  packageA: publishSized,
  packageB: installSized,
  generatedAt: null,
  createdAt: null,
});
assert.match(comparisonMarkdown, /\*\*beta\*\*:\n\n- Large apps\n- Teams/);
assert.match(comparisonMarkdown, /\*\*alpha\*\*: Alpha summary\./);
assert.match(
  comparisonMarkdown,
  /\| Criterion \| alpha \| beta \|\n\|---\|---\|---\|\n\| API \| Small \| Large \|\n/
);
assert.match(
  comparisonMarkdown,
  /\| Bundle size \| 50\.0 kB \(Publish Size\) \| 466\.0 MB \(Install Size\) \|/
);

const packageMarkdown = renderPackageMarkdown({ ...publishSized, relatedComparisons: [] });
assert.match(packageMarkdown, /^> Alpha summary\.$/m);
assert.doesNotMatch(packageMarkdown, /Unpacked size/);
assert.match(packageMarkdown, /\| Dependencies \| Unknown \|/);
const installSizedMarkdown = renderPackageMarkdown({ ...installSized, relatedComparisons: [] });
assert.match(installSizedMarkdown, /\| Unpacked size \| 50\.0 kB \|/);
assert.match(installSizedMarkdown, /\| Dependencies \| 0 \|/);

assert.match(
  renderCategoryMarkdown({
    slug: "orm",
    name: "ORM",
    description: null,
    packages: [installSized],
    comparisons: [],
  }),
  /\| 466\.0 MB \(Install Size\) \|/
);

const queries = readFileSync("src/lib/queries.ts", "utf8");
assert.match(
  queries,
  /const getCachedCategories = once\(async \(\) => \{[\s\S]*?usedCategoryIds\.has\(cat\.id\)/
);
assert.match(queries, /comparisonCount: allComparisons\.filter\(isPairedComparison\)\.length/);
assert.match(queries, /for \(const comp of allComparisons\.filter\(isPairedComparison\)\)/);
const buildData = readFileSync("src/lib/build-data.ts", "utf8");
assert.match(buildData, /\.where\(weeklyDownloadsWindow\)/);
assert.doesNotMatch(buildData, /current_date - 7/);
assert.match(buildData, /data\.comparisons\.sort\(\(a, b\) => compareText\(a\.slug, b\.slug\)\)/);

const comparisonPage = readFileSync("src/pages/[comparison].astro", "utf8");
assert.match(comparisonPage, /COMPARISON\{sharedCategory \?/);
assert.doesNotMatch(comparisonPage, /pkgA\.categories\?\.\[0\]/);
assert.match(
  comparisonPage,
  /\{row\.winner === side && <span class="sr-only"> \(better\)<\/span>\}/
);

const packagePage = readFileSync("src/pages/pkg/[...name].astro", "utf8");
assert.match(packagePage, /!isSameExternalPage\(safeHomepageUrl, safeRepositoryUrl\)/);
assert.doesNotMatch(packagePage, /downloadUrl|softwareVersion/);
assert.match(packagePage, /jsonLdObj\.version = pkg\.latestVersion/);

for (const hub of [
  "src/pages/packages.astro",
  "src/pages/comparisons.astro",
  "src/pages/best/index.astro",
]) {
  const source = readFileSync(hub, "utf8");
  assert.match(source, /mainEntity: \{ "@type": "ItemList", numberOfItems: /, hub);
  assert.doesNotMatch(source, /^\s+numberOfItems:/m, hub);
}

const categoryPage = readFileSync("src/pages/best/[category].astro", "utf8");
assert.match(categoryPage, /formatCount\(sortedPackages\.length, "package"\)/);
assert.match(categoryPage, /stat2=\{formatBundleSizeValue\(/);

for (const page of [
  "src/pages/[comparison].astro",
  "src/pages/pkg/[...name].astro",
  "src/pages/best/[category].astro",
  "src/pages/best/index.astro",
  "src/pages/packages.astro",
  "src/pages/comparisons.astro",
  "src/pages/about.astro",
]) {
  const breadcrumb = readFileSync(page, "utf8").match(
    /<nav aria-label="Breadcrumb"[\s\S]*?<\/nav>/
  )?.[0];
  assert.ok(breadcrumb, page);
  assert.doesNotMatch(breadcrumb, /<span class="mx-1\.5[^"]*">\//, page);
  assert.equal(breadcrumb.match(/aria-current="page"/g)?.length, 1, page);
}

const baseLayout = readFileSync("src/layouts/Base.astro", "utf8");
assert.doesNotMatch(baseLayout, /canonicalUrl/);
assert.match(baseLayout, /\{footerCategories\.length > 0 && <span class="opacity-30">·<\/span>\}/);

const statusBadge = readFileSync("src/components/primitives/StatusBadge.astro", "utf8");
assert.match(statusBadge, /<span aria-hidden="true">★ <\/span>/);

const llms = readFileSync("src/pages/llms.txt.ts", "utf8");
assert.match(llms, /formatCount\(category\.packageCount, "package"\)/);
assert.match(llms, /text\(pkg\.description \|\| `\$\{pkg\.weeklyDownloads\} downloads\/week`\)/);
assert.doesNotMatch(llms, /live npm metrics/);
assert.match(
  readFileSync("src/pages/best.md.ts", "utf8"),
  /formatCount\(category\.packages\.length, "package"\)\}, \$\{formatCount\(category\.comparisons\.length, "comparison"\)/
);
assert.match(
  readFileSync("src/pages/index.md.ts", "utf8"),
  /description: formatCount\(category\.packageCount, "package"\)/
);

const homePage = readFileSync("src/pages/index.astro", "utf8");
assert.match(homePage, /\{formatCount\(cat\.packageCount, "package"\)\}/);
assert.doesNotMatch(homePage, /\{cat\.packageCount\} packages/);

assert.match(comparisonPage, /relatedComparisons: findRelatedComparisons\(comp\)/);

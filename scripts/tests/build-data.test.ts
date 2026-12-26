import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableColumns } from "drizzle-orm";

const createdAt = "2026-01-02T03:04:05.000Z";
const comparison = (id: number, slug: string, packageAId: number, packageBId: number | null) => ({
  id,
  slug,
  packageAId,
  packageBId,
  createdAt,
});
const directory = mkdtempSync(join(tmpdir(), "devpick-sample-"));
const samplePath = join(directory, "sample.json");
writeFileSync(
  samplePath,
  JSON.stringify({
    packages: [
      { id: 3, name: "zeta" },
      { id: 1, name: "alpha" },
      { id: 2, name: "beta" },
    ],
    githubStats: [],
    bundleStats: [],
    packageAiContent: [],
    categories: [
      { id: 1, slug: "zebra", name: "Zebra" },
      { id: 2, slug: "apple", name: "Apple" },
      { id: 3, slug: "unused", name: "Unused" },
    ],
    packageCategories: [
      { packageId: 1, categoryId: 2 },
      { packageId: 2, categoryId: 2 },
      { packageId: 1, categoryId: 1 },
    ],
    comparisons: [
      comparison(1, "beta-vs-zeta", 2, 3),
      comparison(2, "alpha-vs-gone", 1, null),
      comparison(3, "alpha-vs-beta", 1, 2),
    ],
    weeklyDownloads: [{ packageId: 1, total: 5 }],
    monthlyDownloads: [
      { packageId: 1, month: "2026-02-01", downloads: 2 },
      { packageId: 1, month: "2020-01-01", downloads: 1 },
    ],
  })
);
process.env.SAMPLE_DATA = samplePath;
delete process.env.DATABASE_URL;

try {
  const { buildTables } = await import("../../src/lib/build-data");
  const queries = await import("../../src/lib/queries");

  const home = await queries.getHomePageData();
  assert.deepEqual(home.stats, { packageCount: 3, comparisonCount: 2, categoryCount: 2 });
  assert.deepEqual(
    home.categories.map(({ slug, packageCount }) => [slug, packageCount]),
    [
      ["apple", 2],
      ["zebra", 1],
    ]
  );

  const categories = await queries.getAllCategoriesWithData();
  assert.deepEqual(
    categories.map(({ slug }) => slug),
    ["apple", "zebra"]
  );

  const packages = await queries.getAllPackagesWithData();
  assert.deepEqual(
    packages.map(({ name }) => name),
    ["alpha", "beta", "zeta"]
  );
  assert.deepEqual(
    packages[0].categories.map(({ slug }) => slug),
    ["zebra", "apple"]
  );
  assert.equal(packages[0].weeklyDownloads, 5);
  assert.equal(packages[1].weeklyDownloads, null);
  assert.equal(packages[0].github, null);

  const comparisons = await queries.getAllComparisonsWithData();
  assert.deepEqual(
    comparisons.map(({ slug }) => slug),
    ["alpha-vs-beta", "beta-vs-zeta"]
  );
  assert.equal(comparisons[0].createdAt, createdAt);

  const search = await queries.getSearchIndexData();
  assert.deepEqual(
    search.map(({ url }) => url),
    [
      "/pkg/alpha",
      "/pkg/beta",
      "/pkg/zeta",
      "/best/apple",
      "/best/zebra",
      "/alpha-vs-beta",
      "/beta-vs-zeta",
    ]
  );

  assert.deepEqual((await queries.getCachedMonthlyDownloads()).get(1), [
    { month: "2020-01-01", downloads: 1 },
    { month: "2026-02-01", downloads: 2 },
  ]);

  const sample = JSON.parse(readFileSync("data/sample-data.json", "utf8"));
  assert.deepEqual(
    Object.keys(sample).sort(),
    [...Object.keys(buildTables), "weeklyDownloads"].sort()
  );
  for (const [name, table] of Object.entries(buildTables)) {
    const columns = Object.keys(getTableColumns(table)).sort();
    assert.ok(sample[name].length > 0, name);
    for (const row of sample[name]) assert.deepEqual(Object.keys(row).sort(), columns, name);
  }
  const quill = sample.packages.find(({ name }: { name: string }) => name === "quill");
  for (const name of ["githubStats", "bundleStats", "packageAiContent"]) {
    assert.ok(
      !sample[name].some(({ packageId }: { packageId: number }) => packageId === quill.id),
      name
    );
  }
} finally {
  rmSync(directory, { recursive: true });
}

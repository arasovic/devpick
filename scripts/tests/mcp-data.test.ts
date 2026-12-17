import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../../src/lib/schema";
import {
  createNeonMcpDataSource,
  rankTrending,
  toPackageSummary,
  type PackageSummaryRow,
} from "../../workers/mcp/src/data";
import type { McpPackageSummary } from "../../workers/mcp/src/data-source";
import type { McpDb } from "../../workers/mcp/src/db";
import { makeComparisonSlug } from "../../workers/mcp/src/package-slug";

function summaryRow(overrides: Partial<PackageSummaryRow>): PackageSummaryRow {
  return {
    id: 1,
    name: "redux",
    displayName: null,
    description: null,
    latestVersion: "5.0.1",
    unpackedSize: null,
    deprecated: null,
    firstPublished: null,
    lastPublished: null,
    githubStars: null,
    githubLastPush: null,
    archived: null,
    bundleGzipBytes: null,
    bundleRawBytes: null,
    installSizeBytes: null,
    weeklyDownloads: null,
    ...overrides,
  };
}

const measured = toPackageSummary(
  summaryRow({
    bundleGzipBytes: 12_000,
    bundleRawBytes: 46_000,
    installSizeBytes: 90_000,
    unpackedSize: 150_000,
    weeklyDownloads: 5_000_000,
  })
);
assert.equal(measured.bundleRawBytes, 46_000);
assert.deepEqual(measured.size, { label: "Gzip Size", value: "12.0 kB", bytes: 12_000 });
assert.equal(measured.weeklyDownloads, 5_000_000);

const installOnly = toPackageSummary(
  summaryRow({ installSizeBytes: 90_000, unpackedSize: 150_000 })
);
assert.equal(installOnly.bundleRawBytes, null);
assert.equal(installOnly.size?.label, "Install Size");
assert.equal(installOnly.size?.bytes, 90_000);

const publishOnly = toPackageSummary(summaryRow({ unpackedSize: 150_000 }));
assert.equal(publishOnly.bundleRawBytes, null);
assert.equal(publishOnly.size?.label, "Publish Size");
assert.equal(toPackageSummary(summaryRow({})).size, null);
assert.equal(toPackageSummary(summaryRow({})).weeklyDownloads, 0);
assert.equal(
  toPackageSummary(summaryRow({ weeklyDownloads: "2500000000" as unknown as number }))
    .weeklyDownloads,
  2_500_000_000
);

assert.equal(toPackageSummary(summaryRow({ deprecated: "use x" })).status, "deprecated");
assert.equal(toPackageSummary(summaryRow({ archived: true })).status, "deprecated");
assert.equal(
  toPackageSummary(summaryRow({ lastPublished: new Date("2020-01-01T00:00:00Z") })).status,
  "stale"
);

for (const name of ["redux", "@tanstack/react-query", "lodash.merge"]) {
  const summary = toPackageSummary(summaryRow({ name }));
  assert.equal(summary.slug, name);
  assert.equal(summary.slug, name);
  assert.equal(summary.url, `https://dp.arasmehmet.com/pkg/${name}`);
}

for (const [packageA, packageB, slug] of [
  ["redux", "zustand", "redux-vs-zustand"],
  ["jest", "vitest", "jest-vs-vitest"],
  ["@tanstack/react-query", "swr", "swr-vs-tanstack-react-query"],
]) {
  assert.equal(makeComparisonSlug(packageA, packageB), slug);
  assert.equal(makeComparisonSlug(packageB, packageA), slug);
}

function trendingPackage(
  name: string,
  weeklyDownloads: number,
  githubStars: number | null,
  status: McpPackageSummary["status"] = "active"
): McpPackageSummary {
  return { ...toPackageSummary(summaryRow({ name })), weeklyDownloads, githubStars, status };
}

const trending = rankTrending(
  [
    trendingPackage("small", 1_000, 100),
    trendingPackage("old", 90_000_000, 90_000, "deprecated"),
    trendingPackage("huge", 50_000_000, null),
    trendingPackage("starred", 40_000_000, 80_000),
    trendingPackage("twin-b", 10_000, 1_000),
    trendingPackage("twin-a", 10_000, 1_000),
  ],
  10
);
assert.deepEqual(
  trending.map((pkg) => pkg.name),
  ["starred", "huge", "twin-a", "twin-b", "small"]
);
assert.deepEqual(
  rankTrending(trending, 2).map((pkg) => pkg.name),
  ["starred", "huge"]
);
assert.deepEqual(rankTrending([], 5), []);
assert.deepEqual(
  rankTrending([trendingPackage("zero", 0, null)], 5).map((pkg) => pkg.name),
  ["zero"]
);

function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const queries: { query: string; params: unknown[] }[] = [];
  const client = async (query: string, params: unknown[]) => {
    queries.push({ query, params });
    const from = query.indexOf(" from ");
    const table = /^ "([^"]+)"/.exec(query.slice(from + " from".length))?.[1] ?? "";
    const columns = query
      .slice("select ".length, from)
      .split(", ")
      .map((item) => /"([^"]+)"$/.exec(item)?.[1] ?? item);
    return {
      rows: (tables[table] ?? []).map((row) => columns.map((column) => row[column] ?? null)),
    };
  };
  return { db: drizzle(client as never, { schema }) as unknown as McpDb, queries };
}

function packageTableRow(id: number, name: string, weeklyDownloads: string) {
  return { id, name, latest_version: "1.0.0", weekly_downloads: weeklyDownloads };
}

const search = fakeDb({ packages: [packageTableRow(1, "redux", "2500000000")] });
const searchResults = await createNeonMcpDataSource(search.db).searchPackages({
  query: "50%_off\\",
  limit: 5,
});
assert.equal(searchResults[0].weeklyDownloads, 2_500_000_000);
assert.deepEqual(search.queries[0].params, ["%50\\%\\_off\\\\%", "%50\\%\\_off\\\\%", 5]);
assert.match(search.queries[0].query, /as bigint/);
assert.match(
  search.queries[0].query,
  /"daily_downloads"\."day" > \(select max\("daily_downloads"\."day"\) from "daily_downloads"\) - 7/
);

const tanstack = packageTableRow(10, "@tanstack/react-query", "100");
const swr = packageTableRow(20, "swr", "50");
const compare = fakeDb({
  packages: [swr, tanstack],
  comparisons: [
    {
      id: 1,
      package_a_id: 10,
      package_b_id: 20,
      slug: "swr-vs-tanstack-react-query",
      verdict_text: "Verdict",
      comparison_data: { criteria: { caching: { a: "Query", b: "SWR", winner: "a" } } },
    },
  ],
});
const comparison = await createNeonMcpDataSource(compare.db).comparePackages({
  packageA: "swr",
  packageB: "@tanstack/react-query",
});
assert.equal(comparison.comparisonAvailable, true);
assert.equal(comparison.slug, "swr-vs-tanstack-react-query");
assert.equal(comparison.packageA.name, "@tanstack/react-query");
assert.equal(comparison.packageB.name, "swr");
assert.equal(comparison.criteria?.caching.winner, "a");

const details = fakeDb({ packages: [packageTableRow(1, "redux", "10")] });
const profile = await createNeonMcpDataSource(details.db).getPackageDetails({ name: "redux" });
assert.equal(profile.name, "redux");
assert.equal(profile.ai, null);
assert.equal(details.queries.filter(({ query }) => query.includes(' from "packages"')).length, 1);
assert.ok(
  details.queries.some(({ query }) =>
    query.includes('order by "package_categories"."category_id" asc')
  )
);
assert.ok(
  details.queries.some(({ query }) =>
    query.includes(`"monthly_downloads"."month" < date_trunc('month', current_date)::date`)
  )
);

const failing = drizzle(
  (async () => {
    throw new Error("connection reset");
  }) as never,
  { schema }
) as unknown as McpDb;
const originalConsoleError = console.error;
console.error = () => {};
try {
  await assert.rejects(
    () => createNeonMcpDataSource(failing).searchPackages({ query: "redux", limit: 5 }),
    (error: Error) =>
      error.message === "devpick database query failed" && !/select|params/i.test(error.message)
  );
} finally {
  console.error = originalConsoleError;
}
await assert.rejects(
  () => createNeonMcpDataSource(fakeDb({}).db).getPackageStats({ name: "missing" }),
  /Package not found: missing/
);

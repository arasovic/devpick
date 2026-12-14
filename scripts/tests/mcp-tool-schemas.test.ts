import assert from "node:assert/strict";
import {
  comparePackagesInputSchema,
  getPackageDetailsInputSchema,
  getPackageStatsInputSchema,
  getTrendingInputSchema,
  searchPackagesInputSchema,
} from "../../workers/mcp/src/schemas";
import { toolDefinitions, toolNames } from "../../workers/mcp/src/tool-definitions";

const expectedNames = [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
];

assert.deepEqual(toolNames, expectedNames);
assert.deepEqual(
  toolDefinitions.map((tool) => tool.name),
  expectedNames
);

const searchDefault = searchPackagesInputSchema.parse({ query: "redux" });
assert.equal(searchDefault.query, "redux");
assert.equal(searchDefault.limit, 10);
assert.equal(searchPackagesInputSchema.parse({ query: "redux", limit: 1 }).limit, 1);
assert.equal(searchPackagesInputSchema.parse({ query: "redux", limit: 50 }).limit, 50);
assert.throws(() => searchPackagesInputSchema.parse({ query: "redux", limit: 0 }));
assert.throws(() => searchPackagesInputSchema.parse({ query: "redux", limit: 51 }));
assert.throws(() => searchPackagesInputSchema.parse({ limit: 10 }));

const comparison = comparePackagesInputSchema.parse({ packageA: "zustand", packageB: "redux" });
assert.equal(comparison.packageA, "zustand");
assert.equal(comparison.packageB, "redux");
assert.throws(() => comparePackagesInputSchema.parse({ packageA: "redux" }));
assert.throws(() => comparePackagesInputSchema.parse({ packageB: "zustand" }));
assert.throws(() => comparePackagesInputSchema.parse({ packageA: "redux", packageB: " redux " }));

assert.equal(getPackageStatsInputSchema.parse({ name: "axios" }).name, "axios");
assert.throws(() => getPackageStatsInputSchema.parse({}));

const trendingDefault = getTrendingInputSchema.parse({});
assert.equal(trendingDefault.category, undefined);
assert.equal(trendingDefault.limit, 10);
assert.equal(getTrendingInputSchema.parse({ category: "testing", limit: 1 }).limit, 1);
assert.equal(getTrendingInputSchema.parse({ category: "testing", limit: 30 }).limit, 30);
assert.throws(() => getTrendingInputSchema.parse({ limit: 0 }));
assert.throws(() => getTrendingInputSchema.parse({ limit: 31 }));

assert.equal(getPackageDetailsInputSchema.parse({ name: "vitest" }).name, "vitest");
assert.throws(() => getPackageDetailsInputSchema.parse({}));

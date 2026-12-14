import assert from "node:assert/strict";
import { comparePackagesTool } from "../../workers/mcp/src/tools/compare-packages";
import { getPackageDetailsTool } from "../../workers/mcp/src/tools/get-package-details";
import { getPackageStatsTool } from "../../workers/mcp/src/tools/get-package-stats";
import { getTrendingTool } from "../../workers/mcp/src/tools/get-trending";
import { searchPackagesTool } from "../../workers/mcp/src/tools/search-packages";
import type {
  McpDataSource,
  McpPackageDetails,
  McpPackageStats,
  McpPackageSummary,
} from "../../workers/mcp/src/data-source";

const redux: McpPackageSummary = {
  name: "redux",
  displayName: null,
  slug: "redux",
  description: "Predictable state container",
  latestVersion: "5.0.1",
  weeklyDownloads: 5_000_000,
  githubStars: 61_000,
  bundleGzipBytes: 12000,
  bundleRawBytes: 46000,
  size: { label: "Gzip Size", value: "12.0 kB", bytes: 12000 },
  status: "active",
  url: "https://dp.arasmehmet.com/pkg/redux",
};

const zustand: McpPackageSummary = {
  name: "zustand",
  displayName: null,
  slug: "zustand",
  description: "Small state management",
  latestVersion: "5.0.0",
  weeklyDownloads: 3_000_000,
  githubStars: 49_000,
  bundleGzipBytes: 3100,
  bundleRawBytes: 11200,
  size: { label: "Gzip Size", value: "3.1 kB", bytes: 3100 },
  status: "active",
  url: "https://dp.arasmehmet.com/pkg/zustand",
};

const axios: McpPackageStats = {
  ...redux,
  name: "axios",
  slug: "axios",
  description: "Promise based HTTP client",
  latestVersion: "1.8.0",
  weeklyDownloads: 40_000_000,
  githubStars: 110_000,
  bundleGzipBytes: 14500,
  bundleRawBytes: 52000,
  size: { label: "Gzip Size", value: "14.5 kB", bytes: 14500 },
  firstPublished: "2014-08-18T00:00:00.000Z",
  lastPublished: "2026-05-01T00:00:00.000Z",
  githubLastPush: "2026-04-20T00:00:00.000Z",
  deprecated: null,
  archived: false,
  monthlyDownloads: [{ month: "2026-05-01", downloads: 160_000_000 }],
};

const vitestDetails: McpPackageDetails = {
  ...axios,
  name: "vitest",
  slug: "vitest",
  description: "Vite-native test framework",
  ai: {
    summary: "Use Vitest when your project already leans on Vite.",
    whenToUse: "Use it for Vite-native tests.",
    whenNotToUse: "Avoid it when Jest compatibility is mandatory.",
  },
  categories: [{ slug: "testing", name: "Testing" }],
  relatedComparisons: [
    {
      slug: "jest-vs-vitest",
      packageAName: "jest",
      packageBName: "vitest",
      url: "https://dp.arasmehmet.com/jest-vs-vitest",
    },
  ],
};

const calls: string[] = [];

const dataSource: McpDataSource = {
  async searchPackages(input) {
    calls.push(`search:${input.query}:${input.limit}`);
    return input.query === "red" ? [redux] : [];
  },
  async comparePackages(input) {
    calls.push(`compare:${input.packageA}:${input.packageB}`);
    if (input.packageA === "redux" && input.packageB === "zustand") {
      return {
        comparisonAvailable: true,
        slug: "redux-vs-zustand",
        url: "https://dp.arasmehmet.com/redux-vs-zustand",
        verdictText: "Redux is stricter; Zustand is smaller.",
        generatedAt: "2026-06-01T00:00:00.000Z",
        criteria: {
          ergonomics: { a: "More ceremony", b: "Less ceremony", winner: "b" },
        },
        packageA: redux,
        packageB: zustand,
      };
    }
    return {
      comparisonAvailable: false,
      slug: "redux-vs-unknown",
      url: null,
      verdictText: null,
      generatedAt: null,
      criteria: null,
      packageA: redux,
      packageB: { ...zustand, name: "unknown", slug: "unknown" },
    };
  },
  async getPackageStats(input) {
    calls.push(`stats:${input.name}`);
    if (input.name !== "axios") throw new Error(`Package not found: ${input.name}`);
    return axios;
  },
  async getTrending(input) {
    calls.push(`trending:${input.category ?? "global"}:${input.limit}`);
    return [zustand, redux].slice(0, input.limit);
  },
  async getPackageDetails(input) {
    calls.push(`details:${input.name}`);
    if (input.name !== "vitest") throw new Error(`Package not found: ${input.name}`);
    return vitestDetails;
  },
};

const search = readJson(await searchPackagesTool.handler({ query: "red", limit: 10 }, dataSource));
assert.deepEqual(
  search.packages.map((pkg: McpPackageSummary) => pkg.name),
  ["redux"]
);
assert.equal(search.count, 1);

const comparison = readJson(
  await comparePackagesTool.handler({ packageA: "zustand", packageB: "redux" }, dataSource)
);
assert.equal(comparison.comparisonAvailable, true);
assert.equal(comparison.slug, "redux-vs-zustand");
assert.equal(comparison.packageA.name, "redux");
assert.equal(comparison.packageB.name, "zustand");

const missingComparison = readJson(
  await comparePackagesTool.handler({ packageA: "redux", packageB: "unknown" }, dataSource)
);
assert.equal(missingComparison.comparisonAvailable, false);
assert.equal(missingComparison.verdictText, null);

const stats = readJson(await getPackageStatsTool.handler({ name: "axios" }, dataSource));
assert.equal(stats.name, "axios");
assert.equal(stats.monthlyDownloads[0].downloads, 160_000_000);
await assert.rejects(
  () => getPackageStatsTool.handler({ name: "missing" }, dataSource),
  /Package not found: missing/
);

const trending = readJson(
  await getTrendingTool.handler({ category: "state-management", limit: 1 }, dataSource)
);
assert.deepEqual(
  trending.packages.map((pkg: McpPackageSummary) => pkg.name),
  ["zustand"]
);
assert.equal(trending.category, "state-management");

const details = readJson(await getPackageDetailsTool.handler({ name: "vitest" }, dataSource));
assert.equal(details.ai.summary, "Use Vitest when your project already leans on Vite.");
assert.equal(details.categories[0].slug, "testing");
assert.equal(details.relatedComparisons[0].slug, "jest-vs-vitest");

assert.deepEqual(calls, [
  "search:red:10",
  "compare:redux:zustand",
  "compare:redux:unknown",
  "stats:axios",
  "stats:missing",
  "trending:state-management:1",
  "details:vitest",
]);

function readJson(result: unknown) {
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) throw new Error("Expected MCP content array");
  assert.equal(content.length, 1);
  const item = content[0] as { type?: unknown; text?: unknown };
  assert.equal(item.type, "text");
  if (typeof item.text !== "string") throw new Error("Expected MCP text content");
  return JSON.parse(item.text);
}

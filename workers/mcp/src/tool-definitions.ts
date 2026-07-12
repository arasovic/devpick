import {
  comparePackagesInputSchema,
  getPackageDetailsInputSchema,
  getPackageStatsInputSchema,
  getTrendingInputSchema,
  searchPackagesInputSchema,
} from "./schemas";

export const toolDefinitions = [
  {
    name: "search-packages",
    description: "Search npm packages indexed by devpick by name or description.",
    inputSchema: searchPackagesInputSchema,
  },
  {
    name: "compare-packages",
    description:
      "Compare two npm packages side-by-side with metrics and a devpick verdict when available.",
    inputSchema: comparePackagesInputSchema,
  },
  {
    name: "get-package-stats",
    description: "Get npm, GitHub, bundle, status, and monthly download metrics for a package.",
    inputSchema: getPackageStatsInputSchema,
  },
  {
    name: "get-trending",
    description: "List trending packages globally or within a devpick category.",
    inputSchema: getTrendingInputSchema,
  },
  {
    name: "get-package-details",
    description:
      "Get a full package profile with metrics, AI guidance, categories, and related comparisons.",
    inputSchema: getPackageDetailsInputSchema,
  },
] as const;

export const toolNames = toolDefinitions.map((tool) => tool.name);

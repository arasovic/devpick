import { comparePackagesTool } from "./tools/compare-packages";
import { getPackageDetailsTool } from "./tools/get-package-details";
import { getPackageStatsTool } from "./tools/get-package-stats";
import { getTrendingTool } from "./tools/get-trending";
import { searchPackagesTool } from "./tools/search-packages";

export const toolDefinitions = [
  searchPackagesTool,
  comparePackagesTool,
  getPackageStatsTool,
  getTrendingTool,
  getPackageDetailsTool,
] as const;

export const toolNames = toolDefinitions.map((tool) => tool.name);

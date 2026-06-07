import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpDataSource } from "./data-source";
import {
  comparePackagesInputSchema,
  getPackageDetailsInputSchema,
  getPackageStatsInputSchema,
  getTrendingInputSchema,
  searchPackagesInputSchema,
} from "./schemas";
import { comparePackagesTool } from "./tools/compare-packages";
import { getPackageDetailsTool } from "./tools/get-package-details";
import { getPackageStatsTool } from "./tools/get-package-stats";
import { getTrendingTool } from "./tools/get-trending";
import { searchPackagesTool } from "./tools/search-packages";

export const MCP_ROUTE = "/mcp";

export function createServer(dataSource: McpDataSource): McpServer {
  const server = new McpServer({
    name: "devpick",
    version: "1.0.0",
  });

  server.tool(
    searchPackagesTool.name,
    searchPackagesTool.description,
    searchPackagesInputSchema.shape,
    async (input) => searchPackagesTool.handler(input, dataSource)
  );

  server.tool(
    comparePackagesTool.name,
    comparePackagesTool.description,
    comparePackagesInputSchema.shape,
    async (input) => comparePackagesTool.handler(input, dataSource)
  );

  server.tool(
    getPackageStatsTool.name,
    getPackageStatsTool.description,
    getPackageStatsInputSchema.shape,
    async (input) => getPackageStatsTool.handler(input, dataSource)
  );

  server.tool(
    getTrendingTool.name,
    getTrendingTool.description,
    getTrendingInputSchema.shape,
    async (input) => getTrendingTool.handler(input, dataSource)
  );

  server.tool(
    getPackageDetailsTool.name,
    getPackageDetailsTool.description,
    getPackageDetailsInputSchema.shape,
    async (input) => getPackageDetailsTool.handler(input, dataSource)
  );

  return server;
}

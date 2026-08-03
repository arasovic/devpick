import { McpServer } from "@modelcontextprotocol/server";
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

  server.registerTool(
    searchPackagesTool.name,
    {
      description: searchPackagesTool.description,
      inputSchema: searchPackagesInputSchema,
    },
    async (input) => searchPackagesTool.handler(input, dataSource)
  );

  server.registerTool(
    comparePackagesTool.name,
    {
      description: comparePackagesTool.description,
      inputSchema: comparePackagesInputSchema,
    },
    async (input) => comparePackagesTool.handler(input, dataSource)
  );

  server.registerTool(
    getPackageStatsTool.name,
    {
      description: getPackageStatsTool.description,
      inputSchema: getPackageStatsInputSchema,
    },
    async (input) => getPackageStatsTool.handler(input, dataSource)
  );

  server.registerTool(
    getTrendingTool.name,
    {
      description: getTrendingTool.description,
      inputSchema: getTrendingInputSchema,
    },
    async (input) => getTrendingTool.handler(input, dataSource)
  );

  server.registerTool(
    getPackageDetailsTool.name,
    {
      description: getPackageDetailsTool.description,
      inputSchema: getPackageDetailsInputSchema,
    },
    async (input) => getPackageDetailsTool.handler(input, dataSource)
  );

  return server;
}

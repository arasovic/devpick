import type { CallToolResult } from "@modelcontextprotocol/server";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import { getPackageStatsInputSchema, type GetPackageStatsInput } from "../schemas";

export const getPackageStatsTool = {
  name: "get-package-stats",
  description: "Get npm, GitHub, bundle, status, and monthly download metrics for a package.",
  inputSchema: getPackageStatsInputSchema,
  async handler(input: GetPackageStatsInput, dataSource: McpDataSource): Promise<CallToolResult> {
    return jsonContent(await dataSource.getPackageStats(input));
  },
} as const;

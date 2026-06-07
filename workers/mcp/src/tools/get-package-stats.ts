import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import type { GetPackageStatsInput } from "../schemas";

export const getPackageStatsTool = {
  name: "get-package-stats",
  description: "Get npm, GitHub, bundle, status, and monthly download metrics for a package.",
  async handler(input: GetPackageStatsInput, dataSource: McpDataSource): Promise<CallToolResult> {
    return jsonContent(await dataSource.getPackageStats(input));
  },
};

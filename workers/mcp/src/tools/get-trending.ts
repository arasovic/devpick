import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import type { GetTrendingInput } from "../schemas";

export const getTrendingTool = {
  name: "get-trending",
  description: "List trending packages globally or within a devpick category.",
  async handler(input: GetTrendingInput, dataSource: McpDataSource): Promise<CallToolResult> {
    const packages = await dataSource.getTrending(input);
    return jsonContent({
      category: input.category ?? null,
      count: packages.length,
      packages,
    });
  },
};

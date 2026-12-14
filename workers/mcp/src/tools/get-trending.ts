import type { CallToolResult } from "@modelcontextprotocol/server";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import { getTrendingInputSchema, type GetTrendingInput } from "../schemas";

export const getTrendingTool = {
  name: "get-trending",
  description: "List trending packages globally or within a devpick category.",
  inputSchema: getTrendingInputSchema,
  async handler(input: GetTrendingInput, dataSource: McpDataSource): Promise<CallToolResult> {
    const packages = await dataSource.getTrending(input);
    return jsonContent({
      category: input.category ?? null,
      count: packages.length,
      packages,
    });
  },
} as const;

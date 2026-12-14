import type { CallToolResult } from "@modelcontextprotocol/server";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import { searchPackagesInputSchema, type SearchPackagesInput } from "../schemas";

export const searchPackagesTool = {
  name: "search-packages",
  description: "Search npm packages indexed by devpick by name or description.",
  inputSchema: searchPackagesInputSchema,
  async handler(input: SearchPackagesInput, dataSource: McpDataSource): Promise<CallToolResult> {
    const packages = await dataSource.searchPackages(input);
    return jsonContent({
      query: input.query,
      count: packages.length,
      packages,
    });
  },
} as const;

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import type { GetPackageDetailsInput } from "../schemas";

export const getPackageDetailsTool = {
  name: "get-package-details",
  description:
    "Get a full package profile with metrics, AI guidance, categories, and related comparisons.",
  async handler(input: GetPackageDetailsInput, dataSource: McpDataSource): Promise<CallToolResult> {
    return jsonContent(await dataSource.getPackageDetails(input));
  },
};

import type { CallToolResult } from "@modelcontextprotocol/server";
import type { McpDataSource } from "../data-source";
import { jsonContent } from "../result";
import { getPackageDetailsInputSchema, type GetPackageDetailsInput } from "../schemas";

export const getPackageDetailsTool = {
  name: "get-package-details",
  description:
    "Get a full package profile with metrics, AI guidance, categories, and related comparisons.",
  inputSchema: getPackageDetailsInputSchema,
  async handler(input: GetPackageDetailsInput, dataSource: McpDataSource): Promise<CallToolResult> {
    return jsonContent(await dataSource.getPackageDetails(input));
  },
} as const;

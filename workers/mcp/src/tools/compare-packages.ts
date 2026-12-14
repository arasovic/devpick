import type { CallToolResult } from "@modelcontextprotocol/server";
import type { McpDataSource } from "../data-source";
import { sortPackageNamesForComparison } from "../package-slug";
import { jsonContent } from "../result";
import { comparePackagesInputSchema, type ComparePackagesInput } from "../schemas";

export const comparePackagesTool = {
  name: "compare-packages",
  description:
    "Compare two npm packages side-by-side with metrics and a devpick verdict when available.",
  inputSchema: comparePackagesInputSchema,
  async handler(input: ComparePackagesInput, dataSource: McpDataSource): Promise<CallToolResult> {
    const [packageA, packageB] = sortPackageNamesForComparison(input.packageA, input.packageB);
    const comparison = await dataSource.comparePackages({ packageA, packageB });
    return jsonContent(comparison);
  },
} as const;

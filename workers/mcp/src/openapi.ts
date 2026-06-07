import { toInputJsonSchema } from "./json-schema";
import { mcpMetadata } from "./metadata";
import { toolDefinitions } from "./tool-definitions";

const schemaNames: Record<(typeof toolDefinitions)[number]["name"], string> = {
  "search-packages": "SearchPackagesInput",
  "compare-packages": "ComparePackagesInput",
  "get-package-stats": "GetPackageStatsInput",
  "get-trending": "GetTrendingInput",
  "get-package-details": "GetPackageDetailsInput",
};

export function createOpenApiDocument() {
  const schemas = Object.fromEntries(
    toolDefinitions.map((tool) => [schemaNames[tool.name], toInputJsonSchema(tool.inputSchema)])
  );

  return {
    openapi: "3.1.0",
    info: {
      title: "devpick MCP API",
      version: mcpMetadata.version,
    },
    servers: [
      {
        url: mcpMetadata.origin,
      },
    ],
    paths: {
      "/mcp": {
        post: {
          summary: "MCP Streamable HTTP endpoint",
          description: "Call devpick package tools through MCP JSON-RPC over Streamable HTTP.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["jsonrpc", "id", "method"],
                  properties: {
                    jsonrpc: { const: "2.0" },
                    id: { oneOf: [{ type: "string" }, { type: "number" }] },
                    method: { type: "string" },
                    params: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "MCP JSON-RPC response or Streamable HTTP event stream.",
            },
          },
        },
      },
    },
    components: {
      schemas,
    },
    "x-mcp": {
      endpoint: mcpMetadata.endpoint,
      transport: "streamable-http",
      tools: toolDefinitions.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: { $ref: `#/components/schemas/${schemaNames[tool.name]}` },
      })),
    },
  };
}

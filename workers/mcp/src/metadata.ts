import { toolNames } from "./tool-definitions";

export const mcpMetadata = {
  name: "devpick-mcp",
  version: "1.0.0",
  endpoint: "https://mcp.devpick.co/mcp",
  origin: "https://mcp.devpick.co",
  tools: toolNames,
} as const;

export function createHealthDocument() {
  return {
    status: "ok",
    name: mcpMetadata.name,
    version: mcpMetadata.version,
    mcpEndpoint: mcpMetadata.endpoint,
    tools: mcpMetadata.tools,
  };
}

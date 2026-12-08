import { toolNames } from "./tool-definitions";

export const mcpMetadata = {
  name: "devpick-mcp",
  version: "1.0.0",
  endpoint: "https://dp-mcp.arasmehmet.com/mcp",
  origin: "https://dp-mcp.arasmehmet.com",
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

import type { CallToolResult } from "@modelcontextprotocol/server";

export function jsonContent(payload: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

import assert from "node:assert/strict";
import { toInputJsonSchema } from "../../workers/mcp/src/json-schema";
import worker from "../../workers/mcp/src/index";
import { toolDefinitions } from "../../workers/mcp/src/tool-definitions";

const protocolVersion = "2026-07-28";
const endpoint = "https://dp-mcp.arasmehmet.com/mcp";
const env = {
  DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick",
};
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
};

function modernRequest(
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
  url = endpoint
): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      Host: new URL(url).hostname,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": protocolVersion,
      "Mcp-Method": method,
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientInfo": {
            name: "devpick-protocol-test",
            version: "1.0.0",
          },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

async function parseRpcResponse(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data) as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

const discover = await worker.fetch(modernRequest("server/discover"), env, ctx as never);
assert.equal(discover.status, 200);
const discoverRpc = await parseRpcResponse(discover);
assert.equal(discoverRpc.jsonrpc, "2.0");
assert.deepEqual(
  (discoverRpc.result as { supportedVersions: string[] }).supportedVersions.includes(
    protocolVersion
  ),
  true
);

const modernTools = await worker.fetch(modernRequest("tools/list"), env, ctx as never);
assert.equal(modernTools.status, 200);
const modernToolsRpc = await parseRpcResponse(modernTools);
assert.deepEqual(
  (modernToolsRpc.result as { tools: { name: string }[] }).tools.map((tool) => tool.name),
  [
    "search-packages",
    "compare-packages",
    "get-package-stats",
    "get-trending",
    "get-package-details",
  ]
);

const listedTools = (
  modernToolsRpc.result as {
    tools: { name: string; description: string; inputSchema: { properties: object } }[];
  }
).tools;
assert.deepEqual(
  listedTools.map((tool) => ({ name: tool.name, description: tool.description })),
  toolDefinitions.map((tool) => ({ name: tool.name, description: tool.description }))
);
for (const [index, tool] of toolDefinitions.entries()) {
  const documented = toInputJsonSchema(tool.inputSchema) as { properties: object };
  assert.deepEqual(
    Object.keys(listedTools[index].inputSchema.properties),
    Object.keys(documented.properties)
  );
}

const health = await worker.fetch(
  new Request("https://dp-mcp.arasmehmet.com/health"),
  env,
  ctx as never
);
assert.deepEqual(
  (await health.json()).tools,
  listedTools.map((tool) => tool.name)
);

const openapi = await worker.fetch(
  new Request("https://dp-mcp.arasmehmet.com/.well-known/openapi.json"),
  env,
  ctx as never
);
assert.deepEqual(
  (await openapi.json())["x-mcp"].tools.map((tool: { name: string; description: string }) => ({
    name: tool.name,
    description: tool.description,
  })),
  listedTools.map((tool) => ({ name: tool.name, description: tool.description }))
);

const invalidModernCall = await worker.fetch(
  modernRequest(
    "tools/call",
    {
      name: "search-packages",
      arguments: { query: "" },
    },
    { "Mcp-Name": "search-packages" }
  ),
  env,
  ctx as never
);
assert.equal(invalidModernCall.status, 200);
const invalidModernCallRpc = await parseRpcResponse(invalidModernCall);
assert.equal((invalidModernCallRpc.result as { isError: boolean }).isError, true);

const legacyInitialize = await worker.fetch(
  new Request(endpoint, {
    method: "POST",
    headers: {
      Host: "dp-mcp.arasmehmet.com",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "devpick-legacy-test", version: "1.0.0" },
      },
    }),
  }),
  env,
  ctx as never
);
assert.equal(legacyInitialize.status, 200);
const legacyInitializeRpc = await parseRpcResponse(legacyInitialize);
assert.equal(
  (legacyInitializeRpc.result as { protocolVersion: string }).protocolVersion,
  "2025-11-25"
);

const legacyDirectCall = await worker.fetch(
  new Request(endpoint, {
    method: "POST",
    headers: {
      Host: "dp-mcp.arasmehmet.com",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "search-packages",
        arguments: { query: "" },
      },
    }),
  }),
  env,
  ctx as never
);
assert.equal(legacyDirectCall.status, 200);
const legacyDirectCallRpc = await parseRpcResponse(legacyDirectCall);
assert.equal((legacyDirectCallRpc.result as { isError: boolean }).isError, true);

const allowedPreflight = await worker.fetch(
  new Request(endpoint, {
    method: "OPTIONS",
    headers: {
      Origin: "https://dp.arasmehmet.com",
      Host: "dp-mcp.arasmehmet.com",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers":
        "content-type, accept, mcp-protocol-version, mcp-method, mcp-name",
    },
  }),
  {} as never,
  ctx as never
);
assert.equal(allowedPreflight.status, 200);
assert.equal(allowedPreflight.headers.get("access-control-allow-origin"), "*");
assert.match(
  allowedPreflight.headers.get("access-control-allow-headers") ?? "",
  /MCP-Protocol-Version/i
);

const rejectedOrigin = await worker.fetch(
  modernRequest("tools/list", {}, { Origin: "https://evil.example" }),
  env,
  ctx as never
);
assert.equal(rejectedOrigin.status, 403);

const rejectedHost = await worker.fetch(
  modernRequest("tools/list", {}, {}, "https://evil.example/mcp"),
  env,
  ctx as never
);
assert.equal(rejectedHost.status, 403);

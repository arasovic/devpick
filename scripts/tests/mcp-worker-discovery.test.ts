import assert from "node:assert/strict";
import { createWorkerFetch } from "../../workers/mcp/src/fetch-handler";

const expectedToolNames = [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
];

let handlerCalls = 0;
const fetch = createWorkerFetch(() => {
  handlerCalls++;
  return async (request) => {
    const response =
      request.method === "OPTIONS"
        ? new Response(null, { status: 204 })
        : Response.json({ mcp: true, body: await request.text() });
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name"
    );
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
    return new Response(response.body, {
      status: response.status,
      headers,
    });
  };
});

const ctx = {
  waitUntil() {},
  passThroughOnException() {},
};

const health = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/health"),
  {} as never,
  ctx as never
);
assert.equal(health.status, 200);
assert.equal(health.headers.get("access-control-allow-origin"), "*");
assert.equal(health.headers.get("content-type")?.includes("application/json"), true);
const healthJson = await health.json();
assert.equal(healthJson.status, "ok");
assert.equal(healthJson.name, "devpick-mcp");
assert.equal(healthJson.version, "1.0.0");
assert.equal(healthJson.mcpEndpoint, "https://dp-mcp.arasmehmet.com/mcp");
assert.deepEqual(healthJson.tools, expectedToolNames);

const healthHead = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/health", { method: "HEAD" }),
  {} as never,
  ctx as never
);
assert.equal(healthHead.status, 200);
assert.equal(await healthHead.text(), "");

for (const path of ["/health", "/.well-known/openapi.json"]) {
  const rejected = await fetch(
    new Request(`https://dp-mcp.arasmehmet.com${path}`, { method: "POST", body: "{}" }),
    {} as never,
    ctx as never
  );
  assert.equal(rejected.status, 405);
  assert.equal(rejected.headers.get("allow"), "GET, HEAD, OPTIONS");
  assert.equal(rejected.headers.get("access-control-allow-origin"), "*");

  const documentPreflight = await fetch(
    new Request(`https://dp-mcp.arasmehmet.com${path}`, { method: "OPTIONS" }),
    {} as never,
    ctx as never
  );
  assert.equal(documentPreflight.status, 204);
  assert.equal(documentPreflight.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
}

const openapi = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/.well-known/openapi.json"),
  {} as never,
  ctx as never
);
assert.equal(openapi.status, 200);
assert.equal(openapi.headers.get("access-control-allow-origin"), "*");
const document = await openapi.json();
assert.equal(document.openapi, "3.1.0");
assert.equal(document.info.title, "devpick MCP API");
assert.equal(document.paths["/mcp"].post.summary, "MCP Streamable HTTP endpoint");
assert.equal(document["x-mcp"].endpoint, "https://dp-mcp.arasmehmet.com/mcp");
assert.deepEqual(
  document["x-mcp"].tools.map((tool: { name: string }) => tool.name),
  expectedToolNames
);
assert.equal(Boolean(document.components.schemas.SearchPackagesInput), true);
assert.equal(Boolean(document.components.schemas.ComparePackagesInput), true);
assert.equal(Boolean(document.components.schemas.GetPackageStatsInput), true);
assert.equal(Boolean(document.components.schemas.GetTrendingInput), true);
assert.equal(Boolean(document.components.schemas.GetPackageDetailsInput), true);
assert.equal(JSON.stringify(document).includes("/tools/"), false);
assert.doesNotMatch(JSON.stringify(document), /oauth|protected|premium/i);

const preflight = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", {
    method: "OPTIONS",
    headers: {
      origin: "https://dp.arasmehmet.com",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type, accept",
    },
  }),
  {} as never,
  ctx as never
);
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /POST/);
assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /Content-Type/);

const mcp = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", { method: "POST" }),
  { DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick" },
  ctx as never
);
assert.equal(mcp.status, 200);
assert.equal(mcp.headers.get("access-control-allow-origin"), "*");
assert.deepEqual(await mcp.json(), { mcp: true, body: "" });

const rpcBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
const mcpWithBody = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", { method: "POST", body: rpcBody }),
  { DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick" },
  ctx as never
);
assert.deepEqual(await mcpWithBody.json(), { mcp: true, body: rpcBody });
assert.equal(handlerCalls, 3);

const oversizedChunk = new Uint8Array(16 * 1024).fill(32);
const streamedRequest = new Request("https://dp-mcp.arasmehmet.com/mcp", {
  method: "POST",
  body: new ReadableStream({
    start(controller) {
      for (let index = 0; index < 5; index++) controller.enqueue(oversizedChunk);
      controller.close();
    },
  }),
  duplex: "half",
} as RequestInit);
assert.equal(streamedRequest.headers.get("content-length"), null);
const streamedOversized = await fetch(
  streamedRequest,
  { DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick" },
  ctx as never
);
assert.equal(streamedOversized.status, 413);
assert.equal(streamedOversized.headers.get("access-control-allow-origin"), "*");

const declaredOversized = await fetch(
  new Request("https://dp-mcp.arasmehmet.com/mcp", {
    method: "POST",
    headers: { "Content-Length": String(1024 * 1024) },
    body: "{}",
  }),
  { DATABASE_URL: "postgresql://user:pass@example.com:5432/devpick" },
  ctx as never
);
assert.equal(declaredOversized.status, 413);
assert.equal(handlerCalls, 3);

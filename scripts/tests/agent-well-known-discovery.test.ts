import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { applySecurityHeaders } from "../../functions/lib/security-headers";

const serverCardPath = "public/.well-known/mcp/server-card.json";
assert.equal(existsSync(serverCardPath), true);
const serverCard = JSON.parse(readFileSync(serverCardPath, "utf8"));
assert.equal(serverCard.serverInfo.name, "devpick");
assert.equal(serverCard.serverInfo.version, "1.0.0");
assert.equal(serverCard.url, "https://dp-mcp.arasmehmet.com/mcp");
assert.equal(serverCard.transport.type, "streamable-http");
assert.equal(serverCard.capabilities.tools, true);
assert.equal(serverCard.publisher.url, "https://dp.arasmehmet.com");
assert.equal(serverCard.$schema, undefined);
assert.equal(JSON.stringify(serverCard).includes("OAuth"), false);

const apiCatalogPath = "public/.well-known/api-catalog";
assert.equal(existsSync(apiCatalogPath), true);
const apiCatalog = JSON.parse(readFileSync(apiCatalogPath, "utf8"));
assert.equal(apiCatalog.linkset.length, 1);
assert.equal(apiCatalog.linkset[0].anchor, "https://dp-mcp.arasmehmet.com/mcp");
assert.equal(
  apiCatalog.linkset[0]["service-desc"].some(
    (item: { href: string }) =>
      item.href === "https://dp.arasmehmet.com/.well-known/mcp/server-card.json"
  ),
  true
);
assert.equal(
  apiCatalog.linkset[0]["service-desc"].some(
    (item: { href: string }) =>
      item.href === "https://dp-mcp.arasmehmet.com/.well-known/openapi.json"
  ),
  true
);
assert.equal(apiCatalog.linkset[0].status[0].href, "https://dp-mcp.arasmehmet.com/health");
assert.doesNotMatch(JSON.stringify(apiCatalog), /oauth|protected|premium/i);

const staticHeaders = readFileSync("public/_headers", "utf8");
for (const expected of [
  'Link: </.well-known/agent-skills/index.json>; rel="describedby"; type="application/json"; title="Agent Skills"',
  'Link: </.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"; title="MCP Server Card"',
  'Link: </.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  'Content-Type: application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
  "Access-Control-Allow-Origin: *",
]) {
  assert.equal(staticHeaders.includes(expected), true, `missing ${expected}`);
}
assert.doesNotMatch(staticHeaders, /oauth-authorization-server|oauth-protected-resource/);

const htmlResponse = await applySecurityHeaders(
  new Request("https://dp.arasmehmet.com/"),
  new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } })
);
const link = htmlResponse.headers.get("link") ?? "";
assert.equal(
  link.includes('rel="describedby"; type="application/json"; title="Agent Skills"'),
  true
);
assert.equal(
  link.includes('rel="service-desc"; type="application/json"; title="MCP Server Card"'),
  true
);
assert.equal(link.includes('rel="api-catalog"; type="application/linkset+json"'), true);
assert.equal(link.includes("oauth-authorization-server"), false);
assert.equal(link.includes("oauth-protected-resource"), false);

const apiCatalogResponse = await applySecurityHeaders(
  new Request("https://dp.arasmehmet.com/.well-known/api-catalog"),
  new Response(JSON.stringify(apiCatalog), { headers: { "content-type": "text/plain" } })
);
assert.equal(
  apiCatalogResponse.headers.get("content-type"),
  'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"'
);
assert.equal(apiCatalogResponse.headers.get("access-control-allow-origin"), "*");

const csp = htmlResponse.headers.get("content-security-policy") ?? "";
assert.match(csp, /connect-src 'self' https:\/\/dp-mcp\.arasmehmet\.com/);

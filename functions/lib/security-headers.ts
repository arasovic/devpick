const baseSecurityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
} as const;

const agentReadinessLinks = [
  '</sitemap-index.xml>; rel="sitemap"',
  '</llms.txt>; rel="llms-txt"',
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</.well-known/agent-skills/index.json>; rel="describedby"; type="application/json"; title="Agent Skills"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"; title="MCP Server Card"',
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
] as const;

export const inlineScriptHashes = {
  astroIsland: "sha256-xKBggZ2csD5Lp4tQr9izOLUTCZc1Nf4gged/rUHQ2+Y=",
  astroClientIdle: "sha256-xIb/Pa7FUshAu4ihwjchYcQpyCI8eS8kt40GpOAYCz8=",
  astroClientLoad: "sha256-1BvDVWLr3QCC20uHhUDi27eDFVJpk1uMQJGIWKUks2I=",
  webMcpProvider: "sha256-I0BiNsDZrW6mr+sZRQBNjHMK4Xg9FqIAcQnzGBrvdBA=",
} as const;

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' ${Object.values(inlineScriptHashes)
    .map((hash) => `'${hash}'`)
    .join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://dp-mcp.arasmehmet.com",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const nullBodyStatuses = new Set([204, 205, 304]);
const agentSkillMarkdownPaths = new Set([
  "/.well-known/agent-skills/search-packages/SKILL.md",
  "/.well-known/agent-skills/compare-packages/SKILL.md",
  "/.well-known/agent-skills/get-package-stats/SKILL.md",
  "/.well-known/agent-skills/get-trending/SKILL.md",
  "/.well-known/agent-skills/get-package-details/SKILL.md",
]);

export function applySecurityHeaders(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  applyBaseSecurityHeaders(headers);
  applyRouteHeaders(request, headers);
  applyAgentReadinessHeaders(headers);

  const hasBody = !nullBodyStatuses.has(response.status);
  if (hasBody && isHtmlResponse(headers)) {
    headers.set("Content-Security-Policy", contentSecurityPolicy);
  }

  return new Response(hasBody ? response.body : null, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function applyBaseSecurityHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(baseSecurityHeaders)) {
    headers.set(name, value);
  }
}

function applyRouteHeaders(request: Request, headers: Headers): void {
  const pathname = new URL(request.url).pathname;

  if (pathname === "/search-index.json") {
    headers.set("X-Robots-Tag", "noindex");
  }

  if (pathname === "/.well-known/agent-skills/index.json") {
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Access-Control-Allow-Origin", "*");
  }

  if (agentSkillMarkdownPaths.has(pathname)) {
    headers.set("Content-Type", "text/markdown; charset=utf-8");
    headers.set("Access-Control-Allow-Origin", "*");
  }

  if (pathname === "/.well-known/mcp/server-card.json") {
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Access-Control-Allow-Origin", "*");
  }

  if (pathname === "/.well-known/api-catalog") {
    headers.set(
      "Content-Type",
      'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"'
    );
    headers.set("Access-Control-Allow-Origin", "*");
  }
}

function applyAgentReadinessHeaders(headers: Headers): void {
  const current = headers.get("Link") ?? "";
  for (const link of agentReadinessLinks) {
    if (!current.includes(link)) headers.append("Link", link);
  }
}

function isHtmlResponse(headers: Headers): boolean {
  return headers.get("content-type")?.toLowerCase().includes("text/html") ?? false;
}

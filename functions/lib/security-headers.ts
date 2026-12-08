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

const inlineScriptPattern = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
const nullBodyStatuses = new Set([204, 205, 304]);
const agentSkillMarkdownPaths = new Set([
  "/.well-known/agent-skills/search-packages/SKILL.md",
  "/.well-known/agent-skills/compare-packages/SKILL.md",
  "/.well-known/agent-skills/get-package-stats/SKILL.md",
  "/.well-known/agent-skills/get-trending/SKILL.md",
  "/.well-known/agent-skills/get-package-details/SKILL.md",
]);

export async function buildScriptHashesForHtml(html: string): Promise<string[]> {
  const hashes = new Set<string>();

  for (const match of html.matchAll(inlineScriptPattern)) {
    hashes.add(await sha256(match[1] ?? ""));
  }

  return [...hashes].sort();
}

export async function buildContentSecurityPolicy(html: string): Promise<string> {
  const hashes = await buildScriptHashesForHtml(html);
  const scriptSrc = ["'self'", ...hashes.map((hash) => `'${hash}'`)].join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' https://dp-mcp.arasmehmet.com",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export async function applySecurityHeaders(
  request: Request,
  response: Response
): Promise<Response> {
  const headers = new Headers(response.headers);
  applyBaseSecurityHeaders(headers);
  applyRouteHeaders(request, headers);
  applyAgentReadinessHeaders(headers);

  if (response.status === 101) {
    for (const [name, value] of headers) response.headers.set(name, value);
    return response;
  }

  if (nullBodyStatuses.has(response.status)) {
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  if (!isHtmlResponse(headers)) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const html = await response.text();
  headers.set("Content-Security-Policy", await buildContentSecurityPolicy(html));

  return new Response(html, {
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

  if (pathname.startsWith("/fonts/")) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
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

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return `sha256-${base64(digest)}`;
}

function base64(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

import { applySecurityHeaders } from "./lib/security-headers";

interface MiddlewareContext {
  request: Request;
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  env: { ASSETS: { fetch: (input: Request | string | URL) => Promise<Response> } };
}

export const onRequest = async (context: MiddlewareContext): Promise<Response> => {
  const markdownResponse = await getMarkdownResponse(context.request);
  const response = markdownResponse ?? (await getDownstreamResponse(context));
  const securedResponse = await applySecurityHeaders(context.request, response);
  return markdownResponse ? securedResponse : withAcceptVary(context.request, securedResponse);
};

async function getDownstreamResponse(context: MiddlewareContext): Promise<Response> {
  const response = await getNextResponse(context);
  if (response.status !== 404) return response;
  return (await getReverseComparisonRedirect(context)) ?? response;
}

async function getReverseComparisonRedirect(context: MiddlewareContext): Promise<Response | null> {
  const { request } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const url = new URL(request.url);
  const slug = url.pathname.replace(/\/$/, "").slice(1);
  if (slug.includes("/")) return null;

  const parts = slug.split("-vs-");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const canonicalPath = `/${parts[1]}-vs-${parts[0]}`;
  const canonical = await context.env.ASSETS.fetch(new URL(canonicalPath, url.origin));
  if (canonical.status !== 200) return null;

  return new Response(null, {
    status: 301,
    headers: { Location: `${canonicalPath}${url.search}` },
  });
}

async function getNextResponse(context: MiddlewareContext): Promise<Response> {
  if (context.request.method !== "HEAD" || !shouldVaryOnAccept(context.request)) {
    return context.next();
  }

  const headers = new Headers(context.request.headers);
  headers.delete("Range");
  headers.delete("If-Range");
  return context.next(new Request(context.request, { method: "GET", headers }));
}

async function getMarkdownResponse(request: Request): Promise<Response | null> {
  if (!shouldNegotiateMarkdown(request)) return null;

  const url = new URL(request.url);
  const mdPath = markdownPathFor(url.pathname);
  const mdUrl = new URL(`${mdPath}${url.search}`, url.origin);
  const response = await fetch(mdUrl, {
    headers: request.headers,
    method: request.method,
    redirect: "follow",
  });

  if (!response.ok && response.status !== 304) return null;

  const headers = new Headers(response.headers);
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.set("Vary", appendHeaderValue(headers.get("Vary"), "Accept"));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function shouldNegotiateMarkdown(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;

  const url = new URL(request.url);
  if (!acceptsMarkdown(request.headers.get("Accept"))) return false;
  if (isSkippedPath(url.pathname)) return false;

  return true;
}

function shouldVaryOnAccept(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;

  const url = new URL(request.url);
  if (isSkippedPath(url.pathname)) return false;

  return true;
}

function withAcceptVary(request: Request, response: Response): Response {
  if (!shouldVaryOnAccept(request)) return response;

  const headers = new Headers(response.headers);
  headers.set("Vary", appendHeaderValue(headers.get("Vary"), "Accept"));

  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function acceptsMarkdown(accept: string | null): boolean {
  if (!accept) return false;

  const preferences = accept.split(",").map(parseAcceptPreference);
  const markdown = Math.max(
    ...preferences.filter((item) => item.media === "text/markdown").map((item) => item.q),
    0
  );
  const html = Math.max(
    ...preferences
      .filter((item) =>
        ["text/html", "application/xhtml+xml", "text/*", "*/*"].includes(item.media)
      )
      .map((item) => item.q),
    0
  );

  return markdown > 0 && markdown >= html;
}

function parseAcceptPreference(entry: string): { media: string; q: number } {
  const [media, ...parameters] = entry
    .trim()
    .toLowerCase()
    .split(";")
    .map((part) => part.trim());
  const q = parameters.find((part) => part.startsWith("q="));

  return {
    media,
    q: q ? parseQuality(q.slice(2)) : 1,
  };
}

function parseQuality(value: string): number {
  const q = Number(value);
  return Number.isFinite(q) && q > 0 ? q : 0;
}

function isSkippedPath(pathname: string): boolean {
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/.well-known/") ||
    pathname.startsWith("/_astro/") ||
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/og/") ||
    pathname.startsWith("/og-preview/")
  ) {
    return true;
  }

  if (
    pathname === "/_headers" ||
    pathname === "/_redirects" ||
    pathname === "/build-info.json" ||
    pathname === "/search-index.json" ||
    pathname === "/robots.txt" ||
    pathname === "/llms.txt" ||
    pathname === "/sitemap-index.xml" ||
    pathname === "/site.webmanifest" ||
    pathname === "/favicon.ico" ||
    pathname === "/favicon.svg" ||
    pathname === "/favicon-16x16.png" ||
    pathname === "/favicon-32x32.png" ||
    pathname === "/favicon-48x48.png" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/android-chrome-192x192.png" ||
    pathname === "/android-chrome-512x512.png" ||
    pathname === "/icon-192.png" ||
    pathname === "/icon-512.png" ||
    pathname === "/c47f830764fd1fb3e21e38060d9b7854.txt"
  ) {
    return true;
  }

  return pathname.endsWith(".md");
}

function markdownPathFor(pathname: string): string {
  if (pathname === "/") return "/index.md";
  return `${pathname.replace(/\/$/, "")}.md`;
}

function appendHeaderValue(current: string | null, value: string): string {
  if (!current) return value;
  const values = current.split(",").map((item) => item.trim().toLowerCase());
  return values.includes(value.toLowerCase()) ? current : `${current}, ${value}`;
}

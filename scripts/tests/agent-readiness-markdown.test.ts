import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../../functions/_middleware";
import { applySecurityHeaders } from "../../functions/lib/security-headers";

const robots = readFileSync("public/robots.txt", "utf8");
assert.match(robots, /Content-Signal: ai-train=yes, search=yes, ai-input=yes/);
for (const bot of [
  "GPTBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "PerplexityBot",
  "Google-Extended",
  "CCBot",
  "cohere-ai",
]) {
  assert.match(robots, new RegExp(`User-agent: ${escapeRegExp(bot)}`));
}
assert.match(robots, /Sitemap: https:\/\/devpick\.co\/sitemap-index\.xml/);

const staticHeaders = readFileSync("public/_headers", "utf8");
for (const link of [
  '</sitemap-index.xml>; rel="sitemap"',
  '</llms.txt>; rel="llms-txt"',
  '</llms.txt>; rel="describedby"; type="text/markdown"',
]) {
  assert.match(staticHeaders, new RegExp(`Link: ${escapeRegExp(link)}`));
}

const runtimeResponse = await applySecurityHeaders(
  new Request("https://devpick.co/redux-vs-zustand"),
  new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } })
);
assert.equal(runtimeResponse.headers.get("link")?.includes("</llms.txt>"), true);

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "https://devpick.co/redux-vs-zustand.md") {
    return new Response("# redux vs zustand", {
      headers: { "content-type": "text/markdown; charset=utf-8" },
    });
  }
  if (url === "https://devpick.co/pkg/fuse.js.md") {
    return new Response("# fuse.js", {
      headers: { "content-type": "text/markdown; charset=utf-8" },
    });
  }
  return new Response("missing", { status: 404 });
};

try {
  const negotiated = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/redux-vs-zustand", {
        headers: { accept: "text/markdown" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(negotiated.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(negotiated.headers.get("vary"), "Accept");
  assert.equal(await negotiated.text(), "# redux vs zustand");

  const htmlOnly = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/redux-vs-zustand", {
        headers: { accept: "text/markdown;q=0, text/html;q=1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await htmlOnly.text(), "html");
  assert.equal(htmlOnly.headers.get("content-type"), "text/html");

  const htmlPreferred = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/redux-vs-zustand", {
        headers: { accept: "text/html;q=1, text/markdown;q=0.1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await htmlPreferred.text(), "html");
  assert.equal(htmlPreferred.headers.get("content-type"), "text/html");

  const wildcardPreferred = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/redux-vs-zustand", {
        headers: { accept: "*/*;q=1, text/markdown;q=0.1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await wildcardPreferred.text(), "html");
  assert.equal(wildcardPreferred.headers.get("content-type"), "text/html");

  const packageSlugWithJsExtension = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/pkg/fuse.js", {
        headers: { accept: "text/markdown" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(
    packageSlugWithJsExtension.headers.get("content-type"),
    "text/markdown; charset=utf-8"
  );
  assert.equal(await packageSlugWithJsExtension.text(), "# fuse.js");

  const apiResponse = await onRequest(
    createMiddlewareContext(
      new Request("https://devpick.co/api/script.js", {
        headers: { accept: "text/markdown" },
      }),
      new Response("script", { headers: { "content-type": "application/javascript" } })
    )
  );
  assert.equal(await apiResponse.text(), "script");
  assert.equal(apiResponse.headers.get("content-type"), "application/javascript");
} finally {
  globalThis.fetch = originalFetch;
}

function createMiddlewareContext(request: Request, response: Response) {
  return {
    request,
    next: async () => response,
  } as never;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

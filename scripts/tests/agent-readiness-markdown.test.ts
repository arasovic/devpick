import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../../functions/_middleware";
import { applySecurityHeaders } from "../../functions/lib/security-headers";

const robots = readFileSync("public/robots.txt", "utf8");
const llmsSource = readFileSync("src/pages/llms.txt.ts", "utf8");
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
assert.match(robots, /Sitemap: https:\/\/dp\.arasmehmet\.com\/sitemap-index\.xml/);

const staticHeaders = readFileSync("public/_headers", "utf8");
for (const link of [
  '</sitemap-index.xml>; rel="sitemap"',
  '</llms.txt>; rel="llms-txt"',
  '</llms.txt>; rel="describedby"; type="text/markdown"',
]) {
  assert.match(staticHeaders, new RegExp(`Link: ${escapeRegExp(link)}`));
}

const runtimeResponse = await applySecurityHeaders(
  new Request("https://dp.arasmehmet.com/redux-vs-zustand"),
  new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } })
);
assert.equal(runtimeResponse.headers.get("link")?.includes("</llms.txt>"), true);

const functionRoutes = JSON.parse(readFileSync("public/_routes.json", "utf8"));
assert.deepEqual(functionRoutes.include, ["/*"]);
assert.deepEqual(functionRoutes.exclude, [
  "/_astro/*",
  "/assets/*",
  "/fonts/*",
  "/og/*",
  "/favicon.ico",
  "/favicon.svg",
  "/favicon-16x16.png",
  "/favicon-32x32.png",
  "/favicon-48x48.png",
  "/apple-touch-icon.png",
  "/android-chrome-192x192.png",
  "/android-chrome-512x512.png",
  "/icon-192.png",
  "/icon-512.png",
  "/site.webmanifest",
]);
assert.match(staticHeaders, /\/fonts\/\*\n  Cache-Control: public, max-age=31536000, immutable/);

assert.match(llmsSource, /## Agent surface \(MCP\)/);
assert.match(llmsSource, /https:\/\/dp-mcp\.arasmehmet\.com\/mcp/);
for (const toolName of [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
]) {
  assert.match(llmsSource, new RegExp(escapeRegExp(toolName)));
}

const originalFetch = globalThis.fetch;
const fetchedUrls: string[] = [];
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = request.url;
  fetchedUrls.push(url);
  if (url === "https://dp.arasmehmet.com/redux-vs-zustand.md") {
    if (request.headers.get("if-none-match") === '"md-etag"') {
      return new Response(null, { status: 304, headers: { etag: '"md-etag"' } });
    }
    return new Response("# redux vs zustand", {
      headers: { "content-type": "text/markdown; charset=utf-8" },
    });
  }
  if (url === "https://dp.arasmehmet.com/pkg/fuse.js.md") {
    return new Response("# fuse.js", {
      headers: { "content-type": "text/markdown; charset=utf-8" },
    });
  }
  if (url === "https://dp.arasmehmet.com/moved.md") {
    if (request.redirect !== "manual") {
      return new Response("# off-site", {
        headers: { "content-type": "text/markdown; charset=utf-8" },
      });
    }
    return new Response(null, {
      status: 302,
      headers: { location: "https://example.invalid/moved.md" },
    });
  }
  return new Response("missing", { status: 404 });
};

try {
  const negotiated = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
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
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "text/markdown;q=0, text/html;q=1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await htmlOnly.text(), "html");
  assert.equal(htmlOnly.headers.get("content-type"), "text/html");
  assert.equal(htmlOnly.headers.get("vary"), "Accept");

  const htmlPreferred = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "text/html;q=1, text/markdown;q=0.1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await htmlPreferred.text(), "html");
  assert.equal(htmlPreferred.headers.get("content-type"), "text/html");
  assert.equal(htmlPreferred.headers.get("vary"), "Accept");

  const wildcardPreferred = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "*/*;q=1, text/markdown;q=0.1" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await wildcardPreferred.text(), "html");
  assert.equal(wildcardPreferred.headers.get("content-type"), "text/html");
  assert.equal(wildcardPreferred.headers.get("vary"), "Accept");

  for (const accept of [
    "text/html;q=0.9, text/markdown;q=5",
    "text/html;q=0.9, text/markdown;q=0.9999",
    "text/html;q=0.9, text/markdown;q=1.5",
  ]) {
    const invalidMarkdownQuality = await onRequest(
      createMiddlewareContext(
        new Request("https://dp.arasmehmet.com/redux-vs-zustand", { headers: { accept } }),
        new Response("html", { headers: { "content-type": "text/html" } })
      )
    );
    assert.equal(await invalidMarkdownQuality.text(), "html", accept);
  }

  for (const accept of [
    "text/html;q=5, text/markdown;q=0.5",
    "text/html;q=0.9999, text/markdown;q=0.5",
    "*/*;q=abc, text/markdown;q=0.5",
  ]) {
    const invalidHtmlQuality = await onRequest(
      createMiddlewareContext(
        new Request("https://dp.arasmehmet.com/redux-vs-zustand", { headers: { accept } }),
        new Response("html", { headers: { "content-type": "text/html" } })
      )
    );
    assert.equal(await invalidHtmlQuality.text(), "html", accept);
  }

  const decimalMarkdownQuality = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "text/html;q=0.9, text/markdown;q=0.95" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await decimalMarkdownQuality.text(), "# redux vs zustand");

  fetchedUrls.length = 0;
  const protocolRelativePath = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com//example.invalid/x?ref=1", {
        headers: { accept: "text/markdown" },
      }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await protocolRelativePath.text(), "html");
  assert.deepEqual(fetchedUrls, ["https://dp.arasmehmet.com//example.invalid/x.md?ref=1"]);

  const redirectingMarkdown = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/moved", { headers: { accept: "text/markdown" } }),
      new Response("html", { headers: { "content-type": "text/html" } })
    )
  );
  assert.equal(await redirectingMarkdown.text(), "html");
  assert.equal(redirectingMarkdown.headers.get("content-type"), "text/html");

  const htmlWithInlineScript = "<html><script>window.__test = true;</script></html>";
  const getHtmlWithInlineScript = await onRequest(
    createStaticHtmlMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "text/html" },
      }),
      htmlWithInlineScript
    )
  );
  const headHtmlWithInlineScript = await onRequest(
    createStaticHtmlMiddlewareContext(
      new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
        headers: { accept: "text/html" },
        method: "HEAD",
      }),
      htmlWithInlineScript
    )
  );
  assert.equal(
    headHtmlWithInlineScript.headers.get("content-security-policy"),
    getHtmlWithInlineScript.headers.get("content-security-policy")
  );
  assert.equal(headHtmlWithInlineScript.headers.get("vary"), "Accept");
  assert.equal(await headHtmlWithInlineScript.text(), "");

  const apiHeadRequest = new Request("https://dp.arasmehmet.com/api/status", { method: "HEAD" });
  let apiDownstreamMethod = "";
  const apiHeadResponse = await onRequest({
    request: apiHeadRequest,
    next: async (input?: Request | string, init?: RequestInit) => {
      const downstreamRequest = new Request(input ?? apiHeadRequest, init);
      apiDownstreamMethod = downstreamRequest.method;
      return new Response(null, { headers: { "content-type": "application/json" } });
    },
  } as never);
  assert.equal(apiDownstreamMethod, "HEAD");
  assert.equal(apiHeadResponse.headers.get("content-security-policy"), null);

  const rangedHeadRequest = new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
    method: "HEAD",
    headers: {
      accept: "text/html",
      range: "bytes=0-24",
      "if-range": '"asset-etag"',
    },
  });
  let downstreamRange: string | null = null;
  let downstreamIfRange: string | null = null;
  const rangedHeadResponse = await onRequest({
    request: rangedHeadRequest,
    next: async (input?: Request | string, init?: RequestInit) => {
      const downstreamRequest = new Request(input ?? rangedHeadRequest, init);
      downstreamRange = downstreamRequest.headers.get("range");
      downstreamIfRange = downstreamRequest.headers.get("if-range");
      const isPartial = downstreamRange !== null;
      return new Response(isPartial ? htmlWithInlineScript.slice(0, 25) : htmlWithInlineScript, {
        status: isPartial ? 206 : 200,
        headers: { "content-type": "text/html" },
      });
    },
  } as never);
  assert.equal(downstreamRange, null);
  assert.equal(downstreamIfRange, null);
  assert.equal(rangedHeadResponse.status, 200);
  assert.equal(
    rangedHeadResponse.headers.get("content-security-policy"),
    getHtmlWithInlineScript.headers.get("content-security-policy")
  );

  for (const method of ["GET", "HEAD"]) {
    const conditionalHtmlRequest = new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
      method,
      headers: { accept: "text/html", "if-none-match": '"html-etag"' },
    });
    const conditionalHtmlResponse = await onRequest({
      request: conditionalHtmlRequest,
      next: async () =>
        new Response(null, {
          status: 304,
          headers: { "content-type": "text/html", etag: '"html-etag"' },
        }),
    } as never);
    assert.equal(conditionalHtmlResponse.status, 304);
    assert.equal(conditionalHtmlResponse.headers.get("etag"), '"html-etag"');
    assert.equal(conditionalHtmlResponse.headers.get("content-security-policy"), null);
    assert.equal(await conditionalHtmlResponse.text(), "");
  }

  for (const method of ["GET", "HEAD"]) {
    const conditionalMarkdownResponse = await onRequest(
      createMiddlewareContext(
        new Request("https://dp.arasmehmet.com/redux-vs-zustand", {
          method,
          headers: { accept: "text/markdown", "if-none-match": '"md-etag"' },
        }),
        new Response("html fallback", { headers: { "content-type": "text/html" } })
      )
    );
    assert.equal(conditionalMarkdownResponse.status, 304);
    assert.equal(
      conditionalMarkdownResponse.headers.get("content-type"),
      "text/markdown; charset=utf-8"
    );
    assert.equal(conditionalMarkdownResponse.headers.get("vary"), "Accept");
    assert.equal(await conditionalMarkdownResponse.text(), "");
  }

  const packageSlugWithJsExtension = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/pkg/fuse.js", {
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
      new Request("https://dp.arasmehmet.com/api/script.js", {
        headers: { accept: "text/markdown" },
      }),
      new Response("script", { headers: { "content-type": "application/javascript" } })
    )
  );
  assert.equal(await apiResponse.text(), "script");
  assert.equal(apiResponse.headers.get("content-type"), "application/javascript");
  assert.equal(apiResponse.headers.get("vary"), null);

  const apiRootResponse = await onRequest(
    createMiddlewareContext(
      new Request("https://dp.arasmehmet.com/api", {
        headers: { accept: "text/markdown" },
      }),
      new Response("api", { headers: { "content-type": "application/json" } })
    )
  );
  assert.equal(await apiRootResponse.text(), "api");
  assert.equal(apiRootResponse.headers.get("vary"), null);
} finally {
  globalThis.fetch = originalFetch;
}

function createMiddlewareContext(request: Request, response: Response) {
  return {
    request,
    next: async () => response,
  } as never;
}

function createStaticHtmlMiddlewareContext(request: Request, html: string) {
  return {
    request,
    next: async (input?: Request | string, init?: RequestInit) => {
      const downstreamRequest = new Request(input ?? request, init);
      return new Response(downstreamRequest.method === "HEAD" ? null : html, {
        headers: { "content-type": "text/html" },
      });
    },
  } as never;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

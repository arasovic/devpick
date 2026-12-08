import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  buildScriptHashesForHtml,
} from "../../functions/lib/security-headers";

const headers = readFileSync("public/_headers", "utf8");
const base = readFileSync("src/layouts/Base.astro", "utf8");
const notFound = readFileSync("src/pages/404.astro", "utf8");

const csp = headers.match(/Content-Security-Policy: ([^\n]+)/)?.[1];
const scriptSrc = csp?.match(/(?:^|;\s*)script-src ([^;]+)/)?.[1] ?? "";

assert.doesNotMatch(scriptSrc, /'unsafe-inline'/);

assert.doesNotMatch(base, /<script\s+is:inline>[\s\S]*?<\/script>/);
assert.doesNotMatch(notFound, /<script[^>]*is:inline[\s\S]*?<\/script>/);

assert.match(base, /src="\/assets\/theme-init\.js"/);
assert.match(base, /src="\/assets\/site-runtime\.js"/);
assert.ok(existsSync("public/assets/theme-init.js"));
assert.ok(existsSync("public/assets/site-runtime.js"));

const htmlFiles: string[] = [];
const collectHtml = (dir: string) => {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collectHtml(path);
    else if (entry.isFile() && path.endsWith(".html")) htmlFiles.push(path);
  }
};

collectHtml("dist");

const hasBuiltInlineScript = htmlFiles.some((path) => {
  const html = readFileSync(path, "utf8");
  return /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/.test(html);
});

if (hasBuiltInlineScript) {
  const sampleHtml = [
    "<html><head>",
    '<script type="application/ld+json">{"@context":"https://schema.org"}</script>',
    "<script>window.__devpick = true;</script>",
    '<script src="/assets/site-runtime.js"></script>',
    "</head></html>",
  ].join("");
  const hashes = await buildScriptHashesForHtml(sampleHtml);
  assert.equal(hashes.length, 2);

  const runtimeCsp = await buildContentSecurityPolicy(sampleHtml);
  const runtimeScriptSrc = getScriptSrc(runtimeCsp);
  assert.doesNotMatch(runtimeScriptSrc, /'unsafe-inline'/);
  assert.match(runtimeScriptSrc, /'self'/);
  assert.match(runtimeCsp, /connect-src 'self' https:\/\/dp-mcp\.arasmehmet\.com/);
  for (const hash of hashes) {
    assert.match(runtimeScriptSrc, new RegExp(`'${escapeRegExp(hash)}'`));
  }

  const htmlResponse = await applySecurityHeaders(
    new Request("https://dp.arasmehmet.com/react-vs-vue"),
    new Response(sampleHtml, {
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  );
  const responseScriptSrc = getScriptSrc(htmlResponse.headers.get("content-security-policy") ?? "");
  assert.match(responseScriptSrc, /'self'/);
  assert.doesNotMatch(responseScriptSrc, /'unsafe-inline'/);

  const fontResponse = await applySecurityHeaders(
    new Request("https://dp.arasmehmet.com/fonts/Recursive.woff2"),
    new Response("font")
  );
  assert.equal(fontResponse.headers.get("cache-control"), "public, max-age=31536000, immutable");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getScriptSrc(policy: string): string {
  return policy.match(/(?:^|;\s*)script-src ([^;]+)/)?.[1] ?? "";
}

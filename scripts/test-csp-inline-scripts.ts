import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const headers = readFileSync("public/_headers", "utf8");
const base = readFileSync("src/layouts/Base.astro", "utf8");
const notFound = readFileSync("src/pages/404.astro", "utf8");

const csp = headers.match(/Content-Security-Policy: ([^\n]+)/)?.[1];
const scriptSrc = csp?.match(/(?:^|;\s*)script-src ([^;]+)/)?.[1] ?? "";

assert.ok(csp, "CSP header must exist");
assert.match(scriptSrc, /'self'/);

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
  assert.match(scriptSrc, /'unsafe-inline'/);
}

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const headers = readFileSync("public/_headers", "utf8");
const base = readFileSync("src/layouts/Base.astro", "utf8");
const notFound = readFileSync("src/pages/404.astro", "utf8");

const csp = headers.match(/Content-Security-Policy: ([^\n]+)/)?.[1];

assert.ok(csp, "CSP header must exist");
assert.match(csp, /(?:^|;\s*)script-src 'self'(?:;|$)/);
assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);

assert.doesNotMatch(base, /<script\s+is:inline>[\s\S]*?<\/script>/);
assert.doesNotMatch(notFound, /<script[^>]*is:inline[\s\S]*?<\/script>/);

assert.match(base, /src="\/assets\/theme-init\.js"/);
assert.match(base, /src="\/assets\/site-runtime\.js"/);
assert.ok(existsSync("public/assets/theme-init.js"));
assert.ok(existsSync("public/assets/site-runtime.js"));

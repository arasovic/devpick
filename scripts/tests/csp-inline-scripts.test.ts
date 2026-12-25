import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applySecurityHeaders, inlineScriptHashes } from "../../functions/lib/security-headers";

const headers = readFileSync("public/_headers", "utf8");
const base = readFileSync("src/layouts/Base.astro", "utf8");
const notFound = readFileSync("src/pages/404.astro", "utf8");

assert.doesNotMatch(headers, /Content-Security-Policy/);

assert.doesNotMatch(base, /<script\s+is:inline>[\s\S]*?<\/script>/);
assert.doesNotMatch(notFound, /<script[^>]*is:inline[\s\S]*?<\/script>/);

assert.match(base, /src="\/assets\/theme-init\.js"/);
assert.match(base, /src="\/assets\/site-runtime\.js"/);
assert.ok(existsSync("public/assets/theme-init.js"));
assert.ok(existsSync("public/assets/site-runtime.js"));

const sha256 = (text: string) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
const webMcp = readFileSync("src/components/WebMCPProvider.astro", "utf8").match(
  /<script is:inline>([\s\S]*)<\/script>/
)?.[1];
assert.ok(webMcp);
assert.equal(sha256(webMcp), inlineScriptHashes.webMcpProvider);

const leaked = "window.leaked = true;";
const listedPage = [
  '<script type="application/ld+json">{"@context":"https://schema.org"}</script>',
  '<script src="/assets/site-runtime.js"></script>',
  `<script>${webMcp}</script>`,
].join("");
const leakedPage = `${listedPage}<script>${leaked}</script>`;

const response = applySecurityHeaders(
  new Request("https://dp.arasmehmet.com/react-vs-vue"),
  new Response(leakedPage, { headers: { "content-type": "text/html; charset=utf-8" } })
);
const policy = response.headers.get("content-security-policy") ?? "";
const scriptSrc = policy.match(/(?:^|; )script-src ([^;]+)/)?.[1].split(" ");
assert.deepEqual(scriptSrc, [
  "'self'",
  ...Object.values(inlineScriptHashes).map((hash) => `'${hash}'`),
]);
assert.ok(!scriptSrc.includes(`'${sha256(leaked)}'`));
assert.match(policy, /connect-src 'self' https:\/\/dp-mcp\.arasmehmet\.com/);
assert.equal(await response.text(), leakedPage);

const workspace = mkdtempSync(join(tmpdir(), "devpick-csp-"));
const verify = (page: string) => {
  writeFileSync(join(workspace, "dist/pkg/react.html"), page);
  return spawnSync(
    process.execPath,
    [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/verify-inline-scripts.ts")],
    { cwd: workspace, encoding: "utf8" }
  );
};
try {
  mkdirSync(join(workspace, "dist/pkg"), { recursive: true });

  const listed = verify(listedPage);
  assert.equal(listed.status, 0, listed.stderr);

  for (const attributes of ["", ' data-src="/x.js"', ' type="module"']) {
    const unlisted = verify(`${listedPage}<script${attributes}>${leaked}</script>`);
    assert.equal(unlisted.status, 1, attributes);
    assert.ok(unlisted.stderr.includes(sha256(leaked)), unlisted.stderr);
    assert.match(unlisted.stderr, /pkg\/react\.html: window\.leaked/);
  }
} finally {
  rmSync(workspace, { recursive: true });
}

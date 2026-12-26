import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inlineScriptHashes } from "../functions/lib/security-headers";

const dist = "dist";
const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi;
const allowed = new Set<string>(Object.values(inlineScriptHashes));
const unlisted = new Map<string, string>();

const pages = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((path) =>
  path.endsWith(".html")
);
if (pages.length === 0) throw new Error(`${dist} has no HTML pages`);

for (const page of pages) {
  for (const [, attributes, body] of readFileSync(join(dist, page), "utf8").matchAll(
    scriptPattern
  )) {
    if (!body || attributes.trim() === 'type="application/ld+json"') continue;
    const hash = `sha256-${createHash("sha256").update(body).digest("base64")}`;
    if (allowed.has(hash) || unlisted.has(hash)) continue;
    unlisted.set(hash, `${page}: ${body.trim().slice(0, 120)}`);
  }
}

for (const [hash, example] of unlisted) {
  process.stderr.write(`Inline script not in inlineScriptHashes: ${hash}\n  ${example}\n`);
}
if (unlisted.size > 0) process.exit(1);
process.stdout.write(`Inline scripts verified on ${pages.length} pages\n`);

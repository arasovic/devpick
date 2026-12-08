import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const providerPath = "src/components/WebMCPProvider.astro";
assert.equal(existsSync(providerPath), true);

const source = readFileSync(providerPath, "utf8");
const layout = readFileSync("src/layouts/Base.astro", "utf8");

assert.match(layout, /import WebMCPProvider from "\.\.\/components\/WebMCPProvider\.astro"/);
assert.match(layout, /<WebMCPProvider \/>/);

assert.match(source, /document\.modelContext/);
assert.match(source, /navigator\.modelContext/);
assert.ok(source.indexOf("document.modelContext") < source.indexOf("navigator.modelContext"));
assert.match(source, /registerTool/);
assert.match(source, /provideContext/);
assert.match(source, /https:\/\/dp-mcp\.arasmehmet\.com\/mcp/);
assert.match(source, /"tools\/call"/);
assert.match(source, /text\/event-stream/);
assert.match(source, /application\/json/);
assert.doesNotMatch(source, /\/tools\//);
for (const toolName of [
  "search-packages",
  "compare-packages",
  "get-package-stats",
  "get-trending",
  "get-package-details",
]) {
  assert.match(source, new RegExp(escapeRegExp(toolName)));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

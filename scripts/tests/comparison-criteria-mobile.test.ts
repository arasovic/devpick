import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const comparison = readFileSync("src/pages/[comparison].astro", "utf8");

assert.match(comparison, /<dl class="sm:hidden border-y border-rule-strong dark:border-bone">/);
assert.match(comparison, /<div class="hidden sm:block overflow-x-auto">/);
assert.match(comparison, /py-4 last:border-b-0/);
assert.match(comparison, /text-\[11px\] tracking-\[0\.12em\] uppercase text-amber mb-3/);
assert.match(comparison, /<dd class="grid gap-3">/);
assert.match(comparison, /border-l-2 pl-3/);
assert.match(comparison, /break-words/);
assert.match(comparison, /\{c\.winner === "a" && <span class="ml-1 text-go">✓<\/span>\}/);
assert.match(comparison, /\{c\.winner === "b" && <span class="ml-1 text-go">✓<\/span>\}/);

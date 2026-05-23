import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("public/assets/site-runtime.js", "utf8");

assert.match(source, /engaged_session/);
assert.match(source, /content_scroll/);
assert.match(source, /window\.setTimeout\([\s\S]*10000/);
assert.match(source, /document\.addEventListener\(\s*"scroll"/);
assert.match(source, /document\.visibilityState === "visible"/);

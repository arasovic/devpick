import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

assert.equal(existsSync("src/pages/build-info.json.ts"), false);

for (const file of ["astro.config.ts", "public/_headers"]) {
  assert.doesNotMatch(readFileSync(file, "utf8"), /build-info\.json/);
}

import assert from "node:assert/strict";
import { onRequest } from "../../functions/build-info.json.ts";

const response = await onRequest({
  request: new Request("https://dp.arasmehmet.com/build-info.json"),
  params: {},
  env: {},
});

assert.equal(response.status, 404);
assert.equal(response.headers.get("cache-control"), "no-store");
assert.equal(response.headers.get("x-robots-tag"), "noindex");
assert.equal(await response.text(), "Not Found");

console.log("build-info tombstone test passed");

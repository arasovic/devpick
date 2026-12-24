import assert from "node:assert/strict";
import { extractCriteria } from "../../src/lib/comparison-criteria";

assert.deepEqual(extractCriteria({ speed: { a: "fast", b: "slow" } }), {
  speed: { a: "fast", b: "slow" },
});

assert.deepEqual(extractCriteria({ speed: { a: "fast", b: "slow", winner: "a" } }), {
  speed: { a: "fast", b: "slow" },
});

assert.deepEqual(
  extractCriteria({
    criteria: {
      maturity: { a: "older", b: "newer", winner: "tie" },
      invalid: { a: "left", winner: "a" },
    },
  }),
  {
    maturity: { a: "older", b: "newer" },
  }
);

assert.equal(
  extractCriteria({
    criteria: {
      invalid: { a: "left", b: 1 },
    },
  }),
  null
);

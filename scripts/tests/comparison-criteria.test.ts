import assert from "node:assert/strict";
import { extractCriteria } from "../../src/lib/comparison-criteria";

assert.deepEqual(extractCriteria({ speed: { a: "fast", b: "slow", winner: "a" } }), {
  speed: { a: "fast", b: "slow", winner: "a" },
});

assert.deepEqual(
  extractCriteria({
    criteria: {
      maturity: { a: "older", b: "newer", winner: "tie" },
      invalid: { a: "left", b: "right", winner: "left" },
    },
  }),
  {
    maturity: { a: "older", b: "newer", winner: "tie" },
  }
);

assert.equal(
  extractCriteria({
    criteria: {
      invalid: { a: "left", b: "right", winner: "left" },
    },
  }),
  null
);

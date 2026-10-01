import assert from "node:assert/strict";
import { delay, runWithConcurrency } from "../lib/api";

let inFlight = 0;
let peakInFlight = 0;
const seen: number[] = [];
await runWithConcurrency([5, 1, 3, 2, 4, 1, 2], 3, async (ms, index) => {
  inFlight++;
  peakInFlight = Math.max(peakInFlight, inFlight);
  await delay(ms);
  seen.push(index);
  inFlight--;
});
assert.equal(peakInFlight, 3);
assert.deepEqual(
  [...seen].sort((a, b) => a - b),
  [0, 1, 2, 3, 4, 5, 6]
);

await runWithConcurrency([], 4, async () => assert.fail("must not run for empty input"));

await assert.rejects(
  runWithConcurrency([1, 2, 3], 2, async (value) => {
    if (value === 2) throw new Error("stop");
  }),
  /stop/
);

import assert from "node:assert/strict";
import {
  chunkCandidatesByCategory,
  parseEvaluationOptions,
  selectEvaluationDecisions,
  type EvaluationDecision,
} from "../lib/discovery/evaluation-selection";

assert.deepEqual(parseEvaluationOptions([], undefined, 3), { dryRun: false, maxApprove: 3 });
assert.deepEqual(parseEvaluationOptions(["--", "--dry-run", "--max", "2"], "4", 3), {
  dryRun: true,
  maxApprove: 2,
});
for (const [args, env] of [
  [["--max"], undefined],
  [["--max", "NaN"], undefined],
  [["--max", "3junk"], undefined],
  [["--max", "0"], undefined],
  [["--max", "9".repeat(400)], undefined],
  [["--max", "3", "--max", "2"], undefined],
  [["--dry-rnu"], undefined],
  [[], "NaN"],
  [[], "9".repeat(400)],
] as [string[], string | undefined][]) {
  assert.throws(() => parseEvaluationOptions(args, env, 3));
}

const approve = (name: string, score: number, categoryOverride?: string): EvaluationDecision => ({
  name,
  decision: "approve",
  score,
  reasoning: `${name} reasoning`,
  ...(categoryOverride ? { categoryOverride } : {}),
});

const capacitySelection = selectEvaluationDecisions(
  [approve("second", 80), approve("first", 90)],
  [
    { name: "first", suggestedCategory: "queue" },
    { name: "second", suggestedCategory: "queue" },
  ],
  new Map([["queue", 11]]),
  70,
  3
);
assert.deepEqual(
  capacitySelection.approved.map((decision) => decision.name),
  ["first"]
);
assert.deepEqual(
  capacitySelection.rejected.map((decision) => decision.name),
  ["second"]
);
assert.match(capacitySelection.rejected[0].reasoning, /12-package limit/);

const deferredSelection = selectEvaluationDecisions(
  [approve("a", 90), approve("b", 89), approve("c", 88), approve("d", 87)],
  ["a", "b", "c", "d"].map((name) => ({ name, suggestedCategory: name })),
  new Map([
    ["a", 1],
    ["b", 1],
    ["c", 1],
    ["d", 1],
  ]),
  70,
  3
);
assert.deepEqual(
  deferredSelection.approved.map((decision) => decision.name),
  ["a", "b", "c"]
);
assert.deepEqual(
  deferredSelection.deferred.map((decision) => decision.name),
  ["d"]
);

const overrideSelection = selectEvaluationDecisions(
  [approve("override", 95, "auth")],
  [{ name: "override", suggestedCategory: "queue" }],
  new Map([
    ["queue", 1],
    ["auth", 1],
  ]),
  70,
  3
);
assert.equal(overrideSelection.approved.length, 0);
assert.match(overrideSelection.rejected[0].reasoning, /out-of-target/);

const qualitySelection = selectEvaluationDecisions(
  [approve("low", 69), { ...approve("blocked", 99), decision: "blocklist" }],
  [
    { name: "low", suggestedCategory: "queue" },
    { name: "blocked", suggestedCategory: "queue" },
  ],
  new Map([["queue", 1]]),
  70,
  3
);
assert.deepEqual(
  qualitySelection.rejected.map((decision) => decision.name),
  ["low"]
);
assert.deepEqual(
  qualitySelection.blocklisted.map((decision) => decision.name),
  ["blocked"]
);

const largeBatch = new Map<string, string[]>([
  ["queue", Array.from({ length: 25 }, (_, index) => `queue-${index}`)],
  ["cache", Array.from({ length: 9 }, (_, index) => `cache-${index}`)],
  ["date", Array.from({ length: 7 }, (_, index) => `date-${index}`)],
]);
const largeBatchChunks = chunkCandidatesByCategory(largeBatch, 20);
const chunkNames = largeBatchChunks.map((chunk) => [...chunk.values()].flat());
assert.deepEqual(
  chunkNames.map((names) => names.length),
  [20, 20, 1]
);
assert.deepEqual(chunkNames.flat(), [...largeBatch.values()].flat());
assert.deepEqual(
  largeBatchChunks.map((chunk) => [...chunk.keys()]),
  [["queue"], ["queue", "cache", "date"], ["date"]]
);
assert.deepEqual(chunkCandidatesByCategory(new Map(), 20), []);

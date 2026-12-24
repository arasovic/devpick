import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_MAX_APPROVE,
  MAX_CANDIDATES_PER_CALL,
  MIN_SCORE,
} from "../lib/discovery/evaluation-selection";
import {
  DEFAULT_BAKEOFF_MODELS,
  buildBatchChunks,
  evaluateChunkResponse,
  evaluationFixtureSchema,
  historicalVerdicts,
  parseBakeoffOptions,
  projectedChunkCost,
  summarizeRun,
  type ChunkAttempt,
} from "../lib/discovery/evaluation-bakeoff";

assert.equal(MIN_SCORE, 70);
assert.equal(DEFAULT_MAX_APPROVE, 3);
assert.equal(MAX_CANDIDATES_PER_CALL, 20);

const fixture = evaluationFixtureSchema.parse(
  JSON.parse(await readFile("scripts/tests/fixtures/evaluation-bakeoff-w43.json", "utf8"))
);
const [pr22, pr25] = fixture.batches;
assert.equal(pr22.id, "w43-pr22");
assert.equal(pr25.id, "w43-pr25");
assert.equal(pr22.candidates.length, 14);
assert.equal(pr25.candidates.length, 41);
assert.deepEqual(pr22.human, {
  "flat-cache": "reject",
  highcharts: "approve",
  "cache-manager": "approve",
});
assert.deepEqual(pr25.human, {
  pixelmatch: "reject",
  "@logtape/logtape": "approve",
  "@carbon/icons-react": "approve",
});

const pr22Chunks = buildBatchChunks(pr22);
const pr25Chunks = buildBatchChunks(pr25);
assert.deepEqual(
  pr22Chunks.map((chunk) => chunk.names.length),
  [14]
);
assert.deepEqual(
  pr25Chunks.map((chunk) => chunk.names.length),
  [20, 20, 1]
);
assert.deepEqual(pr25Chunks[2].names, ["pixelmatch"]);
for (const chunk of [...pr22Chunks, ...pr25Chunks]) {
  assert.equal(chunk.maxTokens, chunk.names.length * 100 + 200);
}

const historical = fixture.batches.flatMap(historicalVerdicts);
assert.deepEqual(
  historical.filter((entry) => entry.selected).map((entry) => entry.name),
  [
    "cache-manager",
    "flat-cache",
    "highcharts",
    "@carbon/icons-react",
    "@logtape/logtape",
    "pixelmatch",
  ]
);

const slugs = new Set(fixture.allCategories.map((category) => category.slug));
const names = pr25Chunks[0].names;
const decision = (name: string, score = 50) => ({
  name,
  decision: score >= 70 ? "approve" : "reject",
  score,
  reasoning: "fixture",
});

const valid = evaluateChunkResponse(
  JSON.stringify({ decisions: names.map((name) => decision(name)), summary: "ok" }),
  names,
  slugs
);
assert.equal(valid.schemaValid, true);
assert.deepEqual([valid.unknownNames, valid.duplicateNames, valid.missingNames], [[], [], []]);

const unfaithful = evaluateChunkResponse(
  JSON.stringify({
    decisions: [
      ...names.slice(0, -1).map((name) => decision(name)),
      decision(names[0]),
      decision("rc-notification"),
    ],
    summary: "bad",
  }),
  names,
  slugs
);
assert.equal(unfaithful.schemaValid, false);
assert.deepEqual(unfaithful.unknownNames, ["rc-notification"]);
assert.deepEqual(unfaithful.duplicateNames, [names[0]]);
assert.deepEqual(unfaithful.missingNames, [names.at(-1)]);

const truncated = evaluateChunkResponse('{"decisions":[{"name":', names, slugs);
assert.equal(truncated.schemaValid, false);
assert.equal(evaluateChunkResponse(null, names, slugs).error, "Empty response");

const approveAll = (chunkNames: string[], score: number): ChunkAttempt => ({
  batchId: "",
  names: chunkNames,
  finishReason: "stop",
  evaluation: evaluateChunkResponse(
    JSON.stringify({ decisions: chunkNames.map((name) => decision(name, score)), summary: "" }),
    chunkNames,
    slugs
  ),
  promptTokens: 1,
  completionTokens: 1,
  reasoningTokens: 0,
  observedCost: 0.001,
});
const attempts = [...pr22Chunks, ...pr25Chunks].map((chunk) => ({
  ...approveAll(chunk.names, chunk.names.includes("pixelmatch") ? 90 : 40),
  batchId: chunk.batchId,
}));
const { metrics } = summarizeRun({
  label: "fixture",
  repeat: 1,
  fixture,
  attempts,
  baseline: null,
});
assert.deepEqual(metrics.eligible, ["pixelmatch"]);
assert.equal(metrics.humanHits, "1/6");
assert.deepEqual(metrics.humanMisses.sort(), [
  "@carbon/icons-react",
  "@logtape/logtape",
  "cache-manager",
  "highcharts",
  "pixelmatch",
]);
assert.deepEqual(metrics.bands, [54, 0, 0, 1]);
assert.equal(metrics.watchScores.pixelmatch, 90);

assert.deepEqual(
  parseBakeoffOptions([]).variants.map((variant) => variant.model),
  DEFAULT_BAKEOFF_MODELS
);
assert.equal(parseBakeoffOptions([]).approved, false);
assert.deepEqual(parseBakeoffOptions(["--models=openai/gpt-6-luna@low"]).variants, [
  { label: "openai/gpt-6-luna@low", model: "openai/gpt-6-luna", reasoningEffort: "low" },
]);
assert.throws(() => parseBakeoffOptions(["--yes"]), /requires --max-cost/);
assert.throws(() => parseBakeoffOptions(["--yes", "--max-cost=1.01"]), /<=1.00/);
assert.throws(
  () => parseBakeoffOptions(["--models=openai/unpriced"]),
  /no approved bake-off price/
);
assert.throws(
  () => parseBakeoffOptions(["--models=openai/gpt-6-luna@max"]),
  /Unknown reasoning effort/
);
assert.throws(() => parseBakeoffOptions(["--repeats=4"]), /1 to 3/);

const fullPassCost = DEFAULT_BAKEOFF_MODELS.reduce(
  (total, model) =>
    total +
    [...pr22Chunks, ...pr25Chunks].reduce(
      (sum, chunk) => sum + projectedChunkCost(chunk, model),
      0
    ),
  0
);
assert.ok(fullPassCost < 0.5, `default pass projected $${fullPassCost.toFixed(4)}`);

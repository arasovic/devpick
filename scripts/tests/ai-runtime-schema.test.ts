import assert from "node:assert/strict";
import { z } from "zod";
import {
  categoryClassificationSchema,
  comparisonContentSchema,
  createEvaluationResponseSchema,
  groundingClaimSchema,
  groundingVerificationSchema,
} from "../lib/ai-response-schemas";
import {
  assertRequestBudget,
  BudgetExceededError,
  callModel,
  estimateCost,
  getModelPricing,
  getUsageStats,
  parseTrackedResponse,
  parseValidatedJson,
} from "../lib/openai";

const valueSchema = z.object({ value: z.number().int() });
assert.deepEqual(getModelPricing("openai/gpt-5.6-luna"), {
  input: 0.2 / 1_000_000,
  output: 1.2 / 1_000_000,
});
assert.throws(() => getModelPricing("unknown/model"), /Missing pricing/);
assert.throws(() => estimateCost(1000, 1000, "unknown/model"), /Missing pricing/);
assert.doesNotThrow(() => assertRequestBudget(1_000, 100, "google/gemini-2.5-flash-lite"));
assert.throws(
  () => assertRequestBudget(100_000_000, 10_000_000, "openai/gpt-5.6-luna"),
  BudgetExceededError
);
assert.deepEqual(parseValidatedJson('{"value":1}', valueSchema), { value: 1 });
assert.deepEqual(parseValidatedJson('{"value":1,}', valueSchema), { value: 1 });
assert.throws(() => parseValidatedJson('{"value":"1"}', valueSchema), /schema invalid/);
assert.throws(
  () => parseValidatedJson('{"value":1}, "extra": {"winner": "a"}}', valueSchema),
  /AI response JSON malformed: .*position 11.*extra/
);

const usageBeforeInvalidResponse = getUsageStats();
assert.throws(
  () =>
    parseTrackedResponse(
      "google/gemini-2.5-flash-lite",
      '{"value":"invalid"}',
      { prompt_tokens: 100, completion_tokens: 50 },
      valueSchema
    ),
  /schema invalid/
);

const groundingClaim = {
  packageName: "@rslint/core",
  claim: "Rslint uses typescript-go for typed linting.",
  evidence: "Powered by typescript-go",
};
assert.deepEqual(groundingClaimSchema.parse(groundingClaim), groundingClaim);
assert.throws(() => groundingClaimSchema.parse({ ...groundingClaim, evidence: "" }));
assert.deepEqual(
  groundingVerificationSchema.parse({ supported: true, claims: [groundingClaim], violations: [] }),
  { supported: true, claims: [groundingClaim], violations: [] }
);
assert.throws(() =>
  groundingVerificationSchema.parse({
    supported: true,
    claims: [groundingClaim],
    violations: ["Unsupported claim"],
  })
);
assert.throws(() => comparisonContentSchema.parse({ verdict: "Verdict", criteria: {} }));
const usageAfterInvalidResponse = getUsageStats();
assert.equal(usageAfterInvalidResponse.promptTokens - usageBeforeInvalidResponse.promptTokens, 100);
assert.equal(
  usageAfterInvalidResponse.completionTokens - usageBeforeInvalidResponse.completionTokens,
  50
);
const usageBeforeLuna = getUsageStats();
assert.throws(
  () =>
    parseTrackedResponse(
      "openai/gpt-5.6-luna",
      '{"value":"invalid"}',
      { prompt_tokens: 100, completion_tokens: 50 },
      valueSchema
    ),
  /schema invalid/
);
const usageAfterLuna = getUsageStats();
assert.ok(
  Math.abs(
    usageAfterLuna.totalCost -
      usageBeforeLuna.totalCost -
      (100 * (0.2 / 1_000_000) + 50 * (1.2 / 1_000_000))
  ) < 1e-12
);

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () =>
  new Response(
    JSON.stringify({
      id: "truncated",
      object: "chat.completion",
      created: 0,
      model: "openai/gpt-6-luna",
      choices: [
        {
          index: 0,
          finish_reason: "length",
          message: { role: "assistant", content: '{"value":1' },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  )) as typeof fetch;
const usageBeforeTruncation = getUsageStats();
try {
  await assert.rejects(
    callModel("system", "user", 20, valueSchema, {
      model: "openai/gpt-6-luna",
      baseURL: "https://truncation.test/api/v1",
      apiKey: "test-key",
    }),
    /Output truncated at max_tokens=20/
  );
} finally {
  globalThis.fetch = originalFetch;
}
assert.equal(getUsageStats().completionTokens - usageBeforeTruncation.completionTokens, 20);

assert.throws(
  () =>
    parseTrackedResponse(
      "google/gemini-2.5-flash-lite",
      '{"value":1}',
      { prompt_tokens: 0, completion_tokens: 4_000_000 },
      valueSchema
    ),
  BudgetExceededError
);

assert.deepEqual(categoryClassificationSchema.parse({ category: "charts", confidence: "high" }), {
  category: "charts",
  confidence: "high",
});
assert.throws(
  () => categoryClassificationSchema.parse({ category: "charts", confidence: "certain" }),
  /Invalid option/
);

const evaluationSchema = createEvaluationResponseSchema(
  new Set(["alpha", "beta"]),
  new Set(["charts", "testing"])
);
const validEvaluation = {
  decisions: [
    { name: "alpha", decision: "approve", score: 82, reasoning: "Distinct use case" },
    {
      name: "beta",
      decision: "reject",
      score: 40,
      reasoning: "Insufficient differentiation",
      categoryOverride: "testing",
    },
  ],
  summary: "One approved and one rejected.",
};
assert.deepEqual(evaluationSchema.parse(validEvaluation), validEvaluation);

const validCrossCategoryEvaluation = {
  decisions: [
    {
      name: "alpha",
      decision: "approve",
      score: 82,
      reasoning: "The candidate belongs in validation",
      categoryOverride: "testing",
    },
  ],
  summary: "The candidate needs a category override.",
};
assert.deepEqual(
  evaluationSchema.parse(validCrossCategoryEvaluation),
  validCrossCategoryEvaluation
);

for (const invalid of [
  { ...validEvaluation, decisions: [{ ...validEvaluation.decisions[0], score: "82" }] },
  { ...validEvaluation, decisions: [{ ...validEvaluation.decisions[0], score: 101 }] },
  { ...validEvaluation, decisions: [{ ...validEvaluation.decisions[0], decision: "maybe" }] },
  { ...validEvaluation, decisions: [{ ...validEvaluation.decisions[0], name: "unknown" }] },
  {
    ...validEvaluation,
    decisions: [validEvaluation.decisions[0], { ...validEvaluation.decisions[0] }],
  },
  {
    ...validEvaluation,
    decisions: [{ ...validEvaluation.decisions[0], categoryOverride: "unknown-category" }],
  },
]) {
  assert.throws(() => evaluationSchema.parse(invalid));
}

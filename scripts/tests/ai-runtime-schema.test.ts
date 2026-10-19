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
  estimateCost,
  getModelPricing,
  getUsageStats,
  parseTrackedResponse,
  parseValidatedJson,
} from "../lib/openai";
import { resolveRolePolicy } from "../lib/ai-overrides";

assert.deepEqual(resolveRolePolicy("fact_extractor", "dry-run"), {
  ok: false,
  code: "role_policy_unconfigured",
});
assert.throws(() => resolveRolePolicy("fact_extractor", "execution"), /Role policy unconfigured/);

const valueSchema = z.object({ value: z.number().int() });
assert.deepEqual(getModelPricing("openai/gpt-5.6-luna"), {
  input: 0.1 / 1_000_000,
  output: 0.6 / 1_000_000,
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
      (100 * (0.1 / 1_000_000) + 50 * (0.6 / 1_000_000))
  ) < 1e-12
);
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

import assert from "node:assert/strict";
import { z } from "zod";
import { groundingVerificationSchema } from "../lib/ai-response-schemas";
import {
  VERIFIER_CANDIDATES,
  buildOpenRouterRequest,
  buildStrictResponseFormat,
  createOpenRouterClient,
} from "../lib/ai-canary-openrouter";

const generatedSchema = z.toJSONSchema(groundingVerificationSchema);
assert.equal(generatedSchema.type, "object");
assert.equal(generatedSchema.additionalProperties, false);
assert.deepEqual(generatedSchema.required, ["supported", "claims", "violations"]);

const responseFormat = buildStrictResponseFormat(
  "grounding_verification",
  groundingVerificationSchema
);
assert.equal(responseFormat.type, "json_schema");
assert.equal(responseFormat.json_schema.name, "grounding_verification");
assert.equal(responseFormat.json_schema.strict, true);
assert.equal(responseFormat.json_schema.schema.additionalProperties, false);
assert.doesNotMatch(
  JSON.stringify(responseFormat.json_schema.schema),
  /\$schema|maxItems|minLength|maxLength/
);

const preflight = {
  model: "google/gemini-3.1-flash-lite",
  requestedParameters: ["max_tokens", "response_format", "structured_outputs"],
  reasoningEffort: "medium" as const,
  approvedMaxPrice: { prompt: 0.00000025, completion: 0.0000015 },
  conservativePrice: { prompt: 0.00000025, completion: 0.0000015 },
  inputTokens: 1_000,
  maxOutputTokens: 1_200,
  eligibleEndpoints: [
    {
      name: "Google | google/gemini-3.1-flash-lite-20260507",
      providerName: "Google",
      modelId: "google/gemini-3.1-flash-lite",
      contextLength: 1_048_576,
      maxCompletionTokens: 65_536,
      supportedParameters: [
        "max_tokens",
        "reasoning_effort",
        "response_format",
        "structured_outputs",
      ],
      pricing: { prompt: 0.00000025, completion: 0.0000015 },
    },
  ],
};

const request = buildOpenRouterRequest({
  preflight,
  system: "Verify claims.",
  user: "Grounded input.",
  responseSchemaName: "grounding_verification",
  responseSchema: groundingVerificationSchema,
});
assert.equal(request.model, "google/gemini-3.1-flash-lite");
assert.equal(request.max_tokens, 1_200);
assert.equal(request.reasoning_effort, "medium");
assert.equal(request.response_format.type, "json_schema");
assert.equal(request.response_format.json_schema.strict, true);
assert.equal(request.provider.require_parameters, true);
assert.deepEqual(request.provider.max_price, {
  prompt: 0.25,
  completion: 1.5,
});

const requestWithoutEffort = buildOpenRouterRequest({
  preflight: { ...preflight, reasoningEffort: null },
  system: "Verify claims.",
  user: "Grounded input.",
  responseSchemaName: "grounding_verification",
  responseSchema: groundingVerificationSchema,
});
assert.equal("reasoning_effort" in requestWithoutEffort, false);

assert.throws(
  () =>
    buildOpenRouterRequest({
      preflight: { ...preflight, model: "different/model" },
      system: "Verify claims.",
      user: "Grounded input.",
      responseSchemaName: "grounding_verification",
      responseSchema: groundingVerificationSchema,
    }),
  /eligible endpoint/i
);

const client = createOpenRouterClient("test-key");
assert.equal(client.maxRetries, 0);
assert.equal(client.timeout, 60_000);
assert.equal(client.baseURL, "https://openrouter.ai/api/v1");

assert.deepEqual(VERIFIER_CANDIDATES, [
  { model: "google/gemini-3.1-flash-lite", reasoningEffort: "medium" },
  { model: "anthropic/claude-haiku-4.5", reasoningEffort: null },
  { model: "qwen/qwen3.7-plus", reasoningEffort: null },
]);

assert.throws(
  () => buildStrictResponseFormat("invalid name", z.object({ ok: z.boolean() })),
  /schema name/i
);

process.stdout.write("AI canary OpenRouter tests passed\n");

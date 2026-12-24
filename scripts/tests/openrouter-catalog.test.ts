import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  assertCatalogPreflight,
  openRouterEndpointsResponseSchema,
  openRouterModelsResponseSchema,
  summarizeCatalogSnapshot,
} from "../lib/ai/openrouter-catalog";

const fixtureDirectory = "scripts/tests/fixtures/openrouter";
const fixtureHashes = new Map([
  ["models-2026-08-08.json", "b808685e6438463d6fb5590fefa3503c65ecb6ffab1e6de0916f48bc4bfb8ad2"],
  [
    "gemini-3.1-flash-lite-endpoints-2026-08-08.json",
    "2c056cda77a1eac30c73484b637d094a07708cf5def09dbf46733b0324d975d9",
  ],
  [
    "claude-haiku-4.5-endpoints-2026-08-08.json",
    "a3848c838d131ea559e3ee076469ebfe0fe285a9947a225df97db2e87189b21a",
  ],
  [
    "qwen3.7-plus-endpoints-2026-08-08.json",
    "dcc1bea6f4fe89463dabeb4d25fccc4538365db81658defcd652a7d89a7644ad",
  ],
]);
for (const [filename, expectedHash] of fixtureHashes) {
  const text = readFileSync(`${fixtureDirectory}/${filename}`, "utf8");
  assert.equal(createHash("sha256").update(text).digest("hex"), expectedHash);
  assert.doesNotMatch(text, /"(?:apiKey|authorization|cookie|password|secret|token)"\s*:/iu);
}

const models = JSON.parse(readFileSync(`${fixtureDirectory}/models-2026-08-08.json`, "utf8"));
const geminiEndpoints = JSON.parse(
  readFileSync(`${fixtureDirectory}/gemini-3.1-flash-lite-endpoints-2026-08-08.json`, "utf8")
);
const claudeEndpoints = JSON.parse(
  readFileSync(`${fixtureDirectory}/claude-haiku-4.5-endpoints-2026-08-08.json`, "utf8")
);
const qwenEndpoints = JSON.parse(
  readFileSync(`${fixtureDirectory}/qwen3.7-plus-endpoints-2026-08-08.json`, "utf8")
);

assert.equal(openRouterModelsResponseSchema.parse(models).data.length, 3);
assert.equal(openRouterEndpointsResponseSchema.parse(geminiEndpoints).data.endpoints.length, 7);
assert.equal(openRouterEndpointsResponseSchema.parse(claudeEndpoints).data.endpoints.length, 7);
assert.equal(openRouterEndpointsResponseSchema.parse(qwenEndpoints).data.endpoints.length, 1);

const nullCompletionEndpoint = structuredClone(geminiEndpoints);
nullCompletionEndpoint.data.endpoints[0].max_completion_tokens = null;
assert.equal(
  openRouterEndpointsResponseSchema.parse(nullCompletionEndpoint).data.endpoints[0]
    .max_completion_tokens,
  null
);

const baseInput = {
  models,
  endpoints: geminiEndpoints,
  model: "google/gemini-3.1-flash-lite",
  requiredParameters: ["max_tokens", "response_format", "structured_outputs"] as const,
  inputTokens: 8_000,
  maxOutputTokens: 4_000,
  maxPrice: { prompt: 0.00000025, completion: 0.0000015 },
  reasoningEffort: "medium" as const,
};

const gemini = assertCatalogPreflight(baseInput);
assert.equal(gemini.model, "google/gemini-3.1-flash-lite");
assert.equal(gemini.eligibleEndpoints.length, 4);
assert.deepEqual(gemini.conservativePrice, {
  prompt: 0.00000025,
  completion: 0.0000015,
});
assert.equal(gemini.reasoningEffort, "medium");
assert.equal(
  assertCatalogPreflight({ ...baseInput, endpoints: nullCompletionEndpoint }).eligibleEndpoints
    .length,
  3
);

const claude = assertCatalogPreflight({
  ...baseInput,
  endpoints: claudeEndpoints,
  model: "anthropic/claude-haiku-4.5",
  maxPrice: { prompt: 0.000001, completion: 0.000005 },
  reasoningEffort: null,
});
assert.equal(claude.eligibleEndpoints.length, 3);

const qwen = assertCatalogPreflight({
  ...baseInput,
  endpoints: qwenEndpoints,
  model: "qwen/qwen3.7-plus",
  maxPrice: { prompt: 0.00000032, completion: 0.00000128 },
  reasoningEffort: null,
});
assert.equal(qwen.eligibleEndpoints.length, 1);

assert.throws(
  () => assertCatalogPreflight({ ...baseInput, model: "missing/model" }),
  /missing from OpenRouter catalog/i
);

const noTextModels = structuredClone(models);
const noTextModel = noTextModels.data.find((model: { id: string }) => model.id === baseInput.model);
noTextModel.architecture.output_modalities = ["image"];
assert.throws(() => assertCatalogPreflight({ ...baseInput, models: noTextModels }), /text output/i);

const noStructuredModel = structuredClone(models);
const modelWithoutStructuredOutput = noStructuredModel.data.find(
  (model: { id: string }) => model.id === baseInput.model
);
modelWithoutStructuredOutput.supported_parameters =
  modelWithoutStructuredOutput.supported_parameters.filter(
    (parameter: string) => parameter !== "structured_outputs"
  );
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, models: noStructuredModel }),
  /model.*structured_outputs/i
);

const noStructuredEndpoint = structuredClone(geminiEndpoints);
for (const endpoint of noStructuredEndpoint.data.endpoints) {
  endpoint.supported_parameters = endpoint.supported_parameters.filter(
    (parameter: string) => parameter !== "structured_outputs"
  );
}
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, endpoints: noStructuredEndpoint }),
  /eligible endpoint/i
);

const noResponseFormatEndpoint = structuredClone(geminiEndpoints);
for (const endpoint of noResponseFormatEndpoint.data.endpoints) {
  endpoint.supported_parameters = endpoint.supported_parameters.filter(
    (parameter: string) => parameter !== "response_format"
  );
}
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, endpoints: noResponseFormatEndpoint }),
  /eligible endpoint/i
);

const insufficientContext = structuredClone(geminiEndpoints);
for (const endpoint of insufficientContext.data.endpoints) endpoint.context_length = 10_000;
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, endpoints: insufficientContext }),
  /eligible endpoint/i
);

const insufficientCompletion = structuredClone(geminiEndpoints);
for (const endpoint of insufficientCompletion.data.endpoints) {
  endpoint.max_completion_tokens = 2_000;
}
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, endpoints: insufficientCompletion }),
  /eligible endpoint/i
);

assert.throws(
  () =>
    assertCatalogPreflight({
      ...baseInput,
      maxPrice: { prompt: 0.00000001, completion: 0.00000001 },
    }),
  /eligible endpoint/i
);

const unavailableEndpoints = structuredClone(geminiEndpoints);
for (const endpoint of unavailableEndpoints.data.endpoints) endpoint.status = 1;
assert.throws(
  () => assertCatalogPreflight({ ...baseInput, endpoints: unavailableEndpoints }),
  /eligible endpoint/i
);

assert.throws(
  () =>
    assertCatalogPreflight({
      ...baseInput,
      endpoints: claudeEndpoints,
      model: "anthropic/claude-haiku-4.5",
      maxPrice: { prompt: 0.000001, completion: 0.000005 },
    }),
  /reasoning_effort/i
);

const snapshot = summarizeCatalogSnapshot({
  checkedAt: "2026-08-08T20:00:00.000Z",
  modelsUrl: "https://openrouter.ai/api/v1/models",
  endpointsUrl: "https://openrouter.ai/api/v1/models/google/gemini-3.1-flash-lite/endpoints",
  modelsResponseHash: "a".repeat(64),
  endpointsResponseHash: "b".repeat(64),
  preflight: gemini,
});
assert.equal(snapshot.eligibleEndpoints.length, 4);
assert.equal("description" in snapshot, false);
assert.equal(JSON.stringify(snapshot).includes("apiKey"), false);

process.stdout.write("OpenRouter catalog tests passed\n");

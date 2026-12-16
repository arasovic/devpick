import assert from "node:assert/strict";
import { z } from "zod";
import { groundingVerificationSchema } from "../lib/ai-response-schemas";
import { createOpenRouterClient } from "../lib/openrouter-client";

const generatedSchema = z.toJSONSchema(groundingVerificationSchema);
assert.equal(generatedSchema.type, "object");
assert.equal(generatedSchema.additionalProperties, false);
assert.deepEqual(generatedSchema.required, ["supported", "claims", "violations"]);

const client = createOpenRouterClient("test-key");
assert.equal(client.maxRetries, 0);
assert.equal(client.timeout, 60_000);
assert.equal(client.baseURL, "https://openrouter.ai/api/v1");

process.stdout.write("OpenRouter client tests passed\n");

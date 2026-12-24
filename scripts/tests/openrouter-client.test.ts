import assert from "node:assert/strict";
import { createOpenRouterClient } from "../lib/ai/openrouter-client";

const client = createOpenRouterClient("test-key");
assert.equal(client.maxRetries, 0);
assert.equal(client.timeout, 60_000);
assert.equal(client.baseURL, "https://openrouter.ai/api/v1");

process.stdout.write("OpenRouter client tests passed\n");

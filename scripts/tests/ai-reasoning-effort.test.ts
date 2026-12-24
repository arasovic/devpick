import assert from "node:assert/strict";
import { z } from "zod";
import { resolveModel, type ResolvedModel } from "../lib/ai/ai-overrides";
import { callModel } from "../lib/ai/openai";

process.env.OPENROUTER_API_KEY = "test-openrouter-key";

const evaluate = resolveModel("evaluate");
assert.equal(evaluate.model, "openai/gpt-6-sol");
assert.equal(evaluate.reasoningEffort, "none");
for (const tier of [undefined, "tier1"]) {
  const generation = resolveModel(tier);
  assert.equal(generation.model, "openai/gpt-6-luna");
  assert.equal(generation.reasoningEffort, "none");
}

async function captureRequestBody(override: ResolvedModel): Promise<string> {
  const bodies: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    bodies.push(String(init?.body));
    return new Response(
      JSON.stringify({
        id: "test",
        object: "chat.completion",
        created: 0,
        model: override.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: '{"ok":true}' },
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  try {
    await callModel("system", "user", 50, z.object({ ok: z.literal(true) }), override);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(bodies.length, 1);
  return bodies[0];
}

const baseRequest = {
  model: "openai/gpt-6-sol",
  messages: [
    { role: "system", content: "system" },
    { role: "user", content: "user" },
  ],
  response_format: { type: "json_object" },
  max_tokens: 50,
};

const plainBody = await captureRequestBody({
  model: "openai/gpt-6-sol",
  baseURL: "https://plain.test/v1",
  apiKey: "test-key",
});
assert.equal(plainBody, JSON.stringify(baseRequest));

const effortBody = await captureRequestBody({
  model: "openai/gpt-6-sol",
  baseURL: "https://effort.test/v1",
  apiKey: "test-key",
  reasoningEffort: "none",
});
assert.deepEqual(JSON.parse(effortBody), { ...baseRequest, reasoning: { effort: "none" } });

const classificationBody = JSON.parse(await captureRequestBody(resolveModel()));
assert.equal(classificationBody.model, "openai/gpt-6-luna");
assert.deepEqual(classificationBody.reasoning, { effort: "none" });

console.log("ai-reasoning-effort: ok");

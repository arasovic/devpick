import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  buildRoleRequest,
  callStructuredRole,
  MAX_ROLE_INPUT_BYTES,
  preflightRoleModel,
  RoleCallError,
  type RoleModelPolicy,
  type RoleTransportClient,
} from "../lib/ai-model-policy";

const policy: RoleModelPolicy = {
  role: "content_writer",
  model: "google/gemini-2.5-flash-lite",
  reasoningEffort: null,
  maxInputPricePerMillion: 0.1,
  maxOutputPricePerMillion: 0.4,
  maxOutputTokens: 1024,
  promptVersion: "v1",
};

{
  const models = JSON.parse(
    readFileSync("scripts/tests/fixtures/openrouter/models-2026-08-08.json", "utf8")
  );
  const endpoints = JSON.parse(
    readFileSync(
      "scripts/tests/fixtures/openrouter/gemini-3.1-flash-lite-endpoints-2026-08-08.json",
      "utf8"
    )
  );
  const urls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    return new Response(JSON.stringify(url.endsWith("/models") ? models : endpoints), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    await preflightRoleModel({
      ...policy,
      model: "google/gemini-3.1-flash-lite",
      reasoningEffort: "medium",
      maxInputPricePerMillion: 0.25,
      maxOutputPricePerMillion: 1.5,
      maxOutputTokens: 4000,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(
    urls[1],
    "https://openrouter.ai/api/v1/models/google/gemini-3.1-flash-lite/endpoints"
  );
}

const valueSchema = z.object({ ok: z.literal(true) });
const jsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: { ok: { type: "boolean", enum: [true] } },
  required: ["ok"],
};

const request = buildRoleRequest({
  policy,
  schemaName: "role_writer",
  jsonSchema,
  systemPrompt: "system",
  userPrompt: "user",
});
assert.equal(request.model, "google/gemini-2.5-flash-lite");
assert.equal(request.response_format.type, "json_schema");
assert.equal(request.response_format.json_schema.strict, true);
assert.equal(request.response_format.json_schema.schema.additionalProperties, false);
assert.equal(request.provider.require_parameters, true);
assert.deepEqual(request.provider.max_price, {
  prompt: 0.1,
  completion: 0.4,
});
assert.equal(request.max_tokens, 1024);
assert.equal("reasoning_effort" in request, false);

const reasonedRequest = buildRoleRequest({
  policy: { ...policy, reasoningEffort: "medium" },
  schemaName: "role_writer",
  jsonSchema,
  systemPrompt: "system",
  userPrompt: "user",
});
assert.equal(reasonedRequest.reasoning_effort, "medium");

assert.throws(
  () =>
    buildRoleRequest({
      policy: { ...policy, model: "" },
      schemaName: "role_writer",
      jsonSchema,
      systemPrompt: "system",
      userPrompt: "user",
    }),
  (error: unknown) => error instanceof Error
);
assert.throws(
  () =>
    buildRoleRequest({
      policy,
      schemaName: "bad name!",
      jsonSchema,
      systemPrompt: "system",
      userPrompt: "user",
    }),
  /safe identifier/
);
assert.throws(
  () =>
    buildRoleRequest({
      policy,
      schemaName: "role_writer",
      jsonSchema: { type: "object", additionalProperties: true, properties: {} },
      systemPrompt: "system",
      userPrompt: "user",
    }),
  /closed object/
);

interface FakeResponse {
  model: string;
  choices: Array<{
    message: { content: string | null };
    finish_reason: string | null;
  }>;
  usage: { prompt_tokens?: number; completion_tokens?: number; cost?: number } | null;
}

function fakeClient(response: FakeResponse): { client: RoleTransportClient; calls: () => number } {
  let calls = 0;
  return {
    client: {
      chat: {
        completions: {
          create: async () => {
            calls++;
            return response;
          },
        },
      },
    },
    calls: () => calls,
  };
}

const callInput = {
  policy,
  schemaName: "role_writer",
  jsonSchema,
  systemPrompt: "system",
  userPrompt: "user",
  schema: valueSchema,
  preflight: { eligible: true as const, catalogModelId: "google/gemini-2.5-flash-lite" },
};

{
  const client: RoleTransportClient = {
    chat: {
      completions: {
        create: async () => {
          throw Object.assign(new Error("request failed"), { status: 429 });
        },
      },
    },
  };
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) =>
      error instanceof RoleCallError &&
      error.code === "transport_error" &&
      error.transportStatus === 429
  );
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  const bulkySchema = {
    type: "object",
    additionalProperties: false,
    properties: { field: { type: "string", description: "x".repeat(2000) } },
    required: ["field"],
  };
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      jsonSchema: bulkySchema,
      maxInputBytes: 30,
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) => error instanceof RoleCallError && error.code === "input_limit_exceeded"
  );
  assert.equal(calls(), 0);
}

{
  const events: string[] = [];
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.00012 },
  });
  const result = await callStructuredRole({
    ...callInput,
    reserveBudget: (worstCaseCost) => {
      events.push(`reserve:${worstCaseCost}`);
    },
    client,
  });
  assert.deepEqual(events, [
    `reserve:${(MAX_ROLE_INPUT_BYTES / 1_000_000) * 0.1 + (1024 / 1_000_000) * 0.4}`,
  ]);
  assert.deepEqual(result, {
    data: { ok: true },
    model: "google/gemini-2.5-flash-lite",
    responseModel: "google/gemini-2.5-flash-lite",
    usage: { promptTokens: 100, completionTokens: 50, cost: 0.00012 },
    finishReason: "stop",
  });
  assert.equal(calls(), 1);
}

{
  const events: string[] = [];
  const { client } = fakeClient({
    model: "gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  const result = await callStructuredRole({
    ...callInput,
    reserveBudget: (worstCaseCost) => {
      events.push(`reserve:${worstCaseCost}`);
    },
    client,
  });
  assert.equal(result.responseModel, "gemini-2.5-flash-lite");
  assert.equal(events.length, 1);
}

{
  let reserved = -1;
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":false}' }, finish_reason: "length" }],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.00012 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: (worstCaseCost) => {
        reserved = worstCaseCost;
      },
      client,
    }),
    (error: unknown) => {
      if (!(error instanceof RoleCallError)) return false;
      const diagnostic = error as RoleCallError & {
        schemaIssues?: Array<{ path: string; code: string }>;
        finishReason?: string | null;
      };
      return (
        error.code === "schema_invalid" &&
        error.cost === 0.00012 &&
        diagnostic.finishReason === "length" &&
        JSON.stringify(diagnostic.schemaIssues) ===
          JSON.stringify([{ path: "ok", code: "invalid_value" }])
      );
    }
  );
  assert.ok(reserved > 0);
  assert.equal(calls(), 1);
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) => error instanceof RoleCallError && error.code === "missing_usage_cost"
  );
  assert.equal(calls(), 1);
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      preflight: {
        eligible: false,
        catalogModelId: "google/gemini-2.5-flash-lite",
      } as unknown as { eligible: true; catalogModelId: string },
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) => error instanceof RoleCallError && error.code === "catalog_ineligible"
  );
  assert.equal(calls(), 0);
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      policy: { ...policy, maxOutputPricePerMillion: Number.NaN },
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) => error instanceof RoleCallError && error.code === "unknown_model_pricing"
  );
  assert.equal(calls(), 0);
}

{
  const { client, calls } = fakeClient({
    model: "openai/gpt-5.6-luna",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) =>
      error instanceof RoleCallError &&
      error.code === "response_model_substituted" &&
      error.cost === 0.00001 &&
      error.usage?.promptTokens === 1 &&
      error.usage?.completionTokens === 1
  );
  assert.equal(calls(), 1);
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: () => {
        throw new Error("budget exhausted");
      },
      client,
    }),
    /budget exhausted/
  );
  assert.equal(calls(), 0);
}

{
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  const longPrompt = "x".repeat(100_000);
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      systemPrompt: longPrompt,
      maxInputBytes: 1,
      reserveBudget: () => {},
      client,
    }),
    (error: unknown) =>
      error instanceof RoleCallError &&
      error.code === "input_limit_exceeded" &&
      error.requestedModel === "google/gemini-2.5-flash-lite"
  );
  assert.equal(calls(), 0);
}

{
  const events: string[] = [];
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  const result = await callStructuredRole({
    ...callInput,
    maxInputBytes: 2000,
    reserveBudget: (worstCaseCost) => {
      events.push(`reserve:${worstCaseCost}`);
    },
    client,
  });
  assert.equal(events[0], `reserve:${(2000 / 1_000_000) * 0.1 + (1024 / 1_000_000) * 0.4}`);
  assert.equal(calls(), 1);
  assert.equal(result.data.ok, true);
}

{
  let reserved = false;
  const { client, calls } = fakeClient({
    model: "google/gemini-2.5-flash-lite",
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 },
  });
  await assert.rejects(
    callStructuredRole({
      ...callInput,
      reserveBudget: () => {
        reserved = true;
        throw new RoleCallError("budget_exceeded", 0.5);
      },
      client,
    }),
    (error: unknown) =>
      error instanceof RoleCallError &&
      error.code === "budget_exceeded" &&
      error.requestedModel === "google/gemini-2.5-flash-lite"
  );
  assert.equal(reserved, true);
  assert.equal(calls(), 0);
}

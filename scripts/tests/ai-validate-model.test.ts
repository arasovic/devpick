import assert from "node:assert/strict";
import { validateModel } from "../lib/ai/openai";

const model = {
  model: "google/gemini-2.5-flash-lite",
  baseURL: "https://validation.test/api/v1",
  apiKey: "test-key",
};
const completion = {
  id: "validation",
  object: "chat.completion",
  created: 0,
  model: model.model,
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      message: { role: "assistant", content: '{"ok":true}' },
    },
  ],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
};

const originalFetch = globalThis.fetch;
let queuedStatuses: number[] = [];
const servedStatuses: number[] = [];
globalThis.fetch = (async () => {
  const status = queuedStatuses.shift() ?? 500;
  servedStatuses.push(status);
  const body =
    status === 200
      ? completion
      : {
          error: {
            message: "Provider returned error",
            code: status,
            metadata: { provider_name: "Google AI Studio", raw: "quota exceeded" },
          },
        };
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const originalWarn = console.warn;
const warnings: string[] = [];
console.warn = (...args: unknown[]) => {
  warnings.push(args.join(" "));
};

async function validateWith(statuses: number[]) {
  queuedStatuses = [...statuses];
  servedStatuses.length = 0;
  return { valid: await validateModel(model), served: [...servedStatuses] };
}

try {
  assert.deepEqual(await validateWith([429, 200]), { valid: true, served: [429, 200] });
  assert.deepEqual(await validateWith([404]), { valid: false, served: [404] });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /429 rate limit .*Google AI Studio.*quota exceeded.*retry 1\/3/);
} finally {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
}

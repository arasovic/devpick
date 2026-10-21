import assert from "node:assert/strict";
import { validateModel } from "../lib/openai";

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
    status === 200 ? completion : { error: { message: "Provider returned error", code: status } };
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

async function validateWith(statuses: number[]) {
  queuedStatuses = [...statuses];
  servedStatuses.length = 0;
  return { valid: await validateModel(model), served: [...servedStatuses] };
}

try {
  assert.deepEqual(await validateWith([429, 200]), { valid: true, served: [429, 200] });
  assert.deepEqual(await validateWith([404]), { valid: false, served: [404] });
} finally {
  globalThis.fetch = originalFetch;
}

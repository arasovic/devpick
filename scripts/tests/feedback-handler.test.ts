import assert from "node:assert/strict";
import { onRequest } from "../../functions/api/[[path]]";
import {
  handleFeedbackRequest,
  type Env,
  type FeedbackDependencies,
} from "../../functions/lib/feedback";
import type { FeedbackInput } from "../../functions/lib/feedback-core";

const validPayload = {
  page_slug: "react-vs-vue",
  page_type: "comparison",
  feedback_type: "inaccuracy",
  page_url: "https://dp.arasmehmet.com/react-vs-vue",
  message: "Bundle size looks outdated.",
  company: "",
};

const validEnv: Env = {
  DATABASE_URL: "postgres://example",
  FEEDBACK_RATE_LIMIT_SECRET: "test-secret",
  TELEGRAM_BOT_TOKEN: "test-token",
  TELEGRAM_CHAT_ID: "test-chat",
};

type TestDb = { id: "db" };
const silentDeps = {
  generateRequestId: () => "fb_test",
  logError: () => {},
};

function createFeedbackRequest(
  body: unknown,
  init: { method?: string; headers?: HeadersInit; raw?: boolean } = {}
): Request {
  const headers = new Headers({
    "content-type": "application/json",
    origin: "https://dp.arasmehmet.com",
    "cf-connecting-ip": "203.0.113.10",
    ...init.headers,
  });

  const method = init.method ?? "POST";
  const requestInit: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    requestInit.body = init.raw ? String(body) : JSON.stringify(body);
  }

  return new Request("https://dp.arasmehmet.com/api/feedback", requestInit);
}

function createDependencies(overrides: Partial<FeedbackDependencies<TestDb>> = {}): {
  deps: FeedbackDependencies<TestDb>;
  calls: string[];
  logs: Array<{ event: string; details: Record<string, unknown> }>;
  inserted: FeedbackInput[];
} {
  const calls: string[] = [];
  const logs: Array<{ event: string; details: Record<string, unknown> }> = [];
  const inserted: FeedbackInput[] = [];
  const deps: FeedbackDependencies<TestDb> = {
    generateRequestId: () => "fb_test",
    createDb: () => {
      calls.push("createDb");
      return { id: "db" };
    },
    getClientIp: () => {
      calls.push("getClientIp");
      return "203.0.113.10";
    },
    hashClientIp: async (ip, secret) => {
      calls.push(`hash:${ip}:${secret}`);
      return "hashed-ip";
    },
    assertRateLimit: async (_db, ipHash) => {
      calls.push(`rate:${ipHash}`);
      return "ok";
    },
    insertFeedback: async (_db, input, ipHash) => {
      calls.push(`insert:${ipHash}`);
      inserted.push(input);
      return 123;
    },
    countRecentFeedback: async () => {
      calls.push("countRecent");
      return 1;
    },
    markTelegramSent: async (_db, id) => {
      calls.push(`markTelegram:${id}`);
    },
    buildTelegramMessage: (input, id, requestId) => {
      calls.push(`buildTelegram:${id}:${requestId}:${input.feedbackType}`);
      return "telegram message";
    },
    sendTelegramNotification: async (_env, message) => {
      calls.push(`sendTelegram:${message}`);
      return "sent";
    },
    logError: (event, details) => {
      logs.push({ event, details });
    },
    ...overrides,
  };

  return { deps, calls, logs, inserted };
}

async function expectJson(response: Response, status: number, body: unknown): Promise<void> {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), body);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
}

await expectJson(
  await handleFeedbackRequest(createFeedbackRequest(validPayload, { method: "GET" }), validEnv, {
    ...silentDeps,
  }),
  405,
  { ok: false, error: "method_not_allowed", request_id: "fb_test" }
);

await expectJson(
  await handleFeedbackRequest(
    createFeedbackRequest(validPayload, { headers: { "content-type": "text/plain" } }),
    validEnv,
    { ...silentDeps }
  ),
  415,
  { ok: false, error: "unsupported_media_type", request_id: "fb_test" }
);

await expectJson(
  await handleFeedbackRequest(
    createFeedbackRequest(validPayload, { headers: { origin: "https://evil.example" } }),
    validEnv,
    { ...silentDeps }
  ),
  400,
  { ok: false, error: "invalid_origin", request_id: "fb_test" }
);

await expectJson(
  await handleFeedbackRequest(createFeedbackRequest("x".repeat(8_193), { raw: true }), validEnv, {
    ...silentDeps,
  }),
  413,
  { ok: false, error: "payload_too_large", request_id: "fb_test" }
);

{
  const totalChunks = 64;
  let pulls = 0;
  const streamedRequest = new Request("https://dp.arasmehmet.com/api/feedback", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://dp.arasmehmet.com",
      "cf-connecting-ip": "203.0.113.10",
    },
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > totalChunks) controller.close();
        else controller.enqueue(new Uint8Array(4_096));
      },
    }),
    duplex: "half",
  } as RequestInit);
  assert.equal(streamedRequest.headers.get("content-length"), null);
  await expectJson(await handleFeedbackRequest(streamedRequest, validEnv, { ...silentDeps }), 413, {
    ok: false,
    error: "payload_too_large",
    request_id: "fb_test",
  });
  assert.ok(pulls < totalChunks / 4, `read ${pulls} chunks before rejecting`);
}

await expectJson(
  await handleFeedbackRequest(createFeedbackRequest("{", { raw: true }), validEnv, {
    ...silentDeps,
  }),
  400,
  { ok: false, error: "invalid_json", request_id: "fb_test" }
);

await expectJson(
  await handleFeedbackRequest(
    createFeedbackRequest({ ...validPayload, message: "short" }),
    validEnv,
    {
      ...silentDeps,
    }
  ),
  400,
  { ok: false, error: "invalid_request", request_id: "fb_test" }
);

{
  const { deps, calls } = createDependencies();
  await expectJson(
    await handleFeedbackRequest(
      createFeedbackRequest({ ...validPayload, company: "bot" }),
      validEnv,
      deps
    ),
    200,
    { ok: true, request_id: "fb_test" }
  );
  assert.deepEqual(calls, []);
}

{
  const { deps, calls } = createDependencies();
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), {}, deps),
    503,
    { ok: false, error: "temporarily_unavailable", request_id: "fb_test" }
  );
  assert.deepEqual(calls, []);
}

{
  const { deps, calls } = createDependencies({ getClientIp: () => null });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    503,
    { ok: false, error: "temporarily_unavailable", request_id: "fb_test" }
  );
  assert.deepEqual(calls, []);
}

{
  const { deps, calls, logs } = createDependencies({ assertRateLimit: async () => "limited" });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    429,
    { ok: false, error: "rate_limited", request_id: "fb_test" }
  );
  assert.deepEqual(calls, ["getClientIp", "hash:203.0.113.10:test-secret", "createDb"]);
  assert.deepEqual(logs, []);
}

{
  const { deps, calls, logs, inserted } = createDependencies({
    countRecentFeedback: async () => 200,
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    429,
    { ok: false, error: "rate_limited", request_id: "fb_test" }
  );
  assert.equal(inserted.length, 0);
  assert.deepEqual(calls, [
    "getClientIp",
    "hash:203.0.113.10:test-secret",
    "createDb",
    "rate:hashed-ip",
  ]);
  assert.deepEqual(logs, [
    { event: "feedback_daily_cap_reached", details: { request_id: "fb_test" } },
  ]);
}

{
  const { deps, logs } = createDependencies({
    assertRateLimit: async () => {
      throw new Error("database unavailable");
    },
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    503,
    { ok: false, error: "temporarily_unavailable", request_id: "fb_test" }
  );
  assert.deepEqual(logs, [
    {
      event: "feedback_rate_limit_failed",
      details: { request_id: "fb_test", error_type: "Error" },
    },
  ]);
}

{
  const { deps, logs } = createDependencies({
    insertFeedback: async () => {
      throw new Error("insert failed with raw payload");
    },
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    500,
    { ok: false, error: "server_error", request_id: "fb_test" }
  );
  assert.deepEqual(logs, [
    {
      event: "feedback_db_insert_failed",
      details: { request_id: "fb_test", error_type: "Error" },
    },
  ]);
}

{
  const { deps, calls, logs, inserted } = createDependencies();
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    200,
    { ok: true, request_id: "fb_test" }
  );
  assert.deepEqual(calls, [
    "getClientIp",
    "hash:203.0.113.10:test-secret",
    "createDb",
    "rate:hashed-ip",
    "countRecent",
    "insert:hashed-ip",
    "countRecent",
    "buildTelegram:123:fb_test:inaccuracy",
    "sendTelegram:telegram message",
    "markTelegram:123",
  ]);
  assert.equal(inserted[0]?.message, "Bundle size looks outdated.");
  assert.deepEqual(logs, []);
}

{
  const { deps, calls, logs } = createDependencies({
    sendTelegramNotification: async () => {
      throw new Error("telegram failed with test-token and user body");
    },
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    200,
    { ok: true, request_id: "fb_test" }
  );
  assert.equal(calls.includes("markTelegram:123"), false);
  assert.deepEqual(logs, [
    {
      event: "feedback_telegram_failed",
      details: { request_id: "fb_test", error_type: "Error" },
    },
  ]);
}

{
  const { deps, calls, logs, inserted } = createDependencies({
    countRecentFeedback: async () => 51,
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    200,
    { ok: true, request_id: "fb_test" }
  );
  assert.equal(inserted.length, 1);
  assert.equal(
    calls.some((call) => call.startsWith("sendTelegram")),
    false
  );
  assert.deepEqual(logs, [
    { event: "feedback_telegram_capped", details: { request_id: "fb_test" } },
  ]);
}

{
  const { deps, calls, logs } = createDependencies({
    countRecentFeedback: async () => 50,
  });
  await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps);
  assert.equal(calls.includes("sendTelegram:telegram message"), true);
  assert.deepEqual(logs, []);
}

{
  let countCalls = 0;
  const { deps, calls, logs, inserted } = createDependencies({
    countRecentFeedback: async () => {
      countCalls += 1;
      if (countCalls > 1) throw new Error("count failed");
      return 1;
    },
  });
  await expectJson(
    await handleFeedbackRequest(createFeedbackRequest(validPayload), validEnv, deps),
    200,
    { ok: true, request_id: "fb_test" }
  );
  assert.equal(inserted.length, 1);
  assert.equal(
    calls.some((call) => call.startsWith("sendTelegram")),
    false
  );
  assert.deepEqual(logs, [
    { event: "feedback_telegram_failed", details: { request_id: "fb_test", error_type: "Error" } },
  ]);
}

await expectJson(
  await handleFeedbackRequest(
    createFeedbackRequest(
      {
        ...validPayload,
        page_url: "http://localhost:4321/react-vs-vue",
      },
      {
        headers: { origin: "http://localhost:4321" },
      }
    ),
    { ...validEnv, ENVIRONMENT: "development" },
    createDependencies().deps
  ),
  200,
  { ok: true, request_id: "fb_test" }
);

{
  const response = await onRequest({
    request: createFeedbackRequest({ ...validPayload, company: "bot" }),
    params: { path: "feedback" },
    env: {},
  } as never);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.match(body.request_id, /^fb_/);
}

const originalFetch = globalThis.fetch;
let capturedUrl = "";
globalThis.fetch = (async (input) => {
  capturedUrl = input instanceof Request ? input.url : String(input);
  return new Response("umami", {
    status: 200,
    headers: { "set-cookie": "hidden=1" },
  });
}) as typeof fetch;
const umamiResponse = await onRequest({
  request: new Request("https://dp.arasmehmet.com/api/script.js", { method: "GET" }),
  params: { path: "script.js" },
  env: {},
} as never);
assert.equal(umamiResponse.status, 200);
assert.equal(await umamiResponse.text(), "umami");
assert.equal(umamiResponse.headers.get("set-cookie"), null);
assert.equal(capturedUrl, "https://cloud.umami.is/script.js");
globalThis.fetch = originalFetch;

{
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response("unexpected");
  }) as typeof fetch;

  const response = await onRequest({
    request: new Request("https://dp.arasmehmet.com/api/send", {
      method: "POST",
      headers: {
        "user-agent": "Googlebot/2.1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ type: "event", payload: { name: "$pageview" } }),
    }),
    params: { path: "send" },
    env: {},
  } as never);

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("x-devpick-analytics-filter"), "bot-user-agent");
  assert.equal(fetchCalls, 0);
  globalThis.fetch = originalFetch;
}

{
  let capturedUrl = "";
  let capturedForwardedFor: string | null = null;
  let capturedBody = "";
  globalThis.fetch = (async (input) => {
    if (input instanceof Request) {
      capturedUrl = input.url;
      capturedForwardedFor = input.headers.get("x-forwarded-for");
      capturedBody = await input.text();
    }
    return new Response("ok", {
      status: 202,
      headers: { "set-cookie": "hidden=1" },
    });
  }) as typeof fetch;

  const body = JSON.stringify({ type: "event", payload: { name: "engaged_session" } });
  const response = await onRequest({
    request: new Request("https://dp.arasmehmet.com/api/send", {
      method: "POST",
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125 Safari/537.36",
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.7",
      },
      body,
    }),
    params: { path: "send" },
    env: {},
  } as never);

  assert.equal(response.status, 202);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(capturedUrl, "https://gateway.umami.is/api/send");
  assert.equal(capturedForwardedFor, "203.0.113.7");
  assert.equal(capturedBody, body);
  globalThis.fetch = originalFetch;
}

{
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response("unexpected");
  }) as typeof fetch;

  const response = await onRequest({
    request: new Request("https://dp.arasmehmet.com/api/send", {
      method: "POST",
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125 Safari/537.36",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        type: "event",
        payload: { name: "engaged_session", data: { filler: "x".repeat(32_768) } },
      }),
    }),
    params: { path: "send" },
    env: {},
  } as never);

  assert.equal(response.status, 413);
  assert.equal(fetchCalls, 0);
  globalThis.fetch = originalFetch;
}

console.log("feedback handler tests passed");

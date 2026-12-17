import assert from "node:assert/strict";
import { getClientIp, rateLimitKey } from "../../functions/lib/client-ip";
import { hashClientIp } from "../../functions/lib/feedback-store";
import { buildTelegramMessage, sendTelegramNotification } from "../../functions/lib/telegram";
import type { FeedbackInput } from "../../functions/lib/feedback-core";

const input: FeedbackInput = {
  pageSlug: "react-vs-vue",
  pageType: "comparison",
  feedbackType: "inaccuracy",
  pageUrl: "https://dp.arasmehmet.com/react-vs-vue",
  message: "Bundle size looks outdated.",
};

const hash = await hashClientIp("203.0.113.10", "test-secret");
assert.match(hash, /^[a-f0-9]{64}$/);
assert.equal(hash, await hashClientIp("203.0.113.10", "test-secret"));
assert.notEqual(hash, await hashClientIp("203.0.113.10", "other-secret"));

assert.equal(rateLimitKey("203.0.113.10"), "203.0.113.10");
assert.equal(rateLimitKey("::ffff:203.0.113.10"), "203.0.113.10");
assert.equal(rateLimitKey("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2::/64");
assert.equal(rateLimitKey("2001:0DB8:0001:0002::1"), "2001:db8:1:2::/64");
assert.equal(rateLimitKey("2001:db8::1"), "2001:db8:0:0::/64");
assert.equal(rateLimitKey("::1"), "0:0:0:0::/64");
assert.equal(hash, await hashClientIp("::ffff:203.0.113.10", "test-secret"));
assert.equal(
  await hashClientIp("2001:db8:1:2:aaaa::1", "test-secret"),
  await hashClientIp("2001:db8:1:2:bbbb::2", "test-secret")
);
assert.notEqual(
  await hashClientIp("2001:db8:1:2::1", "test-secret"),
  await hashClientIp("2001:db8:1:3::1", "test-secret")
);

assert.equal(
  getClientIp(
    new Request("https://dp.arasmehmet.com/api/feedback", {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    }),
    "production"
  ),
  "203.0.113.10"
);
assert.equal(
  getClientIp(
    new Request("https://dp.arasmehmet.com/api/feedback", {
      headers: { "x-forwarded-for": "203.0.113.11, 198.51.100.1" },
    }),
    "development"
  ),
  "203.0.113.11"
);
assert.equal(
  getClientIp(new Request("https://dp.arasmehmet.com/api/feedback"), "production"),
  null
);

const message = buildTelegramMessage(input, 123, "fb_test");
assert.match(message, /New devpick feedback/);
assert.match(message, /Type: inaccuracy/);
assert.match(message, /Page: comparison \/ react-vs-vue/);
assert.match(message, /URL: https:\/\/dp\.arasmehmet\.com\/react-vs-vue/);
assert.match(message, /Feedback ID: 123/);
assert.match(message, /Request ID: fb_test/);

const longMessage = buildTelegramMessage({ ...input, message: "x".repeat(3_000) }, 123, "fb_test");
assert.ok(longMessage.length < 2_800);
assert.match(longMessage, /\.\.\.$/);

const originalFetch = globalThis.fetch;
let fetchCalled = false;
globalThis.fetch = (async () => {
  fetchCalled = true;
  return new Response("{}", { status: 200 });
}) as typeof fetch;
assert.equal(await sendTelegramNotification({}, "hello"), "skipped");
assert.equal(fetchCalled, false);

let capturedUrl = "";
let capturedBody = "";
globalThis.fetch = (async (url, init) => {
  capturedUrl = String(url);
  capturedBody = String(init?.body);
  return new Response("{}", { status: 200 });
}) as typeof fetch;
assert.equal(
  await sendTelegramNotification(
    { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_CHAT_ID: "test-chat" },
    "hello"
  ),
  "sent"
);
assert.equal(capturedUrl, "https://api.telegram.org/bottest-token/sendMessage");
assert.equal(
  capturedBody,
  JSON.stringify({
    chat_id: "test-chat",
    text: "hello",
    disable_web_page_preview: true,
  })
);

globalThis.fetch = (async () => new Response("secret body", { status: 500 })) as typeof fetch;
await assert.rejects(
  sendTelegramNotification(
    { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_CHAT_ID: "test-chat" },
    "hello"
  ),
  { message: "Telegram send failed: 500" }
);

let capturedSignal: AbortSignal | null | undefined;
globalThis.fetch = (async (_url, init) => {
  capturedSignal = init?.signal;
  return new Response("{}", { status: 200 });
}) as typeof fetch;
await sendTelegramNotification(
  { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_CHAT_ID: "test-chat" },
  "hello"
);
assert.ok(capturedSignal instanceof AbortSignal);

globalThis.fetch = originalFetch;

console.log("feedback helper tests passed");

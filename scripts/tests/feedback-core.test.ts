import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeMessage,
  validateFeedbackPayload,
  isAllowedOrigin,
  buildJsonResponse,
} from "../../functions/lib/feedback-core";

function expectInvalid(payload: unknown, field: string) {
  const result = validateFeedbackPayload(payload, "https://dp.arasmehmet.com");
  assert.equal(result.ok, false);
  assert.equal(result.field, field);
}

assert.equal(normalizeMessage(" hello\r\nworld "), "hello\nworld");
assert.throws(() => normalizeMessage("hello\u0000world"));
assert.throws(() => normalizeMessage("\u000Bhello world"));
assert.throws(() => normalizeMessage("hello world\u000C"));
assert.throws(() => normalizeMessage("hello\u007fworld"));

assert.equal(isAllowedOrigin(null, "production"), false);
assert.equal(isAllowedOrigin("null", "production"), false);
assert.equal(isAllowedOrigin("https://dp.arasmehmet.com", "production"), true);
assert.equal(isAllowedOrigin("https://evil.example", "production"), false);
assert.equal(isAllowedOrigin(null, "development"), true);
assert.equal(isAllowedOrigin("http://localhost:8788", "development"), true);
assert.equal(isAllowedOrigin("http://127.0.0.1:8788", "development"), true);
assert.equal(isAllowedOrigin("http://localhost:8788", "production"), false);
assert.equal(isAllowedOrigin("http://127.0.0.1:8788", "production"), false);

const valid = validateFeedbackPayload(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "https://dp.arasmehmet.com"
);
assert.equal(valid.ok, true);
if (valid.ok) {
  assert.equal(valid.value.pageSlug, "react-vs-vue");
  assert.equal(valid.value.pageType, "comparison");
  assert.equal(valid.value.feedbackType, "inaccuracy");
  assert.equal(valid.value.pageUrl, "https://dp.arasmehmet.com/react-vs-vue");
  assert.equal(valid.value.message, "Bundle size looks outdated.");
}

const validTrimmedSlug = validateFeedbackPayload(
  {
    page_slug: " react-vs-vue ",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "https://dp.arasmehmet.com"
);
assert.equal(validTrimmedSlug.ok, true);
if (validTrimmedSlug.ok) {
  assert.equal(validTrimmedSlug.value.pageSlug, "react-vs-vue");
}

expectInvalid({}, "page_slug");
expectInvalid(
  {
    page_slug: "a".repeat(501),
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_slug"
);
expectInvalid(
  {
    page_slug: "react\nvue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_slug"
);
expectInvalid({ page_slug: "x" }, "page_type");
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "bad",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "feedback_type"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: `https://dp.arasmehmet.com/${"a".repeat(2030)}`,
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_url"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/a\nb",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_url"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/a\tb",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_url"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/a\u007fb",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_url"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://evil.example/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "",
  },
  "page_url"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "short",
    company: "",
  },
  "message"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: true,
  },
  "company"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    company: "bot",
  },
  "company"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    email: "x@example.com",
    company: "",
  },
  "email"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    reporter_email: "x@example.com",
    company: "",
  },
  "reporter_email"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    contact: "x@example.com",
    company: "",
  },
  "contact"
);
expectInvalid(
  {
    page_slug: "react-vs-vue",
    page_type: "comparison",
    feedback_type: "inaccuracy",
    page_url: "https://dp.arasmehmet.com/react-vs-vue",
    message: "Bundle size looks outdated.",
    website: "https://example.com",
    company: "",
  },
  "website"
);

const codePointPayload = {
  page_slug: "react-vs-vue",
  page_type: "comparison",
  feedback_type: "inaccuracy",
  page_url: "https://dp.arasmehmet.com/react-vs-vue",
  company: "",
};
assert.equal(
  validateFeedbackPayload(
    { ...codePointPayload, message: "😀".repeat(2_000) },
    "https://dp.arasmehmet.com"
  ).ok,
  true
);
expectInvalid({ ...codePointPayload, message: "😀".repeat(2_001) }, "message");
expectInvalid({ ...codePointPayload, message: "😀".repeat(9) }, "message");

const response = buildJsonResponse(400, "invalid_request", "fb_test");
assert.equal(response.status, 400);
assert.equal(
  await response.text(),
  '{"ok":false,"error":"invalid_request","request_id":"fb_test"}'
);

const successResponse = buildJsonResponse(200, null, "fb_ok");
assert.equal(successResponse.status, 200);
assert.equal(await successResponse.text(), '{"ok":true,"request_id":"fb_ok"}');

const feedbackSchema = readFileSync("src/lib/schema.ts", "utf8");
const feedbackMigration = readFileSync("drizzle/migrations/0010_safe_randall.sql", "utf8");
assert.doesNotMatch(feedbackSchema, /reporterEmail|reporter_email/);
assert.match(feedbackMigration, /DROP COLUMN "reporter_email"/);

console.log("feedback core tests passed");

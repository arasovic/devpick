export type PageType =
  | "comparison"
  | "package"
  | "category"
  | "general"
  | "not_found";
export type FeedbackType =
  | "inaccuracy"
  | "bug"
  | "suggestion"
  | "package_request"
  | "other";
export type ErrorCode =
  | "method_not_allowed"
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_json"
  | "invalid_request"
  | "invalid_origin"
  | "rate_limited"
  | "temporarily_unavailable"
  | "server_error";

export interface FeedbackInput {
  pageSlug: string;
  pageType: PageType;
  feedbackType: FeedbackType;
  pageUrl: string;
  message: string;
}

type ValidationResult =
  | { ok: true; value: FeedbackInput }
  | { ok: false; field: string; error: ErrorCode };

const pageTypes = new Set<PageType>([
  "comparison",
  "package",
  "category",
  "general",
  "not_found",
]);

const feedbackTypes = new Set<FeedbackType>([
  "inaccuracy",
  "bug",
  "suggestion",
  "package_request",
  "other",
]);

const allowedFields = new Set([
  "page_slug",
  "page_type",
  "feedback_type",
  "page_url",
  "message",
  "company",
]);

const piiFields = new Set([
  "email",
  "phone",
  "name",
  "full_name",
  "first_name",
  "last_name",
  "reporter_email",
  "contact",
]);

export function normalizeMessage(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n");

  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    if ((code < 32 && code !== 9 && code !== 10) || code === 127) {
      throw new Error("Message contains unsupported control characters");
    }
  }

  return normalized.trim();
}

export function validateFeedbackPayload(
  payload: unknown,
  siteOrigin: string
): ValidationResult {
  if (!isRecord(payload)) {
    return invalid("payload");
  }

  for (const field of Object.keys(payload)) {
    if (piiFields.has(field) || !allowedFields.has(field)) {
      return invalid(field);
    }
  }

  if (
    Object.hasOwn(payload, "company") &&
    (typeof payload.company !== "string" || payload.company.trim() !== "")
  ) {
    return invalid("company");
  }

  if (typeof payload.page_slug !== "string") {
    return invalid("page_slug");
  }

  const pageSlug = payload.page_slug.trim();

  if (
    pageSlug === "" ||
    pageSlug.length > 500 ||
    hasAsciiControlOrDel(payload.page_slug)
  ) {
    return invalid("page_slug");
  }

  if (!isPageType(payload.page_type)) {
    return invalid("page_type");
  }

  if (!isFeedbackType(payload.feedback_type)) {
    return invalid("feedback_type");
  }

  if (!isValidPageUrl(payload.page_url, siteOrigin)) {
    return invalid("page_url");
  }

  if (typeof payload.message !== "string") {
    return invalid("message");
  }

  let message: string;
  try {
    message = normalizeMessage(payload.message);
  } catch {
    return invalid("message");
  }

  if (message.length < 10 || message.length > 2_000) {
    return invalid("message");
  }

  return {
    ok: true,
    value: {
      pageSlug,
      pageType: payload.page_type,
      feedbackType: payload.feedback_type,
      pageUrl: payload.page_url,
      message,
    },
  };
}

export function isAllowedOrigin(
  origin: string | null,
  mode: "production" | "development"
): boolean {
  if (origin === null) {
    return mode === "development";
  }

  if (origin === "https://devpick.co") {
    return true;
  }

  if (mode !== "development") {
    return false;
  }

  try {
    const url = new URL(origin);
    return (
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      (url.protocol === "http:" || url.protocol === "https:")
    );
  } catch {
    return false;
  }
}

export function buildJsonResponse(
  status: number,
  error: ErrorCode | null,
  requestId: string
): Response {
  const body =
    error === null
      ? { ok: true, request_id: requestId }
      : { ok: false, error, request_id: requestId };

  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
  });
}

function invalid(field: string): ValidationResult {
  return { ok: false, field, error: "invalid_request" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPageType(value: unknown): value is PageType {
  return typeof value === "string" && pageTypes.has(value as PageType);
}

function isFeedbackType(value: unknown): value is FeedbackType {
  return typeof value === "string" && feedbackTypes.has(value as FeedbackType);
}

function isValidPageUrl(value: unknown, siteOrigin: string): value is string {
  if (
    typeof value !== "string" ||
    value.length > 2_048 ||
    hasAsciiControlOrDel(value)
  ) {
    return false;
  }

  try {
    const url = new URL(value);
    return url.origin === siteOrigin;
  } catch {
    return false;
  }
}

function hasAsciiControlOrDel(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) {
      return true;
    }
  }

  return false;
}

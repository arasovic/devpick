import {
  buildJsonResponse,
  isAllowedOrigin,
  validateFeedbackPayload,
  type FeedbackInput,
} from "./feedback-core";
import { SITE_URL } from "../../src/lib/url";
import {
  assertRateLimit,
  countRecentFeedback,
  createFeedbackDb,
  getClientIp,
  hashClientIp,
  insertFeedback,
  markTelegramSent,
  type FeedbackDb,
  type FeedbackEnv,
} from "./feedback-store";
import { buildTelegramMessage, sendTelegramNotification, type TelegramEnv } from "./telegram";

export interface Env extends FeedbackEnv, TelegramEnv {
  ENVIRONMENT?: string;
  SITE_ORIGIN?: string;
}

type RuntimeMode = "production" | "development";
type SafeLogDetails = Record<string, string | number | boolean | undefined>;

export interface FeedbackDependencies<TDb = FeedbackDb> {
  generateRequestId: () => string;
  createDb: (databaseUrl: string) => TDb;
  getClientIp: (request: Request, mode: RuntimeMode) => string | null;
  hashClientIp: (ip: string, secret: string) => Promise<string>;
  assertRateLimit: (db: TDb, ipHash: string) => Promise<"ok" | "limited">;
  insertFeedback: (db: TDb, input: FeedbackInput, ipHash: string) => Promise<number>;
  countRecentFeedback: (db: TDb) => Promise<number>;
  markTelegramSent: (db: TDb, id: number) => Promise<void>;
  buildTelegramMessage: (input: FeedbackInput, id: number, requestId: string) => string;
  sendTelegramNotification: (env: Env, message: string) => Promise<"sent" | "skipped">;
  logError: (event: string, details: SafeLogDetails) => void;
}

const maxBodyBytes = 8 * 1_024;
const telegramDailyCap = 50;

const defaultDependencies: FeedbackDependencies<FeedbackDb> = {
  generateRequestId: () => `fb_${crypto.randomUUID()}`,
  createDb: createFeedbackDb,
  getClientIp,
  hashClientIp,
  assertRateLimit,
  insertFeedback,
  countRecentFeedback,
  markTelegramSent,
  buildTelegramMessage,
  sendTelegramNotification,
  logError: (event, details) => {
    console.error(event, details);
  },
};

export async function handleFeedbackRequest<TDb = FeedbackDb>(
  request: Request,
  env: Env,
  overrides: Partial<FeedbackDependencies<TDb>> = {}
): Promise<Response> {
  const deps = { ...defaultDependencies, ...overrides } as FeedbackDependencies<TDb>;
  const requestId = deps.generateRequestId();
  const mode = getRuntimeMode(env);

  if (request.method !== "POST") {
    return buildJsonResponse(405, "method_not_allowed", requestId);
  }

  if (!isJsonRequest(request)) {
    return buildJsonResponse(415, "unsupported_media_type", requestId);
  }

  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, mode)) {
    deps.logError("feedback_invalid_origin", {
      request_id: requestId,
      error_code: "invalid_origin",
    });
    return buildJsonResponse(400, "invalid_origin", requestId);
  }

  const rawBody = await readBody(request);
  if (rawBody === null) {
    return buildJsonResponse(413, "payload_too_large", requestId);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return buildJsonResponse(400, "invalid_json", requestId);
  }

  if (isHoneypotSubmission(payload)) {
    return buildJsonResponse(200, null, requestId);
  }

  const siteOrigin = getSiteOrigin(env, origin, mode);
  const validation = validateFeedbackPayload(payload, siteOrigin);
  if (!validation.ok) {
    deps.logError("feedback_invalid_request", {
      request_id: requestId,
      error_code: validation.error,
      field: validation.field,
    });
    return buildJsonResponse(400, validation.error, requestId);
  }

  if (!env.DATABASE_URL || !env.FEEDBACK_RATE_LIMIT_SECRET) {
    deps.logError("feedback_config_missing", {
      request_id: requestId,
      error_code: "temporarily_unavailable",
    });
    return buildJsonResponse(503, "temporarily_unavailable", requestId);
  }

  const clientIp = deps.getClientIp(request, mode);
  if (clientIp === null) {
    deps.logError("feedback_client_ip_missing", {
      request_id: requestId,
      error_code: "temporarily_unavailable",
    });
    return buildJsonResponse(503, "temporarily_unavailable", requestId);
  }

  let ipHash: string;
  try {
    ipHash = await deps.hashClientIp(clientIp, env.FEEDBACK_RATE_LIMIT_SECRET);
  } catch (error) {
    deps.logError("feedback_ip_hash_failed", {
      request_id: requestId,
      error_type: getErrorType(error),
    });
    return buildJsonResponse(503, "temporarily_unavailable", requestId);
  }

  const db = deps.createDb(env.DATABASE_URL);

  let limitStatus: "ok" | "limited";
  try {
    limitStatus = await deps.assertRateLimit(db, ipHash);
  } catch (error) {
    deps.logError("feedback_rate_limit_failed", {
      request_id: requestId,
      error_type: getErrorType(error),
    });
    return buildJsonResponse(503, "temporarily_unavailable", requestId);
  }

  if (limitStatus === "limited") {
    return buildJsonResponse(429, "rate_limited", requestId);
  }

  let feedbackId: number;
  try {
    feedbackId = await deps.insertFeedback(db, validation.value, ipHash);
  } catch (error) {
    deps.logError("feedback_db_insert_failed", {
      request_id: requestId,
      error_type: getErrorType(error),
    });
    return buildJsonResponse(500, "server_error", requestId);
  }

  await notifyTelegram(deps, env, db, validation.value, feedbackId, requestId);

  return buildJsonResponse(200, null, requestId);
}

async function notifyTelegram<TDb>(
  deps: FeedbackDependencies<TDb>,
  env: Env,
  db: TDb,
  input: FeedbackInput,
  feedbackId: number,
  requestId: string
): Promise<void> {
  try {
    if ((await deps.countRecentFeedback(db)) > telegramDailyCap) {
      deps.logError("feedback_telegram_capped", { request_id: requestId });
      return;
    }

    const telegramMessage = deps.buildTelegramMessage(input, feedbackId, requestId);
    if ((await deps.sendTelegramNotification(env, telegramMessage)) !== "sent") {
      return;
    }
  } catch (error) {
    deps.logError("feedback_telegram_failed", {
      request_id: requestId,
      error_type: getErrorType(error),
    });
    return;
  }

  try {
    await deps.markTelegramSent(db, feedbackId);
  } catch (error) {
    deps.logError("feedback_telegram_status_failed", {
      request_id: requestId,
      error_type: getErrorType(error),
    });
  }
}

function getRuntimeMode(env: Env): RuntimeMode {
  return env.ENVIRONMENT === "development" ? "development" : "production";
}

function isJsonRequest(request: Request): boolean {
  return request.headers.get("content-type")?.toLowerCase().includes("application/json") ?? false;
}

async function readBody(request: Request): Promise<string | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > maxBodyBytes) {
    return null;
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > maxBodyBytes) {
    return null;
  }

  return rawBody;
}

function isHoneypotSubmission(payload: unknown): boolean {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return false;
  }

  const company = (payload as { company?: unknown }).company;
  return typeof company === "string" && company.trim() !== "";
}

function getSiteOrigin(env: Env, origin: string | null, mode: RuntimeMode): string {
  if (env.SITE_ORIGIN) {
    return env.SITE_ORIGIN;
  }

  if (mode === "development" && origin !== null) {
    return new URL(origin).origin;
  }

  return SITE_URL;
}

function getErrorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

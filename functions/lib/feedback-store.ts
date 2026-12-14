import { neon } from "@neondatabase/serverless";
import { and, count, eq, gte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { feedback } from "../../src/lib/schema";
import type { FeedbackInput } from "./feedback-core";

export interface FeedbackEnv {
  DATABASE_URL?: string;
  FEEDBACK_RATE_LIMIT_SECRET?: string;
}

export function createFeedbackDb(databaseUrl: string) {
  return drizzle(neon(databaseUrl), { schema: { feedback } });
}

export type FeedbackDb = ReturnType<typeof createFeedbackDb>;

export async function hashClientIp(ip: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`feedback:v1:${rateLimitKey(ip)}`)
  );

  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function rateLimitKey(ip: string): string {
  const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mappedIpv4) {
    return mappedIpv4[1];
  }

  if (!ip.includes(":")) {
    return ip;
  }

  const [head = "", tail] = ip.split("::");
  const headHextets = head ? head.split(":") : [];
  const tailHextets = tail ? tail.split(":") : [];
  const zeroFill = Array<string>(Math.max(0, 8 - headHextets.length - tailHextets.length)).fill(
    "0"
  );
  const network = [...headHextets, ...zeroFill, ...tailHextets]
    .slice(0, 4)
    .map((hextet) => parseInt(hextet, 16).toString(16));

  return `${network.join(":")}::/64`;
}

export function getClientIp(request: Request, mode: "production" | "development"): string | null {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) {
    return cfIp;
  }

  if (mode !== "development") {
    return null;
  }

  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || null;
}

export async function assertRateLimit(db: FeedbackDb, ipHash: string): Promise<"ok" | "limited"> {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1_000);
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1_000);

  const [recent] = await db
    .select({ total: count() })
    .from(feedback)
    .where(and(eq(feedback.ipHash, ipHash), gte(feedback.createdAt, tenMinutesAgo)));

  if ((recent?.total ?? 0) >= 5) {
    return "limited";
  }

  const [daily] = await db
    .select({ total: count() })
    .from(feedback)
    .where(and(eq(feedback.ipHash, ipHash), gte(feedback.createdAt, dayAgo)));

  return (daily?.total ?? 0) >= 20 ? "limited" : "ok";
}

export async function countRecentFeedback(db: FeedbackDb): Promise<number> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1_000);
  const [recent] = await db
    .select({ total: count() })
    .from(feedback)
    .where(gte(feedback.createdAt, dayAgo));

  return recent?.total ?? 0;
}

export async function insertFeedback(
  db: FeedbackDb,
  input: FeedbackInput,
  ipHash: string
): Promise<number> {
  const [row] = await db
    .insert(feedback)
    .values({
      pageSlug: input.pageSlug,
      pageType: input.pageType,
      feedbackType: input.feedbackType,
      pageUrl: input.pageUrl,
      message: input.message,
      ipHash,
    })
    .returning({ id: feedback.id });

  if (!row) {
    throw new Error("Feedback insert returned no row");
  }

  return row.id;
}

export async function markTelegramSent(db: FeedbackDb, id: number): Promise<void> {
  await db.update(feedback).set({ telegramSentAt: new Date() }).where(eq(feedback.id, id));
}

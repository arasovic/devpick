import "dotenv/config";
import OpenAI from "openai";
import { jsonrepair } from "jsonrepair";
import { z } from "zod";
import type { ResolvedModel } from "./ai-overrides.ts";

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "gpt-4.1-nano": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "gpt-4.1-mini": { input: 0.4 / 1_000_000, output: 1.6 / 1_000_000 },
  "gpt-4.1": { input: 2.0 / 1_000_000, output: 8.0 / 1_000_000 },
  "gpt-4o": { input: 2.5 / 1_000_000, output: 10 / 1_000_000 },
  "gpt-5-nano": { input: 0.05 / 1_000_000, output: 0.4 / 1_000_000 },
  "gpt-5-mini": { input: 0.25 / 1_000_000, output: 2 / 1_000_000 },
  "gpt-5.6-luna": { input: 0.2 / 1_000_000, output: 1.2 / 1_000_000 },
  "gemini-2.5-flash-lite": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "gemini-2.5-flash": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "gemini-3.1-flash-lite": { input: 0.25 / 1_000_000, output: 1.5 / 1_000_000 },
  "google/gemini-2.5-flash-lite": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "google/gemini-2.5-flash": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "google/gemini-3.1-flash-lite": { input: 0.25 / 1_000_000, output: 1.5 / 1_000_000 },
  "openai/gpt-4.1": { input: 2.0 / 1_000_000, output: 8.0 / 1_000_000 },
  "openai/gpt-4.1-mini": { input: 0.4 / 1_000_000, output: 1.6 / 1_000_000 },
  "openai/gpt-4.1-nano": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "openai/gpt-4o": { input: 2.5 / 1_000_000, output: 10 / 1_000_000 },
  "openai/gpt-5-nano": { input: 0.05 / 1_000_000, output: 0.4 / 1_000_000 },
  "openai/gpt-5-mini": { input: 0.25 / 1_000_000, output: 2 / 1_000_000 },
  "openai/gpt-5.4-mini": { input: 0.75 / 1_000_000, output: 4.5 / 1_000_000 },
  "openai/gpt-5.6-luna": { input: 0.2 / 1_000_000, output: 1.2 / 1_000_000 },
  "openai/gpt-6-luna": { input: 0.1 / 1_000_000, output: 0.5 / 1_000_000 },
  "openai/gpt-6-sol": { input: 2.0 / 1_000_000, output: 10 / 1_000_000 },
  "anthropic/claude-haiku-4.5": { input: 1 / 1_000_000, output: 5 / 1_000_000 },
  "x-ai/grok-4.3": { input: 1.25 / 1_000_000, output: 2.5 / 1_000_000 },
};

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const AI_MODEL = process.env.AI_MODEL ?? "google/gemini-2.5-flash-lite";

export function parseBudgetLimit(value: string | undefined): number {
  const raw = value ?? "1.50";
  const parsed = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("AI_BUDGET_LIMIT must be a positive finite number");
  }
  return parsed;
}

const BUDGET_LIMIT = parseBudgetLimit(process.env.AI_BUDGET_LIMIT);

const clientCache = new Map<string, OpenAI>();

function getClient(override?: ResolvedModel): OpenAI {
  const baseURL = override?.baseURL ?? OPENROUTER_BASE_URL;
  const cacheKey = baseURL;
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = new OpenAI({
      apiKey: override?.apiKey ?? process.env.OPENROUTER_API_KEY,
      baseURL,
      maxRetries: 0,
      timeout: 60_000,
    });
    clientCache.set(cacheKey, client);
  }
  return client;
}

function cleanJsonResponse(raw: string): string {
  let trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (firstNewline !== -1 && lastFence > firstNewline) {
      trimmed = trimmed.slice(firstNewline + 1, lastFence).trim();
    }
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

let totalPromptTokens = 0;
let totalCompletionTokens = 0;
let totalCost = 0;

export function getUsageStats() {
  return {
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    totalCost,
    budgetLimit: BUDGET_LIMIT,
  };
}

export function getModelPricing(model: string): { input: number; output: number } {
  const pricing = MODEL_PRICING[model];
  if (!pricing) throw new Error(`Missing pricing for model: ${model}`);
  return pricing;
}

export function estimateCost(promptChars: number, maxOutputTokens: number, model?: string): number {
  const pricing = getModelPricing(model ?? AI_MODEL);
  const inputTokens = Math.ceil(promptChars / 4);
  return inputTokens * pricing.input + maxOutputTokens * pricing.output;
}

export function assertRequestBudget(
  promptChars: number,
  maxOutputTokens: number,
  model: string
): void {
  const projectedCost = totalCost + estimateCost(promptChars, maxOutputTokens, model);
  if (projectedCost > BUDGET_LIMIT) {
    throw new BudgetExceededError(projectedCost, BUDGET_LIMIT);
  }
}

export async function validateModel(override?: ResolvedModel): Promise<boolean> {
  try {
    const { data } = await callModel(
      "Respond with json.",
      'Respond with json: {"ok":true}',
      20,
      z.object({ ok: z.literal(true) }),
      override
    );
    return data.ok;
  } catch (e) {
    console.error("Model validation failed:", (e as Error).message);
    return false;
  }
}

export function parseValidatedJson<T>(raw: string, schema: z.ZodType<T>): T {
  const cleaned = cleanJsonResponse(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (parseError) {
    parsed = JSON.parse(jsonrepair(cleaned));
    if (Array.isArray(parsed) && cleaned.startsWith("{")) {
      const message = (parseError as Error).message;
      const position = Number(/position (\d+)/.exec(message)?.[1] ?? 0);
      const excerpt = JSON.stringify(cleaned.slice(Math.max(0, position - 80), position + 80));
      throw new Error(`AI response JSON malformed: ${message} near ${excerpt}`);
    }
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`AI response schema invalid: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function trackUsage(model: string, usage: { prompt_tokens: number; completion_tokens: number }) {
  const pricing = getModelPricing(model);
  const callCost = usage.prompt_tokens * pricing.input + usage.completion_tokens * pricing.output;
  totalPromptTokens += usage.prompt_tokens;
  totalCompletionTokens += usage.completion_tokens;
  totalCost += callCost;
  if (totalCost > BUDGET_LIMIT) {
    throw new BudgetExceededError(totalCost, BUDGET_LIMIT);
  }
  return { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens };
}

export function parseTrackedResponse<T>(
  model: string,
  content: string | null | undefined,
  usage: { prompt_tokens: number; completion_tokens: number },
  schema: z.ZodType<T>
): { data: T; usage: { promptTokens: number; completionTokens: number } } {
  const trackedUsage = trackUsage(model, usage);
  if (!content) throw new Error(`Empty response from ${model}`);
  return { data: parseValidatedJson(content, schema), usage: trackedUsage };
}

const FALLBACK_MODEL: ResolvedModel = {
  model: AI_MODEL,
  baseURL: OPENROUTER_BASE_URL,
  apiKey: process.env.OPENROUTER_API_KEY,
};

function isRateLimitError(e: unknown): boolean {
  if (e instanceof OpenAI.APIError && e.status === 429) return true;
  const msg = (e as Error).message ?? "";
  return msg.includes("429") || msg.includes("rate limit");
}

function describeRateLimitSource(e: unknown): string {
  if (!(e instanceof OpenAI.APIError)) return "";
  const metadata = (e.error as { metadata?: unknown } | undefined)?.metadata;
  return metadata ? ` ${JSON.stringify(metadata).slice(0, 300)}` : "";
}

export async function callModel<T>(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  schema: z.ZodType<T>,
  override?: ResolvedModel
): Promise<{
  data: T;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
  finishReason: string | null;
}> {
  const model = override?.model ?? AI_MODEL;
  const client = getClient(override);
  const maxRetries = 3;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      assertRequestBudget(systemPrompt.length + userPrompt.length, maxTokens, model);
      const response = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        max_tokens: maxTokens,
        ...(override?.reasoningEffort ? { reasoning: { effort: override.reasoningEffort } } : {}),
      } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);

      const choice = response.choices[0];
      try {
        const { data, usage } = parseTrackedResponse(
          model,
          choice?.message?.content,
          response.usage ?? { prompt_tokens: 0, completion_tokens: 0 },
          schema
        );
        return { data, model, usage, finishReason: choice?.finish_reason ?? null };
      } catch (parseError) {
        if (parseError instanceof BudgetExceededError || choice?.finish_reason !== "length") {
          throw parseError;
        }
        throw new Error(
          `Output truncated at max_tokens=${maxTokens}: ${(parseError as Error).message}`
        );
      }
    } catch (e) {
      if (!isRateLimitError(e) || attempt === maxRetries) throw e;
      const waitSec = 10 * (attempt + 1);
      console.warn(
        `    ↳ 429 rate limit${describeRateLimitSource(e)}, waiting ${waitSec}s (retry ${attempt + 1}/${maxRetries})...`
      );
      await new Promise((r) => setTimeout(r, waitSec * 1000));
    }
  }

  throw new Error("unreachable");
}

export async function generateJSON<T>(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  schema: z.ZodType<T>,
  override?: ResolvedModel
): Promise<{
  data: T;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
  finishReason: string | null;
}> {
  try {
    return await callModel(systemPrompt, userPrompt, maxTokens, schema, override);
  } catch (e) {
    if (e instanceof BudgetExceededError) throw e;

    const primaryModel = override?.model ?? AI_MODEL;
    const fallbackModel = FALLBACK_MODEL.model;
    if (primaryModel === fallbackModel) throw e;

    console.warn(
      `    ↳ ${primaryModel} failed (${(e as Error).message.slice(0, 80)}), retrying with ${fallbackModel}...`
    );
    return await callModel(systemPrompt, userPrompt, maxTokens, schema, FALLBACK_MODEL);
  }
}

export class BudgetExceededError extends Error {
  constructor(
    public spent: number,
    public limit: number
  ) {
    super(`Budget exceeded ($${spent.toFixed(4)} / $${limit.toFixed(2)})`);
    this.name = "BudgetExceededError";
  }
}

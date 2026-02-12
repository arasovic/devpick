import "dotenv/config";
import OpenAI from "openai";
import type { ResolvedModel } from "./ai-overrides.ts";

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "gpt-4o-mini": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "gpt-4.1-nano": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "gpt-4.1-mini": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "gpt-4.1": { input: 2.0 / 1_000_000, output: 8.0 / 1_000_000 },
  "gpt-4o": { input: 2.5 / 1_000_000, output: 10 / 1_000_000 },
  "gemini-2.5-flash-lite": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "gemini-2.5-flash": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
};

export const AI_MODEL = process.env.AI_MODEL ?? "gpt-4o-mini";
const BUDGET_LIMIT = parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.00");

const clientCache = new Map<string, OpenAI>();

function getClient(override?: ResolvedModel): OpenAI {
  const cacheKey = override?.baseURL ?? "__default__";
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = new OpenAI({
      apiKey: override?.apiKey ?? process.env.OPENAI_API_KEY,
      ...(override?.baseURL ? { baseURL: override.baseURL } : {}),
      maxRetries: 2,
      timeout: 60_000,
    });
    clientCache.set(cacheKey, client);
  }
  return client;
}

function cleanJsonResponse(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (firstNewline !== -1 && lastFence > firstNewline) {
      return trimmed.slice(firstNewline + 1, lastFence).trim();
    }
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

export function estimateCost(
  promptChars: number,
  maxOutputTokens: number,
  model?: string,
): number {
  const pricing =
    MODEL_PRICING[model ?? AI_MODEL] ?? MODEL_PRICING["gpt-4o-mini"];
  const inputTokens = Math.ceil(promptChars / 4);
  return inputTokens * pricing.input + maxOutputTokens * pricing.output;
}

export async function validateModel(
  override?: ResolvedModel,
): Promise<boolean> {
  try {
    const model = override?.model ?? AI_MODEL;
    const client = getClient(override);
    const response = await client.chat.completions.create({
      model,
      messages: [{ role: "user", content: 'Respond with json: {"ok":true}' }],
      response_format: { type: "json_object" },
      max_tokens: 20,
    });
    const content = response.choices[0]?.message?.content;
    if (!content) return false;
    const parsed = JSON.parse(cleanJsonResponse(content));
    return parsed.ok === true;
  } catch (e) {
    console.error("Model validation failed:", (e as Error).message);
    return false;
  }
}

export async function generateJSON<T>(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  override?: ResolvedModel,
): Promise<{
  data: T;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
}> {
  const model = override?.model ?? AI_MODEL;
  const client = getClient(override);

  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    max_tokens: maxTokens,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error(`Empty response from ${model}`);

  const data = JSON.parse(cleanJsonResponse(content)) as T;

  const usage = response.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
  const pricing =
    MODEL_PRICING[model] ?? MODEL_PRICING["gpt-4o-mini"];
  const callCost =
    usage.prompt_tokens * pricing.input +
    usage.completion_tokens * pricing.output;

  totalPromptTokens += usage.prompt_tokens;
  totalCompletionTokens += usage.completion_tokens;
  totalCost += callCost;

  if (totalCost > BUDGET_LIMIT) {
    throw new BudgetExceededError(totalCost, BUDGET_LIMIT);
  }

  return {
    data,
    model,
    usage: {
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
    },
  };
}

export class BudgetExceededError extends Error {
  constructor(
    public spent: number,
    public limit: number,
  ) {
    super(`Budget exceeded ($${spent.toFixed(4)} / $${limit.toFixed(2)})`);
    this.name = "BudgetExceededError";
  }
}

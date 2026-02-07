import "dotenv/config";
import OpenAI from "openai";

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "gpt-4o-mini": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "gpt-4.1-nano": { input: 0.1 / 1_000_000, output: 0.4 / 1_000_000 },
  "gpt-4o": { input: 2.5 / 1_000_000, output: 10 / 1_000_000 },
};

export const AI_MODEL = process.env.AI_MODEL ?? "gpt-4o-mini";
const BUDGET_LIMIT = parseFloat(process.env.AI_BUDGET_LIMIT ?? "1.00");

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  maxRetries: 2,
  timeout: 60_000,
});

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

export function estimateCost(promptChars: number, maxOutputTokens: number): number {
  const pricing = MODEL_PRICING[AI_MODEL] ?? MODEL_PRICING["gpt-4o-mini"];
  const inputTokens = Math.ceil(promptChars / 4);
  return inputTokens * pricing.input + maxOutputTokens * pricing.output;
}

export async function validateModel(): Promise<boolean> {
  try {
    const response = await client.chat.completions.create({
      model: AI_MODEL,
      messages: [{ role: "user", content: 'Respond with json: {"ok":true}' }],
      response_format: { type: "json_object" },
      max_tokens: 20,
    });
    const content = response.choices[0]?.message?.content;
    if (!content) return false;
    const parsed = JSON.parse(content);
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
): Promise<{ data: T; usage: { promptTokens: number; completionTokens: number } }> {
  const response = await client.chat.completions.create({
    model: AI_MODEL,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    max_tokens: maxTokens,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("Empty response from OpenAI");

  const data = JSON.parse(content) as T;

  const usage = response.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
  const pricing = MODEL_PRICING[AI_MODEL] ?? MODEL_PRICING["gpt-4o-mini"];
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

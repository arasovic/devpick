import OpenAI from "openai";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export function createOpenRouterClient(apiKey: string): OpenAI {
  if (!apiKey) throw new Error("OpenRouter API key is required");
  return new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE_URL,
    timeout: 60_000,
    maxRetries: 0,
  });
}

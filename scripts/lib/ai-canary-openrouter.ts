import OpenAI from "openai";
import { z } from "zod";
import { catalogPreflightResultSchema, type CatalogPreflightResult } from "./openrouter-catalog";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export const VERIFIER_CANDIDATES = [
  { model: "google/gemini-3.1-flash-lite", reasoningEffort: "medium" },
  { model: "anthropic/claude-haiku-4.5", reasoningEffort: null },
  { model: "qwen/qwen3.7-plus", reasoningEffort: null },
] as const;

export interface StrictResponseFormat {
  type: "json_schema";
  json_schema: {
    name: string;
    strict: true;
    schema: Record<string, unknown>;
  };
}

export interface OpenRouterChatRequest {
  model: string;
  messages: Array<{ role: "system" | "user"; content: string }>;
  response_format: StrictResponseFormat;
  max_tokens: number;
  provider: {
    require_parameters: true;
    max_price: { prompt: number; completion: number };
  };
  reasoning_effort?: "low" | "medium" | "high";
}

export function buildStrictResponseFormat(name: string, schema: z.ZodType): StrictResponseFormat {
  if (!/^[A-Za-z0-9_-]{1,64}$/u.test(name)) {
    throw new Error("Structured-output schema name must be a safe identifier");
  }
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  if (jsonSchema.type !== "object" || jsonSchema.additionalProperties !== false) {
    throw new Error("Strict structured output requires a closed object JSON Schema");
  }
  return {
    type: "json_schema",
    json_schema: { name, strict: true, schema: jsonSchema },
  };
}

export function buildOpenRouterRequest(input: {
  preflight: CatalogPreflightResult;
  system: string;
  user: string;
  responseSchemaName: string;
  responseSchema: z.ZodType;
}): OpenRouterChatRequest {
  const preflight = catalogPreflightResultSchema.parse(input.preflight);
  if (preflight.eligibleEndpoints.length === 0) {
    throw new Error("OpenRouter request requires an eligible endpoint");
  }
  return {
    model: preflight.model,
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.user },
    ],
    response_format: buildStrictResponseFormat(input.responseSchemaName, input.responseSchema),
    max_tokens: preflight.maxOutputTokens,
    provider: {
      require_parameters: true,
      max_price: preflight.approvedMaxPrice,
    },
    ...(preflight.reasoningEffort ? { reasoning_effort: preflight.reasoningEffort } : {}),
  };
}

export function createOpenRouterClient(apiKey: string): OpenAI {
  if (!apiKey) throw new Error("OpenRouter API key is required");
  return new OpenAI({
    apiKey,
    baseURL: OPENROUTER_BASE_URL,
    timeout: 60_000,
    maxRetries: 0,
  });
}

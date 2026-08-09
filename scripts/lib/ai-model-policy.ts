import { z } from "zod";
import type { OpenRouterChatRequest } from "./ai-canary-openrouter";
import {
  assertCatalogPreflight,
  openRouterEndpointsResponseSchema,
  openRouterModelsResponseSchema,
} from "./openrouter-catalog";

export const OPENROUTER_CATALOG_BASE_URL = "https://openrouter.ai/api/v1";
export const CATALOG_REQUIRED_PARAMETERS = [
  "max_tokens",
  "response_format",
  "structured_outputs",
] as const;

export async function preflightRoleModel(
  policy: RoleModelPolicy
): Promise<{ eligible: true; catalogModelId: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const modelPath = policy.model.split("/").map(encodeURIComponent).join("/");
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const [modelsResponse, endpointsResponse] = await Promise.all([
    fetch(`${OPENROUTER_CATALOG_BASE_URL}/models`, {
      headers,
      signal: AbortSignal.timeout(30_000),
    }),
    fetch(`${OPENROUTER_CATALOG_BASE_URL}/models/${modelPath}/endpoints`, {
      headers,
      signal: AbortSignal.timeout(30_000),
    }),
  ]);
  if (!modelsResponse.ok || !endpointsResponse.ok) {
    throw new Error(`OpenRouter catalog preflight failed for ${policy.model}`);
  }
  const models = openRouterModelsResponseSchema.parse(await modelsResponse.json());
  const endpoints = openRouterEndpointsResponseSchema.parse(await endpointsResponse.json());
  const reasoningEffort = policy.reasoningEffort === "minimal" ? null : policy.reasoningEffort;
  assertCatalogPreflight({
    models,
    endpoints,
    model: policy.model,
    requiredParameters: CATALOG_REQUIRED_PARAMETERS,
    inputTokens: MAX_ROLE_INPUT_BYTES,
    maxOutputTokens: policy.maxOutputTokens,
    maxPrice: {
      prompt: policy.maxInputPricePerMillion / 1_000_000,
      completion: policy.maxOutputPricePerMillion / 1_000_000,
    },
    reasoningEffort,
  });
  return { eligible: true, catalogModelId: policy.model };
}

export const MAX_ROLE_INPUT_BYTES = 100_000;

export type AiRole = "fact_extractor" | "fact_verifier" | "content_writer" | "content_auditor";

export const AI_ROLES: readonly AiRole[] = [
  "fact_extractor",
  "fact_verifier",
  "content_writer",
  "content_auditor",
];

export const aiRoleSchema = z.enum(AI_ROLES);

export const roleModelPolicySchema = z
  .object({
    role: aiRoleSchema,
    model: z.string().min(1),
    reasoningEffort: z.enum(["minimal", "low", "medium", "high"]).nullable(),
    maxInputPricePerMillion: z.number().finite().nonnegative(),
    maxOutputPricePerMillion: z.number().finite().nonnegative(),
    maxOutputTokens: z.number().int().positive(),
    promptVersion: z.string().min(1),
  })
  .strict();

export type RoleModelPolicy = z.infer<typeof roleModelPolicySchema>;

export interface StructuredRoleCall<T> {
  data: T;
  model: string;
  responseModel: string;
  usage: { promptTokens: number; completionTokens: number; cost: number };
  finishReason: string | null;
}

export interface BuildRoleRequestInput {
  policy: RoleModelPolicy;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  systemPrompt: string;
  userPrompt: string;
}

const SAFE_SCHEMA_NAME = /^[A-Za-z0-9_-]{1,64}$/u;
const TRANSPORT_REASONING_EFFORTS = new Set(["low", "medium", "high"]);

function isClosedObjectSchema(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.type === "object" && record.additionalProperties === false;
}

function baseModelName(model: string): string {
  const slash = model.lastIndexOf("/");
  return slash === -1 ? model : model.slice(slash + 1);
}

export function buildRoleRequest(input: BuildRoleRequestInput): OpenRouterChatRequest {
  const policy = roleModelPolicySchema.parse(input.policy);
  if (!SAFE_SCHEMA_NAME.test(input.schemaName)) {
    throw new Error("Structured-output schema name must be a safe identifier");
  }
  if (!isClosedObjectSchema(input.jsonSchema)) {
    throw new Error("Strict structured output requires a closed object JSON Schema");
  }
  return {
    model: policy.model,
    messages: [
      { role: "system", content: input.systemPrompt },
      { role: "user", content: input.userPrompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: input.schemaName, strict: true, schema: input.jsonSchema },
    },
    max_tokens: policy.maxOutputTokens,
    provider: {
      require_parameters: true,
      max_price: {
        prompt: policy.maxInputPricePerMillion,
        completion: policy.maxOutputPricePerMillion,
      },
    },
    ...(policy.reasoningEffort && TRANSPORT_REASONING_EFFORTS.has(policy.reasoningEffort)
      ? { reasoning_effort: policy.reasoningEffort as "low" | "medium" | "high" }
      : {}),
  };
}

export type RoleCallErrorCode =
  | "catalog_ineligible"
  | "unknown_model_pricing"
  | "missing_usage_cost"
  | "response_model_substituted"
  | "schema_invalid"
  | "transport_error"
  | "budget_exceeded"
  | "input_limit_exceeded";

export interface RoleSchemaIssue {
  path: string;
  code: string;
}

export class RoleCallError extends Error {
  constructor(
    readonly code: RoleCallErrorCode,
    readonly cost: number,
    readonly responseModel: string | null = null,
    readonly usage: { promptTokens: number; completionTokens: number } | null = null,
    readonly requestedModel: string | null = null,
    readonly transportStatus: number | null = null,
    readonly schemaIssues: RoleSchemaIssue[] = [],
    readonly finishReason: string | null = null
  ) {
    super(code);
    this.name = "RoleCallError";
  }
}

function readTransportStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) return null;
  const status = error.status;
  return typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : null;
}

export interface RoleTransportResponse {
  model: string;
  choices: Array<{
    message: { content: string | null };
    finish_reason: string | null;
  }>;
  usage: { prompt_tokens?: number; completion_tokens?: number; cost?: number } | null;
}

export interface RoleTransportClient {
  chat: {
    completions: {
      create(request: OpenRouterChatRequest): Promise<RoleTransportResponse>;
    };
  };
}

export interface CallStructuredRoleInput<T> extends BuildRoleRequestInput {
  preflight: { eligible: true; catalogModelId: string };
  schema: z.ZodType<T>;
  reserveBudget: (worstCaseCost: number) => void;
  client: RoleTransportClient;
  maxInputBytes?: number;
}

export async function callStructuredRole<T>(
  input: CallStructuredRoleInput<T>
): Promise<StructuredRoleCall<T>> {
  if (
    !Number.isFinite(input.policy.maxInputPricePerMillion) ||
    !Number.isFinite(input.policy.maxOutputPricePerMillion) ||
    input.policy.maxInputPricePerMillion < 0 ||
    input.policy.maxOutputPricePerMillion < 0
  ) {
    throw new RoleCallError("unknown_model_pricing", 0, null, null, input.policy.model);
  }
  const policy = roleModelPolicySchema.parse(input.policy);

  if (input.preflight.eligible !== true || !input.preflight.catalogModelId) {
    throw new RoleCallError("catalog_ineligible", 0, null, null, policy.model);
  }

  const worstCaseInputBytes = input.maxInputBytes ?? MAX_ROLE_INPUT_BYTES;
  const request = buildRoleRequest(input);
  const serializedRequest = JSON.stringify(request);
  const requestBytes = Buffer.byteLength(serializedRequest, "utf8");
  if (requestBytes > worstCaseInputBytes) {
    throw new RoleCallError("input_limit_exceeded", 0, null, null, policy.model);
  }

  const worstCaseCost =
    (worstCaseInputBytes / 1_000_000) * policy.maxInputPricePerMillion +
    (policy.maxOutputTokens / 1_000_000) * policy.maxOutputPricePerMillion;
  try {
    input.reserveBudget(worstCaseCost);
  } catch (error) {
    if (error instanceof RoleCallError && !error.requestedModel) {
      throw new RoleCallError(
        error.code,
        error.cost,
        error.responseModel,
        error.usage,
        policy.model,
        error.transportStatus,
        error.schemaIssues,
        error.finishReason
      );
    }
    throw error;
  }

  let response: RoleTransportResponse;
  try {
    response = await input.client.chat.completions.create(request);
  } catch (error) {
    throw new RoleCallError(
      "transport_error",
      0,
      null,
      null,
      policy.model,
      readTransportStatus(error)
    );
  }

  const responseModel =
    typeof response.model === "string" && response.model.length > 0 ? response.model : "";
  const promptTokens = response.usage?.prompt_tokens ?? 0;
  const completionTokens = response.usage?.completion_tokens ?? 0;
  const rawCost = response.usage?.cost;
  const observedCost =
    typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : 0;
  if (
    !responseModel ||
    baseModelName(responseModel) !== baseModelName(input.preflight.catalogModelId)
  ) {
    throw new RoleCallError(
      "response_model_substituted",
      observedCost,
      responseModel || null,
      { promptTokens, completionTokens },
      policy.model
    );
  }
  if (typeof rawCost !== "number" || !Number.isFinite(rawCost) || rawCost < 0) {
    throw new RoleCallError(
      "missing_usage_cost",
      0,
      responseModel,
      { promptTokens, completionTokens },
      policy.model
    );
  }

  const usage = {
    promptTokens: response.usage?.prompt_tokens ?? 0,
    completionTokens: response.usage?.completion_tokens ?? 0,
    cost: rawCost,
  };
  const content = response.choices[0]?.message?.content ?? null;
  const finishReason = response.choices[0]?.finish_reason ?? null;

  if (content === null) {
    throw new RoleCallError(
      "schema_invalid",
      usage.cost,
      responseModel,
      {
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
      },
      policy.model,
      null,
      [{ path: "$", code: "missing_content" }],
      finishReason
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new RoleCallError(
      "schema_invalid",
      usage.cost,
      responseModel,
      {
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
      },
      policy.model,
      null,
      [{ path: "$", code: "invalid_json" }],
      finishReason
    );
  }
  const result = input.schema.safeParse(parsed);
  if (!result.success) {
    throw new RoleCallError(
      "schema_invalid",
      usage.cost,
      responseModel,
      {
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
      },
      policy.model,
      null,
      result.error.issues.slice(0, 10).map((issue) => ({
        path: issue.path.length === 0 ? "$" : issue.path.map(String).join("."),
        code: issue.code,
      })),
      finishReason
    );
  }

  return {
    data: result.data,
    model: policy.model,
    responseModel,
    usage,
    finishReason,
  };
}

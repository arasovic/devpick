import { z } from "zod";

const pricingSchema = z
  .object({
    prompt: z.string().min(1),
    completion: z.string().min(1),
  })
  .passthrough();

const architectureSchema = z
  .object({
    output_modalities: z.array(z.string()),
  })
  .passthrough();

const modelSchema = z
  .object({
    id: z.string().min(1),
    context_length: z.number().int().positive(),
    architecture: architectureSchema,
    pricing: pricingSchema,
    supported_parameters: z.array(z.string()),
  })
  .passthrough();

export const openRouterModelsResponseSchema = z
  .object({
    data: z.array(modelSchema),
  })
  .passthrough();

const endpointSchema = z
  .object({
    name: z.string().min(1),
    provider_name: z.string().min(1),
    model_id: z.string().min(1),
    context_length: z.number().int().positive(),
    max_prompt_tokens: z.number().int().positive().nullable(),
    max_completion_tokens: z.number().int().positive().nullable(),
    pricing: pricingSchema,
    supported_parameters: z.array(z.string()),
    status: z.number().int(),
  })
  .passthrough();

export const openRouterEndpointsResponseSchema = z
  .object({
    data: z
      .object({
        id: z.string().min(1),
        endpoints: z.array(endpointSchema),
      })
      .passthrough(),
  })
  .passthrough();

const normalizedPriceSchema = z
  .object({
    prompt: z.number().finite().nonnegative(),
    completion: z.number().finite().nonnegative(),
  })
  .strict();

const eligibleEndpointSchema = z
  .object({
    name: z.string().min(1),
    providerName: z.string().min(1),
    modelId: z.string().min(1),
    contextLength: z.number().int().positive(),
    maxCompletionTokens: z.number().int().positive(),
    supportedParameters: z.array(z.string()),
    pricing: normalizedPriceSchema,
  })
  .strict();

export const catalogPreflightResultSchema = z
  .object({
    model: z.string().min(1),
    requestedParameters: z.array(z.string().min(1)).min(1),
    reasoningEffort: z.enum(["low", "medium", "high"]).nullable(),
    approvedMaxPrice: normalizedPriceSchema,
    conservativePrice: normalizedPriceSchema,
    inputTokens: z.number().int().nonnegative(),
    maxOutputTokens: z.number().int().positive(),
    eligibleEndpoints: z.array(eligibleEndpointSchema).min(1),
  })
  .strict()
  .superRefine((value, context) => {
    value.eligibleEndpoints.forEach((endpoint, index) => {
      if (endpoint.modelId !== value.model) {
        context.addIssue({
          code: "custom",
          path: ["eligibleEndpoints", index, "modelId"],
          message: "Eligible endpoint model must match the preflight model",
        });
      }
    });
  });

export type CatalogPreflightResult = z.infer<typeof catalogPreflightResultSchema>;
export type EligibleEndpoint = z.infer<typeof eligibleEndpointSchema>;

export interface CatalogPreflightInput {
  models: unknown;
  endpoints: unknown;
  model: string;
  requiredParameters: readonly string[];
  inputTokens: number;
  maxOutputTokens: number;
  maxPrice: { prompt: number; completion: number };
  reasoningEffort: "low" | "medium" | "high" | null;
}

function parsePrice(value: string, field: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`OpenRouter ${field} price must be finite and nonnegative`);
  }
  return parsed;
}

function normalizeEndpoint(endpoint: z.infer<typeof endpointSchema>): EligibleEndpoint {
  if (endpoint.max_completion_tokens === null) {
    throw new Error("OpenRouter endpoint completion limit is unavailable");
  }
  return {
    name: endpoint.name,
    providerName: endpoint.provider_name,
    modelId: endpoint.model_id,
    contextLength: endpoint.context_length,
    maxCompletionTokens: endpoint.max_completion_tokens,
    supportedParameters: [...endpoint.supported_parameters],
    pricing: {
      prompt: parsePrice(endpoint.pricing.prompt, "prompt"),
      completion: parsePrice(endpoint.pricing.completion, "completion"),
    },
  };
}

export function selectEligibleEndpoints(input: CatalogPreflightInput): EligibleEndpoint[] {
  const models = openRouterModelsResponseSchema.parse(input.models);
  const endpoints = openRouterEndpointsResponseSchema.parse(input.endpoints);
  const model = models.data.find((candidate) => candidate.id === input.model);
  if (!model) throw new Error(`Model ${input.model} is missing from OpenRouter catalog`);
  if (!model.architecture.output_modalities.includes("text")) {
    throw new Error(`Model ${input.model} does not advertise text output`);
  }

  for (const parameter of input.requiredParameters) {
    if (!model.supported_parameters.includes(parameter)) {
      throw new Error(`OpenRouter model ${input.model} does not support ${parameter}`);
    }
  }
  if (input.reasoningEffort && !model.supported_parameters.includes("reasoning_effort")) {
    throw new Error(`OpenRouter model ${input.model} does not support reasoning_effort`);
  }
  if (endpoints.data.id !== input.model) {
    throw new Error(`Endpoint catalog model ${endpoints.data.id} does not match ${input.model}`);
  }

  return endpoints.data.endpoints
    .filter((endpoint) => endpoint.model_id === input.model)
    .filter((endpoint) => endpoint.status === 0)
    .filter((endpoint) =>
      input.requiredParameters.every((parameter) =>
        endpoint.supported_parameters.includes(parameter)
      )
    )
    .filter(
      (endpoint) =>
        !input.reasoningEffort || endpoint.supported_parameters.includes("reasoning_effort")
    )
    .filter((endpoint) => endpoint.context_length >= input.inputTokens + input.maxOutputTokens)
    .filter(
      (endpoint) =>
        endpoint.max_prompt_tokens === null || endpoint.max_prompt_tokens >= input.inputTokens
    )
    .filter(
      (endpoint) =>
        endpoint.max_completion_tokens !== null &&
        endpoint.max_completion_tokens >= input.maxOutputTokens
    )
    .map(normalizeEndpoint)
    .filter(
      (endpoint) =>
        endpoint.pricing.prompt <= input.maxPrice.prompt &&
        endpoint.pricing.completion <= input.maxPrice.completion
    );
}

export function assertCatalogPreflight(input: CatalogPreflightInput): CatalogPreflightResult {
  if (!Number.isInteger(input.inputTokens) || input.inputTokens < 0) {
    throw new Error("Catalog inputTokens must be a nonnegative integer");
  }
  if (!Number.isInteger(input.maxOutputTokens) || input.maxOutputTokens <= 0) {
    throw new Error("Catalog maxOutputTokens must be a positive integer");
  }
  normalizedPriceSchema.parse(input.maxPrice);
  if (input.requiredParameters.length === 0) {
    throw new Error("Catalog preflight requires at least one parameter");
  }

  const eligibleEndpoints = selectEligibleEndpoints(input);
  if (eligibleEndpoints.length === 0) {
    throw new Error(`No eligible endpoint for ${input.model}`);
  }
  const conservativePrice = eligibleEndpoints.reduce(
    (maximum, endpoint) => ({
      prompt: Math.max(maximum.prompt, endpoint.pricing.prompt),
      completion: Math.max(maximum.completion, endpoint.pricing.completion),
    }),
    { prompt: 0, completion: 0 }
  );

  return catalogPreflightResultSchema.parse({
    model: input.model,
    requestedParameters: [...input.requiredParameters],
    reasoningEffort: input.reasoningEffort,
    approvedMaxPrice: input.maxPrice,
    conservativePrice,
    inputTokens: input.inputTokens,
    maxOutputTokens: input.maxOutputTokens,
    eligibleEndpoints,
  });
}

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
export const boundedCatalogSnapshotSchema = z
  .object({
    checkedAt: z.iso.datetime(),
    modelsUrl: z.url(),
    endpointsUrl: z.url(),
    modelsResponseHash: sha256Schema,
    endpointsResponseHash: sha256Schema,
    model: z.string().min(1),
    reasoningEffort: z.enum(["low", "medium", "high"]).nullable(),
    requestedParameters: z.array(z.string().min(1)),
    approvedMaxPrice: normalizedPriceSchema,
    conservativePrice: normalizedPriceSchema,
    inputTokens: z.number().int().nonnegative(),
    maxOutputTokens: z.number().int().positive(),
    eligibleEndpoints: z.array(eligibleEndpointSchema).min(1),
  })
  .strict();

export function summarizeCatalogSnapshot(input: {
  checkedAt: string;
  modelsUrl: string;
  endpointsUrl: string;
  modelsResponseHash: string;
  endpointsResponseHash: string;
  preflight: CatalogPreflightResult;
}): z.infer<typeof boundedCatalogSnapshotSchema> {
  const preflight = catalogPreflightResultSchema.parse(input.preflight);
  return boundedCatalogSnapshotSchema.parse({
    checkedAt: input.checkedAt,
    modelsUrl: input.modelsUrl,
    endpointsUrl: input.endpointsUrl,
    modelsResponseHash: input.modelsResponseHash,
    endpointsResponseHash: input.endpointsResponseHash,
    model: preflight.model,
    reasoningEffort: preflight.reasoningEffort,
    requestedParameters: preflight.requestedParameters,
    approvedMaxPrice: preflight.approvedMaxPrice,
    conservativePrice: preflight.conservativePrice,
    inputTokens: preflight.inputTokens,
    maxOutputTokens: preflight.maxOutputTokens,
    eligibleEndpoints: preflight.eligibleEndpoints,
  });
}

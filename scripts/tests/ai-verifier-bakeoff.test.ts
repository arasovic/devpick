import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import OpenAI from "openai";
import { z } from "zod";
import { writeJsonExclusiveAtomic, writeTextAtomic } from "../lib/ai-canary-artifacts";
import {
  VERIFIER_CANDIDATES,
  buildOpenRouterRequest,
  createOpenRouterClient,
} from "../lib/ai-canary-openrouter";
import { groundingVerificationSchema } from "../lib/ai-response-schemas";
import {
  buildVerifierPrompt,
  estimateInputTokens,
  estimateVerifierRunCost,
  evaluateVerifierResponse,
  parseVerifierOptions,
  verifierCorpusSchema,
  type VerifierCase,
  type VerifierEvaluation,
} from "../lib/ai-verifier-bakeoff";
import { assertCatalogPreflight, type CatalogPreflightResult } from "../lib/openrouter-catalog";

const artifactRoot = resolve("artifacts/ai-verifier-bakeoff");
const modelsUrl = "https://openrouter.ai/api/v1/models";
const candidateSettings = {
  "google/gemini-3.1-flash-lite": { prompt: 0.00000025, completion: 0.0000015 },
  "anthropic/claude-haiku-4.5": { prompt: 0.000001, completion: 0.000005 },
  "qwen/qwen3.7-plus": { prompt: 0.00000032, completion: 0.00000128 },
} as const;

const evaluationSchema = z
  .object({
    passed: z.boolean(),
    schemaValid: z.boolean(),
    claimCoverageValid: z.boolean(),
    verdictMatches: z.boolean(),
    deterministicEvidenceValid: z.boolean().nullable(),
    identityValid: z.boolean().nullable(),
    violations: z.array(z.string()),
  })
  .strict();

const attemptErrorSchema = z
  .object({
    message: z.string().max(2_000),
    status: z.number().int().nullable(),
    errorType: z.string().max(255).nullable(),
    providerCode: z.string().max(255).nullable(),
    providerMessage: z.string().max(2_000).nullable(),
  })
  .strict();

const attemptSchema = z
  .object({
    schemaVersion: z.literal(1),
    runId: z.string(),
    model: z.string(),
    caseId: z.string(),
    promptHash: z.string().regex(/^[a-f0-9]{64}$/u),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    durationMs: z.number().int().nonnegative(),
    rawResponse: z.string().nullable(),
    usage: z
      .object({
        promptTokens: z.number().int().nonnegative(),
        completionTokens: z.number().int().nonnegative(),
      })
      .strict(),
    cost: z
      .object({
        projected: z.number().nonnegative(),
        observed: z.number().nonnegative(),
        currency: z.literal("USD"),
      })
      .strict(),
    evaluation: evaluationSchema.nullable(),
    error: z.union([z.string(), attemptErrorSchema]).nullable(),
  })
  .strict();

type Attempt = z.infer<typeof attemptSchema>;

function out(message: string): void {
  process.stdout.write(`${message}\n`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, maximum = 2_000): string | null {
  if (typeof value === "string") return value.slice(0, maximum);
  if (value === null || value === undefined) return null;
  return JSON.stringify(value).slice(0, maximum);
}

function describeError(cause: unknown): z.infer<typeof attemptErrorSchema> {
  if (!(cause instanceof OpenAI.APIError)) {
    return {
      message: cause instanceof Error ? cause.message.slice(0, 2_000) : "Unknown verifier error",
      status: null,
      errorType: null,
      providerCode: null,
      providerMessage: null,
    };
  }
  const body = isRecord(cause.error) ? cause.error : {};
  const metadata = isRecord(body.metadata) ? body.metadata : {};
  return {
    message: cause.message.slice(0, 2_000),
    status: cause.status ?? null,
    errorType: boundedString(metadata.error_type, 255),
    providerCode: boundedString(metadata.provider_code, 255),
    providerMessage: boundedString(metadata.raw),
  };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`OpenRouter catalog request failed: HTTP ${response.status}`);
  return response.json();
}

function projectedCost(preflight: CatalogPreflightResult): number {
  return (
    preflight.inputTokens * preflight.conservativePrice.prompt +
    preflight.maxOutputTokens * preflight.conservativePrice.completion
  );
}

function modelKey(model: string): string {
  return createHash("sha256").update(model).digest("hex").slice(0, 12);
}

function promptHash(testCase: VerifierCase): string {
  const prompt = buildVerifierPrompt(testCase);
  return createHash("sha256").update(`${prompt.system}\n${prompt.user}`).digest("hex");
}

function renderSummary(runId: string, attempts: Attempt[]): string {
  const observedCost = attempts.reduce((sum, attempt) => sum + attempt.cost.observed, 0);
  const lines = [
    "# AI Verifier Bakeoff",
    "",
    `- Run: \`${runId}\``,
    `- Attempts: ${attempts.length}`,
    `- Passed: ${attempts.filter((attempt) => attempt.evaluation?.passed).length}`,
    `- Errors: ${attempts.filter((attempt) => attempt.error).length}`,
    `- Observed cost: $${observedCost.toFixed(6)}`,
    "",
    "| Model | Case | Result | Cost |",
    "| --- | --- | --- | ---: |",
  ];
  for (const attempt of attempts) {
    const result = attempt.error ? "error" : attempt.evaluation?.passed ? "pass" : "fail";
    lines.push(
      `| ${attempt.model} | ${attempt.caseId} | ${result} | $${attempt.cost.observed.toFixed(6)} |`
    );
  }
  return `${lines.join("\n")}\n`;
}

async function main(): Promise<void> {
  const options = parseVerifierOptions(process.argv.slice(2));
  const corpus = verifierCorpusSchema.parse(
    await readJson("scripts/tests/fixtures/ai-verifier-corpus.json")
  );
  const selectedCandidates = VERIFIER_CANDIDATES.filter(
    (candidate) => !options.models || options.models.includes(candidate.model)
  );
  const selectedCases = corpus.cases.filter(
    (testCase) => !options.cases || options.cases.includes(testCase.id)
  );
  const unknownModels = options.models?.filter(
    (model) => !VERIFIER_CANDIDATES.some((candidate) => candidate.model === model)
  );
  const unknownCases = options.cases?.filter(
    (caseId) => !corpus.cases.some((testCase) => testCase.id === caseId)
  );
  if (unknownModels?.length) throw new Error(`Unknown verifier model: ${unknownModels.join(", ")}`);
  if (unknownCases?.length) throw new Error(`Unknown verifier case: ${unknownCases.join(", ")}`);
  const frozenPrices = selectedCandidates.map((candidate) => candidateSettings[candidate.model]);
  const frozenEstimate = estimateVerifierRunCost(selectedCases, frozenPrices);

  if (!options.approved) {
    out(
      `Dry run: ${frozenEstimate.calls} verifier calls, frozen-price maximum $${frozenEstimate.maximumCost.toFixed(6)}.`
    );
    out(
      "No network request or artifact write was performed. Use --yes --max-cost=<USD> after approval."
    );
    return;
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is required for an approved run");
  const models = await fetchJson(modelsUrl);
  const preflights: Array<{ testCase: VerifierCase; preflight: CatalogPreflightResult }> = [];

  for (const candidate of selectedCandidates) {
    const endpoints = await fetchJson(
      `https://openrouter.ai/api/v1/models/${candidate.model}/endpoints`
    );
    for (const testCase of selectedCases) {
      const prompt = buildVerifierPrompt(testCase);
      preflights.push({
        testCase,
        preflight: assertCatalogPreflight({
          models,
          endpoints,
          model: candidate.model,
          requiredParameters: ["max_tokens", "response_format", "structured_outputs"],
          inputTokens: estimateInputTokens(prompt.system, prompt.user),
          maxOutputTokens: prompt.maxTokens,
          maxPrice: candidateSettings[candidate.model],
          reasoningEffort: candidate.reasoningEffort,
        }),
      });
    }
  }

  const maximumCost = preflights.reduce((sum, item) => sum + projectedCost(item.preflight), 0);
  if (options.maxCost === null || maximumCost > options.maxCost) {
    throw new Error(
      `Preflight maximum $${maximumCost.toFixed(6)} exceeds approved cap $${(options.maxCost ?? 0).toFixed(6)}`
    );
  }

  const client = createOpenRouterClient(apiKey);
  if (client.maxRetries !== 0) throw new Error("Verifier client must disable retries");
  const runId = new Date().toISOString().replace(/[:.]/gu, "-");
  const runDirectory = resolve(artifactRoot, runId);
  const attempts: Attempt[] = [];

  for (const { testCase, preflight } of preflights) {
    const prompt = buildVerifierPrompt(testCase);
    const startedAt = new Date();
    let rawResponse: string | null = null;
    let usage = { promptTokens: 0, completionTokens: 0 };
    let evaluation: VerifierEvaluation | null = null;
    let error: z.infer<typeof attemptErrorSchema> | null = null;
    try {
      const request = buildOpenRouterRequest({
        preflight,
        system: prompt.system,
        user: prompt.user,
        responseSchemaName: "grounding_verification",
        responseSchema: groundingVerificationSchema,
      });
      const response = await client.chat.completions.create(
        request as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming
      );
      rawResponse = response.choices[0]?.message.content ?? null;
      usage = {
        promptTokens: response.usage?.prompt_tokens ?? 0,
        completionTokens: response.usage?.completion_tokens ?? 0,
      };
      evaluation = evaluateVerifierResponse(testCase, rawResponse ?? "");
    } catch (cause) {
      error = describeError(cause);
    }
    const finishedAt = new Date();
    const attempt = attemptSchema.parse({
      schemaVersion: 1,
      runId,
      model: preflight.model,
      caseId: testCase.id,
      promptHash: promptHash(testCase),
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      rawResponse,
      usage,
      cost: {
        projected: projectedCost(preflight),
        observed:
          usage.promptTokens * preflight.conservativePrice.prompt +
          usage.completionTokens * preflight.conservativePrice.completion,
        currency: "USD",
      },
      evaluation,
      error,
    });
    await writeJsonExclusiveAtomic(
      resolve(runDirectory, modelKey(preflight.model), `${testCase.id}.json`),
      attempt,
      attemptSchema
    );
    attempts.push(attempt);
  }

  await writeJsonExclusiveAtomic(
    resolve(runDirectory, "summary.json"),
    { schemaVersion: 1, runId, maximumCost, attempts },
    z
      .object({
        schemaVersion: z.literal(1),
        runId: z.string(),
        maximumCost: z.number().nonnegative(),
        attempts: z.array(attemptSchema),
      })
      .strict()
  );
  await writeTextAtomic(resolve(runDirectory, "summary.md"), renderSummary(runId, attempts));
  out(`Saved verifier results to ${runDirectory}`);
  if (attempts.some((attempt) => attempt.error || !attempt.evaluation?.passed))
    process.exitCode = 1;
}

await main();

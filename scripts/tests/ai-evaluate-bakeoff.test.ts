import "dotenv/config";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import OpenAI from "openai";
import { createOpenRouterClient } from "../lib/ai/openrouter-client";
import {
  getBakeoffPrice,
  buildBatchChunks,
  estimateInputTokens,
  evaluateChunkResponse,
  evaluationFixtureSchema,
  parseBakeoffOptions,
  projectedChunkCost,
  renderMetricsTable,
  summarizeRun,
  type CandidateVerdict,
  type ChunkAttempt,
  type RunMetrics,
} from "../lib/discovery/evaluation-bakeoff";
import { assertCatalogPreflight, type CatalogPreflightResult } from "../lib/ai/openrouter-catalog";

const fixturePath = "scripts/tests/fixtures/evaluation-bakeoff-w43.json";
const artifactRoot = resolve("artifacts/ai-evaluate-bakeoff");
const modelsUrl = "https://openrouter.ai/api/v1/models";

async function writeArtifact(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, { flag: "wx" });
}

function out(message: string): void {
  process.stdout.write(`${message}\n`);
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`OpenRouter catalog request failed: HTTP ${response.status}`);
  return response.json();
}

function modelKey(label: string): string {
  return `${label.replace(/[^a-z0-9.-]+/giu, "_")}-${createHash("sha256").update(label).digest("hex").slice(0, 8)}`;
}

function describeError(cause: unknown): string {
  if (cause instanceof OpenAI.APIError) {
    return `HTTP ${cause.status ?? "?"}: ${cause.message}`.slice(0, 1_000);
  }
  return cause instanceof Error ? cause.message.slice(0, 1_000) : "Unknown error";
}

async function main(): Promise<void> {
  const options = parseBakeoffOptions(process.argv.slice(2));
  const fixture = evaluationFixtureSchema.parse(JSON.parse(await readFile(fixturePath, "utf8")));
  const chunks = fixture.batches.flatMap((batch) => buildBatchChunks(batch));
  const projected = options.variants.reduce(
    (total, variant) =>
      total +
      chunks.reduce((sum, chunk) => sum + projectedChunkCost(chunk, variant.model), 0) *
        options.repeats,
    0
  );
  out(
    `Evaluation bake-off: ${options.variants.map((variant) => variant.label).join(", ")}; ${fixture.batches.length} batches, ${chunks.length} chunks (${chunks.map((chunk) => chunk.names.length).join("/")}), ${options.repeats} repeat(s)`
  );
  out(`Projected maximum: $${projected.toFixed(4)}`);

  if (!options.approved) {
    out(
      "Dry run: no network request or artifact write. Use --yes --max-cost=<USD> after approval."
    );
    return;
  }
  if (options.maxCost === null || projected > options.maxCost) {
    throw new Error(
      `Projected maximum $${projected.toFixed(4)} exceeds approved cap $${(options.maxCost ?? 0).toFixed(4)}`
    );
  }
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is required for an approved run");

  const models = await fetchJson(modelsUrl);
  const preflights = new Map<string, CatalogPreflightResult>();
  for (const variant of options.variants) {
    const endpoints = await fetchJson(
      `https://openrouter.ai/api/v1/models/${variant.model}/endpoints`
    );
    const largest = chunks.reduce((max, chunk) =>
      estimateInputTokens(chunk.system, chunk.user) > estimateInputTokens(max.system, max.user)
        ? chunk
        : max
    );
    preflights.set(
      variant.label,
      assertCatalogPreflight({
        models,
        endpoints,
        model: variant.model,
        requiredParameters: [
          "max_tokens",
          "response_format",
          "structured_outputs",
          ...(variant.reasoningEffort ? ["reasoning"] : []),
        ],
        inputTokens: estimateInputTokens(largest.system, largest.user),
        maxOutputTokens: Math.max(...chunks.map((chunk) => chunk.maxTokens)),
        maxPrice: getBakeoffPrice(variant.model),
        reasoningEffort: null,
      })
    );
  }

  const client = createOpenRouterClient(apiKey);
  const runId = new Date().toISOString().replace(/[:.]/gu, "-");
  const runDirectory = resolve(artifactRoot, runId);
  const categorySlugs = new Set(fixture.allCategories.map((category) => category.slug));
  const runs: Array<{ label: string; repeat: number; attempts: ChunkAttempt[] }> = [];
  let spent = 0;

  for (let repeat = 1; repeat <= options.repeats; repeat++) {
    for (const variant of options.variants) {
      const preflight = preflights.get(variant.label)!;
      const attempts: ChunkAttempt[] = [];
      for (const chunk of chunks) {
        const request = {
          model: variant.model,
          messages: [
            { role: "system", content: chunk.system },
            { role: "user", content: chunk.user },
          ],
          response_format: { type: "json_object" },
          max_tokens: chunk.maxTokens,
          provider: {
            require_parameters: true,
            max_price: {
              prompt: preflight.approvedMaxPrice.prompt * 1_000_000,
              completion: preflight.approvedMaxPrice.completion * 1_000_000,
            },
          },
          usage: { include: true },
          ...(variant.reasoningEffort ? { reasoning: { effort: variant.reasoningEffort } } : {}),
        };
        const startedAt = Date.now();
        let raw: string | null = null;
        let finishReason: string | null = null;
        let usage: Record<string, unknown> = {};
        let error: string | null = null;
        try {
          const response = await client.chat.completions.create(
            request as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming
          );
          raw = response.choices[0]?.message?.content ?? null;
          finishReason = response.choices[0]?.finish_reason ?? null;
          usage = (response.usage ?? {}) as unknown as Record<string, unknown>;
        } catch (cause) {
          error = describeError(cause);
        }
        const promptTokens = Number(usage.prompt_tokens ?? 0);
        const completionTokens = Number(usage.completion_tokens ?? 0);
        const details = (usage.completion_tokens_details ?? {}) as Record<string, unknown>;
        const costDetails = (usage.cost_details ?? {}) as Record<string, unknown>;
        const byokCost =
          usage.is_byok === true ? Number(costDetails.upstream_inference_cost ?? 0) : 0;
        const reportedCost = typeof usage.cost === "number" ? usage.cost + byokCost : null;
        const observedCost =
          reportedCost ??
          promptTokens * preflight.conservativePrice.prompt +
            completionTokens * preflight.conservativePrice.completion;
        const evaluation = error
          ? {
              decisions: [],
              unknownNames: [],
              duplicateNames: [],
              missingNames: chunk.names,
              schemaValid: false,
              error,
            }
          : evaluateChunkResponse(raw, chunk.names, categorySlugs);
        const attempt: ChunkAttempt = {
          batchId: chunk.batchId,
          names: chunk.names,
          finishReason,
          evaluation,
          promptTokens,
          completionTokens,
          reasoningTokens: Number(details.reasoning_tokens ?? 0),
          observedCost,
        };
        attempts.push(attempt);
        spent += observedCost;
        await writeArtifact(
          resolve(
            runDirectory,
            modelKey(variant.label),
            `r${repeat}-${chunk.batchId}-chunk${chunk.index + 1}.json`
          ),
          `${JSON.stringify(
            {
              variant,
              repeat,
              chunk: { batchId: chunk.batchId, index: chunk.index, names: chunk.names },
              maxTokens: chunk.maxTokens,
              durationMs: Date.now() - startedAt,
              finishReason,
              usage,
              reportedCost,
              observedCost,
              raw,
              evaluation,
            },
            null,
            2
          )}\n`
        );
        out(
          `${evaluation.schemaValid ? "PASS" : "FAIL"} ${variant.label} r${repeat} ${chunk.batchId}#${chunk.index + 1} (${chunk.names.length}) finish=${finishReason ?? "-"} out=${completionTokens} reasoning=${attempt.reasoningTokens} $${observedCost.toFixed(5)}${evaluation.error ? ` ${evaluation.error.replace(/\s+/gu, " ").slice(0, 160)}` : ""}`
        );
        if (spent > options.maxCost) {
          throw new Error(`Observed spend $${spent.toFixed(4)} exceeded cap`);
        }
      }
      runs.push({ label: variant.label, repeat, attempts });
    }
  }

  const baselineRun = runs.find((run) => run.label === "openai/gpt-4.1" && run.repeat === 1);
  const baseline = baselineRun
    ? summarizeRun({ ...baselineRun, fixture, baseline: null }).verdicts
    : null;
  const rows: RunMetrics[] = [];
  const verdictsByRun: Record<string, CandidateVerdict[]> = {};
  for (const run of runs) {
    const { metrics, verdicts } = summarizeRun({
      ...run,
      fixture,
      baseline: run === baselineRun ? null : baseline,
    });
    rows.push(metrics);
    verdictsByRun[`${run.label}#${run.repeat}`] = verdicts;
  }

  const table = renderMetricsTable(rows);
  await writeArtifact(
    resolve(runDirectory, "summary.json"),
    `${JSON.stringify({ runId, projected, spent, rows, verdictsByRun }, null, 2)}\n`
  );
  await writeArtifact(
    resolve(runDirectory, "summary.md"),
    `# Evaluation model bake-off\n\n- Run: \`${runId}\`\n- Fixture: \`${fixturePath}\`\n- Spent: $${spent.toFixed(4)} (cap $${options.maxCost.toFixed(2)})\n\n${table}`
  );
  out(`\n${table}`);
  out(`Total spent: $${spent.toFixed(4)} / $${options.maxCost.toFixed(2)}`);
  out(`Saved results to ${runDirectory}`);
  if (rows.some((row) => row.validChunks !== row.chunks)) process.exitCode = 1;
}

await main();

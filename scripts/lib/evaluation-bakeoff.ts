import { z } from "zod";
import { createEvaluationResponseSchema } from "./ai-response-schemas";
import {
  DEFAULT_MAX_APPROVE,
  MAX_CANDIDATES_PER_CALL,
  MIN_SCORE,
  chunkCandidatesByCategory,
  selectEvaluationDecisions,
  type EvaluationDecision,
} from "./evaluation-selection";
import { parseValidatedJson } from "./openai";
import {
  buildCandidateEvaluationPrompt,
  type CandidateForEval,
  type CategoryContext,
} from "./prompts";

export const MAX_BAKEOFF_COST = 1;
export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const EVALUATION_BAKEOFF_PRICES: Record<string, { prompt: number; completion: number }> = {
  "openai/gpt-4.1": { prompt: 0.000002, completion: 0.000008 },
  "openai/gpt-6-luna": { prompt: 0.0000001, completion: 0.0000005 },
  "openai/gpt-5.6-luna": { prompt: 0.0000002, completion: 0.0000012 },
  "openai/gpt-6-sol": { prompt: 0.000002, completion: 0.00001 },
};

export const DEFAULT_BAKEOFF_MODELS = Object.keys(EVALUATION_BAKEOFF_PRICES);

const nameSchema = z.string().trim().min(1).max(214);
const countSchema = z.number().int().nonnegative();

const fixtureCandidateSchema = z
  .object({
    name: nameSchema,
    description: z.string(),
    suggestedCategory: nameSchema,
    weeklyDownloads: countSchema,
    stars: countSchema.nullable(),
    npmPopularity: z.number(),
    npmQuality: z.number(),
  })
  .strict();

const fixtureCategorySchema = z
  .object({
    slug: nameSchema,
    name: nameSchema,
    existingPackages: z.array(
      z
        .object({
          name: nameSchema,
          weeklyDownloads: countSchema.nullable(),
          stars: countSchema.nullable(),
        })
        .strict()
    ),
  })
  .strict();

const fixtureBatchSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/u),
    runId: z.string().regex(/^\d+$/u),
    sourceCommit: z.string().regex(/^[a-f0-9]{40}$/u),
    categories: z.array(fixtureCategorySchema).min(1),
    candidates: z.array(fixtureCandidateSchema).min(1),
    history: z.array(
      z
        .object({
          name: nameSchema,
          score: z.number().int().min(0).max(100),
          outcome: z.enum(["approve", "defer", "reject", "blocklist"]),
        })
        .strict()
    ),
    human: z.record(nameSchema, z.enum(["approve", "reject"])),
  })
  .strict()
  .superRefine((batch, context) => {
    const names = batch.candidates.map((candidate) => candidate.name);
    const slugs = new Set(batch.categories.map((category) => category.slug));
    if (new Set(names).size !== names.length) {
      context.addIssue({ code: "custom", message: `${batch.id} has duplicate candidates` });
    }
    for (const candidate of batch.candidates) {
      if (!slugs.has(candidate.suggestedCategory)) {
        context.addIssue({ code: "custom", message: `${candidate.name} has no category context` });
      }
    }
    const historyNames = batch.history.map((entry) => entry.name).sort();
    if (JSON.stringify(historyNames) !== JSON.stringify([...names].sort())) {
      context.addIssue({
        code: "custom",
        message: `${batch.id} history does not match candidates`,
      });
    }
    for (const name of Object.keys(batch.human)) {
      if (!names.includes(name)) {
        context.addIssue({ code: "custom", message: `${name} human label has no candidate` });
      }
    }
  });

export const evaluationFixtureSchema = z
  .object({
    schemaVersion: z.literal(1),
    allCategories: z.array(z.object({ slug: nameSchema, name: nameSchema }).strict()).min(1),
    batches: z.array(fixtureBatchSchema).min(1),
  })
  .strict();

export type EvaluationFixture = z.infer<typeof evaluationFixtureSchema>;
export type FixtureBatch = EvaluationFixture["batches"][number];

export interface ModelVariant {
  label: string;
  model: string;
  reasoningEffort: ReasoningEffort | null;
}

export interface BakeoffOptions {
  approved: boolean;
  maxCost: number | null;
  variants: ModelVariant[];
  repeats: number;
}

export function parseModelVariant(spec: string): ModelVariant {
  const [model, effort, extra] = spec.split("@");
  if (extra !== undefined || !model) throw new Error(`Invalid model spec: ${spec}`);
  if (!EVALUATION_BAKEOFF_PRICES[model]) {
    throw new Error(`Model ${model} has no approved bake-off price`);
  }
  if (effort !== undefined && !REASONING_EFFORTS.includes(effort as ReasoningEffort)) {
    throw new Error(`Unknown reasoning effort: ${effort}`);
  }
  return { label: spec, model, reasoningEffort: (effort as ReasoningEffort | undefined) ?? null };
}

export function parseBakeoffOptions(args: string[]): BakeoffOptions {
  const options: BakeoffOptions = {
    approved: false,
    maxCost: null,
    variants: DEFAULT_BAKEOFF_MODELS.map(parseModelVariant),
    repeats: 1,
  };
  for (const arg of args) {
    if (arg === "--") continue;
    if (arg === "--yes") {
      options.approved = true;
    } else if (arg.startsWith("--max-cost=")) {
      const value = Number(arg.slice("--max-cost=".length));
      if (!Number.isFinite(value) || value <= 0 || value > MAX_BAKEOFF_COST) {
        throw new Error(`--max-cost must be >0 and <=${MAX_BAKEOFF_COST.toFixed(2)}`);
      }
      options.maxCost = value;
    } else if (arg.startsWith("--models=")) {
      const specs = arg
        .slice("--models=".length)
        .split(",")
        .map((spec) => spec.trim())
        .filter(Boolean);
      if (specs.length === 0 || new Set(specs).size !== specs.length) {
        throw new Error("--models requires distinct model specs");
      }
      options.variants = specs.map(parseModelVariant);
    } else if (arg.startsWith("--repeats=")) {
      const value = Number(arg.slice("--repeats=".length));
      if (!Number.isInteger(value) || value < 1 || value > 3) {
        throw new Error("--repeats must be an integer from 1 to 3");
      }
      options.repeats = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (options.approved && options.maxCost === null) throw new Error("--yes requires --max-cost");
  return options;
}

export interface EvaluationChunk {
  batchId: string;
  index: number;
  names: string[];
  system: string;
  user: string;
  maxTokens: number;
}

export function buildBatchChunks(
  fixture: EvaluationFixture,
  batch: FixtureBatch
): EvaluationChunk[] {
  const byCategory = new Map<string, CandidateForEval[]>();
  for (const category of batch.categories) {
    const members = batch.candidates.filter(
      (candidate) => candidate.suggestedCategory === category.slug
    );
    if (members.length > 0) byCategory.set(category.slug, members);
  }
  const contexts = new Map<string, CategoryContext>(
    batch.categories.map((category) => [category.slug, category])
  );
  return chunkCandidatesByCategory(byCategory, MAX_CANDIDATES_PER_CALL).map((chunk, index) => {
    const prompt = buildCandidateEvaluationPrompt(
      chunk,
      contexts,
      DEFAULT_MAX_APPROVE,
      fixture.allCategories
    );
    return {
      batchId: batch.id,
      index,
      names: [...chunk.values()].flat().map((candidate) => candidate.name),
      ...prompt,
    };
  });
}

export function estimateInputTokens(system: string, user: string): number {
  return Math.ceil((system.length + user.length) / 3);
}

export function projectedChunkCost(chunk: EvaluationChunk, model: string): number {
  const price = EVALUATION_BAKEOFF_PRICES[model];
  if (!price) throw new Error(`Model ${model} has no approved bake-off price`);
  return (
    estimateInputTokens(chunk.system, chunk.user) * price.prompt +
    chunk.maxTokens * price.completion
  );
}

export interface ChunkEvaluation {
  decisions: EvaluationDecision[];
  unknownNames: string[];
  duplicateNames: string[];
  missingNames: string[];
  schemaValid: boolean;
  error: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function evaluateChunkResponse(
  raw: string | null,
  names: readonly string[],
  categorySlugs: ReadonlySet<string>
): ChunkEvaluation {
  const expected = new Set(names);
  let value: unknown = null;
  let error: string | null = null;
  if (!raw) {
    error = "Empty response";
  } else {
    try {
      value = parseValidatedJson(raw, z.unknown());
    } catch (cause) {
      error = (cause as Error).message.slice(0, 500);
    }
  }
  const rawDecisions = isRecord(value) && Array.isArray(value.decisions) ? value.decisions : [];
  const returned = rawDecisions.map((decision) =>
    isRecord(decision) && typeof decision.name === "string" ? decision.name : "<invalid>"
  );
  const seen = new Set<string>();
  const duplicateNames = new Set<string>();
  for (const name of returned) {
    if (seen.has(name)) duplicateNames.add(name);
    seen.add(name);
  }
  const parsed = createEvaluationResponseSchema(expected, categorySlugs).safeParse(value);
  return {
    decisions: parsed.success ? parsed.data.decisions : [],
    unknownNames: [...new Set(returned.filter((name) => !expected.has(name)))],
    duplicateNames: [...duplicateNames],
    missingNames: names.filter((name) => !seen.has(name)),
    schemaValid: error === null && parsed.success,
    error: error ?? (parsed.success ? null : z.prettifyError(parsed.error).slice(0, 500)),
  };
}

export type Verdict = "approve" | "reject" | "blocklist" | "error";

export interface CandidateVerdict {
  name: string;
  verdict: Verdict;
  score: number | null;
  selected: boolean;
}

export function selectBatchVerdicts(
  batch: FixtureBatch,
  chunks: Array<{ names: string[]; evaluation: ChunkEvaluation }>
): CandidateVerdict[] {
  const failed = new Set(
    chunks.filter((chunk) => !chunk.evaluation.schemaValid).flatMap((chunk) => chunk.names)
  );
  const decisions = chunks
    .filter((chunk) => chunk.evaluation.schemaValid)
    .flatMap((chunk) => [
      ...chunk.evaluation.decisions,
      ...chunk.evaluation.missingNames.map((name) => ({
        name,
        decision: "reject" as const,
        score: 0,
        reasoning: "AI did not return a decision for this candidate",
      })),
    ]);
  const categoryCounts = new Map(
    batch.categories.map((category) => [category.slug, category.existingPackages.length])
  );
  const selection = selectEvaluationDecisions(
    decisions,
    batch.candidates
      .filter((candidate) => !failed.has(candidate.name))
      .map((candidate) => ({
        name: candidate.name,
        suggestedCategory: candidate.suggestedCategory,
      })),
    categoryCounts,
    MIN_SCORE,
    DEFAULT_MAX_APPROVE
  );
  const approvedNames = new Set(selection.approved.map((decision) => decision.name));
  const eligibleNames = new Set(
    [...selection.approved, ...selection.deferred].map((decision) => decision.name)
  );
  const blocklistedNames = new Set(selection.blocklisted.map((decision) => decision.name));
  return batch.candidates.map((candidate) => {
    if (failed.has(candidate.name)) {
      return { name: candidate.name, verdict: "error", score: null, selected: false };
    }
    const decision = selection.sorted.find((entry) => entry.name === candidate.name);
    return {
      name: candidate.name,
      verdict: eligibleNames.has(candidate.name)
        ? "approve"
        : blocklistedNames.has(candidate.name)
          ? "blocklist"
          : "reject",
      score: decision?.score ?? null,
      selected: approvedNames.has(candidate.name),
    };
  });
}

export function historicalVerdicts(batch: FixtureBatch): CandidateVerdict[] {
  return batch.candidates.map((candidate) => {
    const entry = batch.history.find((item) => item.name === candidate.name)!;
    return {
      name: candidate.name,
      verdict:
        entry.outcome === "approve" || entry.outcome === "defer"
          ? "approve"
          : entry.outcome === "blocklist"
            ? "blocklist"
            : "reject",
      score: entry.score,
      selected: entry.outcome === "approve",
    };
  });
}

export interface RunMetrics {
  label: string;
  repeat: number;
  chunks: number;
  validChunks: number;
  lengthFinishes: number;
  unknownNames: number;
  duplicateNames: number;
  missingNames: number;
  eligible: string[];
  selected: string[];
  baselineAgreement: string;
  historyAgreement: string;
  humanHits: string;
  humanMisses: string[];
  bands: [number, number, number, number];
  watchScores: Record<string, number | null>;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  observedCost: number;
}

export interface ChunkAttempt {
  batchId: string;
  names: string[];
  finishReason: string | null;
  evaluation: ChunkEvaluation;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  observedCost: number;
}

function agreement(left: CandidateVerdict[], right: CandidateVerdict[]): string {
  const comparable = left.filter((entry) => {
    const other = right.find((item) => item.name === entry.name);
    return entry.verdict !== "error" && other && other.verdict !== "error";
  });
  const matches = comparable.filter(
    (entry) =>
      (entry.verdict === "approve") ===
      (right.find((item) => item.name === entry.name)!.verdict === "approve")
  );
  return `${matches.length}/${comparable.length}`;
}

export const WATCHED_CANDIDATES = ["pixelmatch", "flat-cache"] as const;

export function summarizeRun(input: {
  label: string;
  repeat: number;
  fixture: EvaluationFixture;
  attempts: ChunkAttempt[];
  baseline: CandidateVerdict[] | null;
}): { metrics: RunMetrics; verdicts: CandidateVerdict[] } {
  const verdicts = input.fixture.batches.flatMap((batch) =>
    selectBatchVerdicts(
      batch,
      input.attempts
        .filter((attempt) => attempt.batchId === batch.id)
        .map((attempt) => ({ names: attempt.names, evaluation: attempt.evaluation }))
    )
  );
  const history = input.fixture.batches.flatMap(historicalVerdicts);
  const human = input.fixture.batches.flatMap((batch) => Object.entries(batch.human));
  const humanMisses = human
    .filter(([name, label]) => {
      const verdict = verdicts.find((entry) => entry.name === name)?.verdict;
      return label === "approve"
        ? verdict !== "approve"
        : verdict === "approve" || verdict === "error";
    })
    .map(([name]) => name);
  const scores = verdicts.flatMap((entry) => (entry.score === null ? [] : [entry.score]));
  const sum = (pick: (attempt: ChunkAttempt) => number) =>
    input.attempts.reduce((total, attempt) => total + pick(attempt), 0);
  return {
    verdicts,
    metrics: {
      label: input.label,
      repeat: input.repeat,
      chunks: input.attempts.length,
      validChunks: input.attempts.filter((attempt) => attempt.evaluation.schemaValid).length,
      lengthFinishes: input.attempts.filter((attempt) => attempt.finishReason === "length").length,
      unknownNames: sum((attempt) => attempt.evaluation.unknownNames.length),
      duplicateNames: sum((attempt) => attempt.evaluation.duplicateNames.length),
      missingNames: sum((attempt) => attempt.evaluation.missingNames.length),
      eligible: verdicts.filter((entry) => entry.verdict === "approve").map((entry) => entry.name),
      selected: verdicts.filter((entry) => entry.selected).map((entry) => entry.name),
      baselineAgreement: input.baseline ? agreement(verdicts, input.baseline) : "n/a",
      historyAgreement: agreement(verdicts, history),
      humanHits: `${human.length - humanMisses.length}/${human.length}`,
      humanMisses,
      bands: [
        scores.filter((score) => score < 60).length,
        scores.filter((score) => score >= 60 && score < MIN_SCORE).length,
        scores.filter((score) => score >= MIN_SCORE && score < 80).length,
        scores.filter((score) => score >= 80).length,
      ],
      watchScores: Object.fromEntries(
        WATCHED_CANDIDATES.map((name) => [
          name,
          verdicts.find((entry) => entry.name === name)?.score ?? null,
        ])
      ),
      promptTokens: sum((attempt) => attempt.promptTokens),
      completionTokens: sum((attempt) => attempt.completionTokens),
      reasoningTokens: sum((attempt) => attempt.reasoningTokens),
      observedCost: sum((attempt) => attempt.observedCost),
    },
  };
}

export function renderMetricsTable(rows: RunMetrics[]): string {
  const lines = [
    "| Model | Run | Valid chunks | `length` | Unknown / dup / missing | Approve ≥70 | Top 3 selected | vs live gpt-4.1 | vs historical gpt-4.1 | Human labels | Bands <60 / 60-69 / 70-79 / ≥80 | pixelmatch / flat-cache | Output tokens (reasoning) | Cost |",
    "| --- | ---: | ---: | ---: | --- | --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: |",
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.label} | ${row.repeat} | ${row.validChunks}/${row.chunks} | ${row.lengthFinishes} | ${row.unknownNames} / ${row.duplicateNames} / ${row.missingNames} | ${row.eligible.join(", ") || "none"} | ${row.selected.join(", ") || "none"} | ${row.baselineAgreement} | ${row.historyAgreement} | ${row.humanHits}${row.humanMisses.length ? ` (miss: ${row.humanMisses.join(", ")})` : ""} | ${row.bands.join(" / ")} | ${WATCHED_CANDIDATES.map((name) => row.watchScores[name] ?? "-").join(" / ")} | ${row.completionTokens} (${row.reasoningTokens}) | $${row.observedCost.toFixed(4)} |`
    );
  }
  return `${lines.join("\n")}\n`;
}

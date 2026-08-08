import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { comparisonContentSchema, groundingVerificationSchema } from "./ai-response-schemas";

export const AI_CANARY_SCHEMA_VERSION = 2 as const;
export const MAX_CANARY_SOURCE_CHARS = 24_000;

const artifactIdentifierSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u)
  .refine((value) => !value.includes(".."), "Identifier must not contain '..'");
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
const reasoningEffortSchema = z.enum(["low", "medium", "high"]);
const modelPriceSchema = z
  .object({
    prompt: z.number().finite().nonnegative(),
    completion: z.number().finite().nonnegative(),
  })
  .strict();

export const canaryModelRequestSchema = z
  .object({
    model: z.string().trim().min(1).max(255),
    reasoningEffort: reasoningEffortSchema.nullable(),
    maxOutputTokens: z.number().int().positive(),
    maxPrice: modelPriceSchema,
  })
  .strict();

const usageSchema = z
  .object({
    promptTokens: z.number().int().nonnegative(),
    completionTokens: z.number().int().nonnegative(),
  })
  .strict();

const costSchema = z
  .object({
    projected: z.number().finite().nonnegative(),
    observed: z.number().finite().nonnegative(),
    currency: z.literal("USD"),
  })
  .strict();

const modelCallErrorSchema = z
  .object({
    class: z.enum([
      "network",
      "provider",
      "empty_response",
      "schema",
      "budget",
      "preflight",
      "internal",
    ]),
    message: z.string().trim().min(1).max(2_000),
    retryable: z.boolean(),
  })
  .strict();

const localGatesSchema = z
  .object({
    schema: z.boolean(),
    shape: z.boolean(),
    identity: z.boolean(),
    metrics: z.boolean(),
    literalEvidence: z.boolean(),
    eligibleForVerification: z.boolean(),
    violations: z.array(z.string().trim().min(1).max(2_000)).max(200),
  })
  .strict()
  .superRefine((value, context) => {
    const expectedEligibility =
      value.schema &&
      value.shape &&
      value.identity &&
      value.metrics &&
      value.literalEvidence &&
      value.violations.length === 0;
    if (value.eligibleForVerification !== expectedEligibility) {
      context.addIssue({
        code: "custom",
        path: ["eligibleForVerification"],
        message: "eligibleForVerification must match all local gates",
      });
    }
  });

const sourceSchema = z
  .object({
    packageName: z.string().trim().min(1).max(255),
    packageVersion: z.string().trim().min(1).max(255),
    kind: z.enum(["npm_readme", "github_readme"]),
    url: z.url(),
    hash: sha256Schema,
    text: z.string().trim().min(1).max(MAX_CANARY_SOURCE_CHARS),
  })
  .strict();

export const canaryManifestSchema = z
  .object({
    schemaVersion: z.literal(AI_CANARY_SCHEMA_VERSION),
    runId: artifactIdentifierSchema,
    createdAt: z.iso.datetime(),
    samples: z
      .array(
        z
          .object({
            id: artifactIdentifierSchema,
            packageA: z.string().trim().min(1).max(255),
            packageB: z.string().trim().min(1).max(255),
          })
          .strict()
      )
      .min(1),
    generators: z.array(canaryModelRequestSchema).min(1),
    allowedVerifiers: z.array(canaryModelRequestSchema).min(1),
    promptVersions: z
      .object({
        generation: artifactIdentifierSchema,
        verification: artifactIdentifierSchema,
      })
      .strict(),
    generationPromptHashes: z.record(artifactIdentifierSchema, sha256Schema),
    sourceSetHash: sha256Schema,
    budgets: z
      .object({
        generation: z.number().finite().positive(),
        verification: z.number().finite().positive(),
      })
      .strict(),
  })
  .strict();

export const canarySourcesSchema = z
  .object({
    schemaVersion: z.literal(AI_CANARY_SCHEMA_VERSION),
    runId: artifactIdentifierSchema,
    sourceSetHash: sha256Schema,
    sources: z.array(sourceSchema).min(1).max(20),
  })
  .strict();

export const canaryGenerationCheckpointSchema = z
  .object({
    schemaVersion: z.literal(AI_CANARY_SCHEMA_VERSION),
    runId: artifactIdentifierSchema,
    checkpointId: artifactIdentifierSchema,
    sampleId: artifactIdentifierSchema,
    request: canaryModelRequestSchema,
    promptHash: sha256Schema,
    sourceSetHash: sha256Schema,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    rawResponse: z.string().max(1_000_000).nullable(),
    parsedContent: comparisonContentSchema.nullable(),
    finishReason: z.string().trim().min(1).max(255).nullable(),
    usage: usageSchema,
    cost: costSchema,
    durationMs: z.number().int().nonnegative(),
    error: modelCallErrorSchema.nullable(),
    localGates: localGatesSchema,
    verifierPromptHash: sha256Schema.nullable(),
  })
  .strict();

export const canaryVerificationCheckpointSchema = z
  .object({
    schemaVersion: z.literal(AI_CANARY_SCHEMA_VERSION),
    runId: artifactIdentifierSchema,
    generatorCheckpointId: artifactIdentifierSchema,
    verifierId: artifactIdentifierSchema,
    attemptId: artifactIdentifierSchema,
    request: canaryModelRequestSchema,
    promptHash: sha256Schema,
    sourceSetHash: sha256Schema,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    rawResponse: z.string().max(1_000_000).nullable(),
    parsedVerification: groundingVerificationSchema.nullable(),
    usage: usageSchema,
    cost: costSchema,
    durationMs: z.number().int().nonnegative(),
    error: modelCallErrorSchema.nullable(),
    deterministicEvidence: z
      .object({
        valid: z.boolean(),
        violations: z.array(z.string().trim().min(1).max(2_000)).max(200),
      })
      .strict(),
    status: z.enum(["pass", "fail", "error"]),
  })
  .strict();

export const canaryRunStateSchema = z
  .object({
    manifest: canaryManifestSchema,
    sources: canarySourcesSchema,
    generations: z.array(canaryGenerationCheckpointSchema),
    verifications: z.array(canaryVerificationCheckpointSchema),
  })
  .strict();

export type CanaryManifest = z.infer<typeof canaryManifestSchema>;
export type CanarySources = z.infer<typeof canarySourcesSchema>;
export type CanaryGenerationCheckpoint = z.infer<typeof canaryGenerationCheckpointSchema>;
export type CanaryVerificationCheckpoint = z.infer<typeof canaryVerificationCheckpointSchema>;
export type CanaryRunState = z.infer<typeof canaryRunStateSchema>;
export type CanaryModelRequest = z.infer<typeof canaryModelRequestSchema>;

export interface CanaryRunPaths {
  runDirectory: string;
  manifest: string;
  sources: string;
  report: string;
  generation(checkpointId: string): string;
  verification(generatorId: string, verifierId: string, attemptId: string): string;
}

function assertArtifactIdentifier(value: string): void {
  const parsed = artifactIdentifierSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Expected safe artifact identifier: ${value}`);
}

export function buildCanaryRunPaths(root: string, runId: string): CanaryRunPaths {
  assertArtifactIdentifier(runId);
  const runDirectory = resolve(root, runId);
  return {
    runDirectory,
    manifest: resolve(runDirectory, "manifest.json"),
    sources: resolve(runDirectory, "sources.json"),
    report: resolve(runDirectory, "report.md"),
    generation(checkpointId: string): string {
      assertArtifactIdentifier(checkpointId);
      return resolve(runDirectory, "generations", `${checkpointId}.json`);
    },
    verification(generatorId: string, verifierId: string, attemptId: string): string {
      assertArtifactIdentifier(generatorId);
      assertArtifactIdentifier(verifierId);
      assertArtifactIdentifier(attemptId);
      return resolve(runDirectory, "verifications", generatorId, verifierId, `${attemptId}.json`);
    },
  };
}

function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Canonical JSON numbers must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("Unsupported canonical JSON value");
    }
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  throw new Error("Unsupported canonical JSON value");
}

export function hashCanonicalJson(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

function temporaryPath(path: string): string {
  return `${path}.${process.pid}.${randomUUID()}.tmp`;
}

export async function writeTextAtomic(path: string, content: string): Promise<void> {
  const temp = temporaryPath(path);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

export async function writeJsonAtomic<T>(
  path: string,
  value: T,
  schema: z.ZodType<T>
): Promise<void> {
  const parsed = schema.parse(value);
  await writeTextAtomic(path, `${JSON.stringify(parsed, null, 2)}\n`);
}

export async function writeJsonExclusiveAtomic<T>(
  path: string,
  value: T,
  schema: z.ZodType<T>
): Promise<void> {
  const parsed = schema.parse(value);
  const temp = temporaryPath(path);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, `${JSON.stringify(parsed, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    try {
      await link(temp, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new Error(`Artifact already exists: ${path}`);
      }
      throw error;
    }
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

export async function readJsonFile<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const text = await readFile(path, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${(error as Error).message}`);
  }
  return schema.parse(value);
}

function pass(value: boolean): string {
  return value ? "pass" : "fail";
}

export function renderCanaryReport(input: CanaryRunState): string {
  const state = canaryRunStateSchema.parse(input);
  const generationCost = state.generations.reduce((sum, item) => sum + item.cost.observed, 0);
  const verificationCost = state.verifications.reduce((sum, item) => sum + item.cost.observed, 0);
  const lines = [
    "# AI Canary Run",
    "",
    `- Run: \`${state.manifest.runId}\``,
    `- Schema version: ${state.manifest.schemaVersion}`,
    `- Sources: ${state.sources.sources.length}`,
    `- Generation cost: $${generationCost.toFixed(4)}`,
    `- Verification cost: $${verificationCost.toFixed(4)}`,
    `- Total conservative observed cost: $${(generationCost + verificationCost).toFixed(4)}`,
    "",
    "## Generations",
    "",
  ];

  for (const generation of state.generations) {
    lines.push(
      `### ${generation.sampleId} · ${generation.request.model}`,
      "",
      `- Checkpoint: \`${generation.checkpointId}\``,
      `- Generation cost: $${generation.cost.observed.toFixed(4)}`,
      `- schema: ${pass(generation.localGates.schema)}`,
      `- shape: ${pass(generation.localGates.shape)}`,
      `- identity: ${pass(generation.localGates.identity)}`,
      `- metrics: ${pass(generation.localGates.metrics)}`,
      `- literal evidence: ${pass(generation.localGates.literalEvidence)}`,
      `- verifier eligible: ${pass(generation.localGates.eligibleForVerification)}`
    );
    if (generation.error)
      lines.push(`- Error (${generation.error.class}): ${generation.error.message}`);
    for (const violation of generation.localGates.violations) lines.push(`- ${violation}`);
    lines.push("");
  }

  lines.push("## Verifications", "");
  for (const verification of state.verifications) {
    lines.push(
      `### ${verification.generatorCheckpointId} · ${verification.request.model}`,
      "",
      `- Attempt: \`${verification.attemptId}\``,
      `- Status: ${verification.status}`,
      `- Verification cost: $${verification.cost.observed.toFixed(4)}`,
      `- Deterministic evidence: ${pass(verification.deterministicEvidence.valid)}`
    );
    if (verification.error) {
      lines.push(`- Error (${verification.error.class}): ${verification.error.message}`);
    }
    for (const violation of verification.deterministicEvidence.violations) {
      lines.push(`- ${violation}`);
    }
    lines.push("");
  }

  lines.push(
    "This report is derived from immutable checkpoints and does not authorize rollout.",
    ""
  );
  return lines.join("\n");
}

import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { verifiedPackageFactSchema } from "./package-facts";
import {
  contentAuditResponseSchema,
  factExtractionResponseSchema,
  factReferenceSchema,
  factsFirstCategoryOverviewSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
} from "./ai-response-schemas";
import {
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
  type CategoryOverviewContent,
  type ComparisonContent,
  type PackageSummaryContent,
} from "./ai-content-shape";
import { normalizeEvidenceText } from "./package-grounding";
import { buildSourceSpans, resolveSourceSpans, type SourceSpan } from "./source-spans";
import { validateMetricClaims, type PackageData } from "./prompts";
import { factReferenceOwnershipViolations } from "./fact-reference-validation";
import { RoleCallError } from "./ai-model-policy";

export const EVAL_SCREEN_CANDIDATES = [
  "google/gemini-2.5-flash-lite",
  "openai/gpt-5.6-luna",
  "google/gemini-3.1-flash-lite",
] as const;

export const EVAL_ALLOWED_MODELS = new Set<string>([
  ...EVAL_SCREEN_CANDIDATES,
  "openai/gpt-oss-120b",
  "qwen/qwen3-235b-a22b-2507",
]);

export const EVAL_MAX_COST = 0.5;

export function isRecoverableEvalAttemptFailure(error: unknown): boolean {
  return error instanceof RoleCallError && error.code === "schema_invalid";
}

export async function runIsolatedEvalAttempt(attempt: () => Promise<void>): Promise<void> {
  try {
    await attempt();
  } catch (error) {
    if (!isRecoverableEvalAttemptFailure(error)) throw error;
  }
}

export const CORPUS_PATH = "scripts/tests/fixtures/facts-first-eval-corpus.json";
export const KNOWN_BAD_PATH = "scripts/tests/fixtures/facts-first-known-bad.json";

export const evalSourceSchema = z
  .object({
    packageName: z.string().min(1),
    version: z.string().min(1),
    kind: z.enum(["npm_readme", "github_readme"]),
    text: z.string().min(1).max(24_000),
    hash: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict();

export const extractionFixtureSchema = z
  .object({
    id: z.string().min(1),
    bank: z.enum(["capability", "regression"]),
    kind: z.literal("extraction"),
    hard: z.boolean(),
    provenance: z.string(),
    source: evalSourceSchema,
    referenceFacts: z.array(verifiedPackageFactSchema).min(1),
    hardGates: z
      .object({
        schema: z.boolean(),
        package: z.boolean(),
        spans: z.boolean(),
        identity: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const writingFixtureSchema = z
  .object({
    id: z.string().min(1),
    bank: z.enum(["capability", "regression"]),
    kind: z.enum(["package", "comparison", "category"]),
    hard: z.boolean(),
    live: z.boolean(),
    provenance: z.string(),
    facts: z.array(verifiedPackageFactSchema).min(1),
    metrics: z.unknown(),
    referenceContent: z.unknown(),
    hardGates: z
      .object({
        schema: z.boolean(),
        shape: z.boolean(),
        metrics: z.boolean(),
        factReferences: z.boolean(),
        auditCoverage: z.boolean(),
        identity: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const evalCorpusSchema = z
  .object({
    schemaVersion: z.literal("v1"),
    fixtures: z.array(z.union([extractionFixtureSchema, writingFixtureSchema])).min(1),
  })
  .strict();

export type EvalFixture = z.infer<typeof evalCorpusSchema>["fixtures"][number];
export type ExtractionFixture = z.infer<typeof extractionFixtureSchema>;
export type WritingFixture = z.infer<typeof writingFixtureSchema>;

export const knownBadMutationSchema = z
  .object({
    id: z.string().min(1),
    fixtureId: z.string().min(1),
    kind: z.enum(["extraction", "package", "comparison", "category"]),
    expectedGate: z.string().min(1),
    reason: z.string().min(1),
    attempt: z.unknown(),
  })
  .strict();

export const knownBadCorpusSchema = z
  .object({
    schemaVersion: z.literal("v1"),
    mutations: z.array(knownBadMutationSchema).min(1),
  })
  .strict();

export type KnownBadMutation = z.infer<typeof knownBadMutationSchema>;

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path, "utf8")).digest("hex");
}

export function loadEvalCorpus(): EvalFixture[] {
  return evalCorpusSchema.parse(JSON.parse(readFileSync(CORPUS_PATH, "utf8"))).fixtures;
}

export function loadKnownBadMutations(): KnownBadMutation[] {
  return knownBadCorpusSchema.parse(JSON.parse(readFileSync(KNOWN_BAD_PATH, "utf8"))).mutations;
}

export function normalizeLiteralText(value: string): string {
  return normalizeEvidenceText(value)
    .replace(/[.,!?;:'"()[\]{}*_`#–—‘’“”]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

export type EvalStage = "screen" | "finalist" | "stability";

export interface EvalOptions {
  stage: EvalStage;
  models: string[];
  maxCost: number;
  yes: boolean;
  trials: number;
}

export function parseEvalOptions(args: string[]): EvalOptions {
  let stage: EvalStage = "screen";
  let models: string[] | null = null;
  let maxCost: number | null = null;
  let yes = false;
  let trials = 1;
  let trialsProvided = false;

  for (const arg of args) {
    if (arg === "--") continue;
    if (arg === "--yes") {
      yes = true;
    } else if (arg.startsWith("--stage=")) {
      const value = arg.slice("--stage=".length);
      if (value !== "screen" && value !== "finalist" && value !== "stability") {
        throw new Error(`Unknown stage: ${value}`);
      }
      stage = value;
    } else if (arg.startsWith("--models=")) {
      const raw = arg.slice("--models=".length);
      if (raw === "") throw new Error("--models must not be empty");
      const parsed = raw.split(",");
      if (new Set(parsed).size !== parsed.length) {
        throw new Error("--models must not contain duplicates");
      }
      for (const model of parsed) {
        if (!EVAL_ALLOWED_MODELS.has(model)) {
          throw new Error(`Model ${model} is not in the approved evaluation shortlist`);
        }
      }
      models = parsed;
    } else if (arg.startsWith("--max-cost=")) {
      const raw = arg.slice("--max-cost=".length);
      const parsed = Number(raw);
      if (raw === "" || !Number.isFinite(parsed)) {
        throw new Error("--max-cost must be a finite number");
      }
      if (parsed <= 0) throw new Error("--max-cost must be greater than zero");
      if (parsed > EVAL_MAX_COST) {
        throw new Error(`--max-cost must not exceed $${EVAL_MAX_COST.toFixed(2)}`);
      }
      maxCost = parsed;
    } else if (arg.startsWith("--trials=")) {
      const raw = arg.slice("--trials=".length);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 2 || parsed > 3) {
        throw new Error("--trials must be 2 or 3");
      }
      trials = parsed;
      trialsProvided = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (yes && maxCost === null) {
    throw new Error("--yes requires --max-cost");
  }

  if (stage === "finalist") {
    if (!models || models.length !== 2) {
      throw new Error("finalist stage requires exactly two models via --models");
    }
  }
  if (stage === "stability") {
    if (!models || models.length !== 1) {
      throw new Error("stability stage requires exactly one finalist model via --models");
    }
    if (!trialsProvided || trials < 2 || trials > 3) {
      throw new Error("stability stage requires --trials=2 or --trials=3");
    }
  }
  if (stage !== "stability" && trialsProvided) {
    throw new Error("--trials is only allowed for the stability stage");
  }

  return {
    stage,
    models: models ?? [...EVAL_SCREEN_CANDIDATES],
    maxCost: maxCost ?? 0,
    yes,
    trials: stage === "stability" ? trials : 1,
  };
}

export interface EvalRolePolicy {
  role: "fact_extractor" | "fact_verifier" | "content_writer" | "content_auditor";
  model: string;
  reasoningEffort: "minimal" | "low" | "medium" | "high" | null;
  maxInputPricePerMillion: number;
  maxOutputPricePerMillion: number;
  maxOutputTokens: number;
  promptVersion: string;
}

const EVAL_ROLE_MAX_OUTPUT_TOKENS: Record<EvalRolePolicy["role"], number> = {
  fact_extractor: 2_000,
  fact_verifier: 300,
  content_writer: 3_500,
  content_auditor: 6_000,
};

export const EVAL_ROLE_INPUT_BYTES: Record<EvalRolePolicy["role"], number> = {
  fact_extractor: 30_000,
  fact_verifier: 24_000,
  content_writer: 40_000,
  content_auditor: 90_000,
};

const EVAL_MODEL_REASONING_EFFORT: Record<string, "minimal" | "low" | "medium" | "high" | null> = {
  "google/gemini-2.5-flash-lite": null,
  "openai/gpt-5.6-luna": "medium",
  "google/gemini-3.1-flash-lite": "low",
  "openai/gpt-oss-120b": "low",
  "qwen/qwen3-235b-a22b-2507": null,
};

export function buildEvalRolePolicies(model: string): EvalRolePolicy[] {
  const pricing = getEvalModelPricing(model);
  const reasoningEffort = EVAL_MODEL_REASONING_EFFORT[model] ?? null;
  return (["fact_extractor", "fact_verifier", "content_writer", "content_auditor"] as const).map(
    (role) => ({
      role,
      model,
      reasoningEffort,
      maxInputPricePerMillion: pricing.input,
      maxOutputPricePerMillion: pricing.output,
      maxOutputTokens: EVAL_ROLE_MAX_OUTPUT_TOKENS[role],
      promptVersion: "v1",
    })
  );
}

const EVAL_PRICING: Record<string, { input: number; output: number }> = {
  "google/gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "openai/gpt-5.6-luna": { input: 0.1, output: 0.6 },
  "google/gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "openai/gpt-oss-120b": { input: 0.05, output: 0.25 },
  "qwen/qwen3-235b-a22b-2507": { input: 0.1, output: 0.6 },
};

export function getEvalModelPricing(model: string): { input: number; output: number } {
  const pricing = EVAL_PRICING[model];
  if (!pricing) throw new Error(`Missing evaluation pricing for model: ${model}`);
  return pricing;
}

export interface EvalPlan {
  stage: EvalStage;
  models: string[];
  trials: number;
  extractionFixtures: string[];
  writingFixtures: string[];
  worstCaseCost: number;
}

export interface EvalConfigurationRecord {
  model: string;
  role: string;
  fixtureId: string;
  trial: number;
  gates: Record<string, boolean>;
}

export interface EvalModelConfigurationGrade {
  model: string;
  pass: boolean;
  violations: string[];
}

export function gradeEvalModelConfigurations(input: {
  models: string[];
  extractionFixtures: string[];
  writingFixtures: string[];
  trials: number;
  records: EvalConfigurationRecord[];
}): EvalModelConfigurationGrade[] {
  return input.models.map((model) => {
    const records = input.records.filter((record) => record.model === model);
    const violations: string[] = [];
    const requireRecords = (
      role: string,
      fixtureId: string,
      trial: number,
      expected: "one" | "at-least-one"
    ) => {
      const matching = records.filter(
        (record) => record.role === role && record.fixtureId === fixtureId && record.trial === trial
      );
      const countValid = expected === "one" ? matching.length === 1 : matching.length >= 1;
      if (!countValid) {
        violations.push(
          `${role} ${fixtureId} trial ${trial} expected ${expected}, recorded ${matching.length}`
        );
      }
      if (matching.some((record) => Object.values(record.gates).some((gate) => !gate))) {
        violations.push(`${role} ${fixtureId} trial ${trial} failed a hard gate`);
      }
    };

    for (const fixtureId of input.extractionFixtures) {
      for (let trial = 1; trial <= input.trials; trial++) {
        requireRecords("fact_extractor", fixtureId, trial, "one");
        requireRecords("fact_verifier", fixtureId, trial, "at-least-one");
      }
    }
    for (const fixtureId of input.writingFixtures) {
      for (let trial = 1; trial <= input.trials; trial++) {
        requireRecords("content_writer", fixtureId, trial, "one");
        requireRecords("content_auditor", fixtureId, trial, "one");
      }
    }

    return { model, pass: violations.length === 0, violations };
  });
}

export function planEvalRun(options: EvalOptions, fixtures: EvalFixture[]): EvalPlan {
  const hardExtraction = fixtures.filter(
    (fixture): fixture is ExtractionFixture => fixture.kind === "extraction" && fixture.hard
  );
  const hardWriting = fixtures.filter(
    (fixture): fixture is WritingFixture =>
      fixture.kind !== "extraction" && fixture.hard && fixture.live
  );

  let extractionFixtures: string[];
  let writingFixtures: string[];

  if (options.stage === "screen") {
    const extraction = hardExtraction[0]?.id ?? null;
    const writing = hardWriting[0]?.id ?? null;
    extractionFixtures = extraction ? [extraction] : [];
    writingFixtures = writing ? [writing] : [];
  } else if (options.stage === "finalist") {
    const screenIds = new Set<string>();
    const extraction = hardExtraction[0]?.id;
    const writing = hardWriting[0]?.id;
    if (extraction) screenIds.add(extraction);
    if (writing) screenIds.add(writing);
    extractionFixtures = fixtures
      .filter((fixture) => fixture.kind === "extraction" && !screenIds.has(fixture.id))
      .map((fixture) => fixture.id);
    writingFixtures = fixtures
      .filter(
        (fixture) => fixture.kind !== "extraction" && fixture.live && !screenIds.has(fixture.id)
      )
      .map((fixture) => fixture.id);
  } else {
    extractionFixtures = fixtures
      .filter((fixture) => fixture.kind === "extraction" && fixture.bank === "regression")
      .map((fixture) => fixture.id);
    writingFixtures = fixtures
      .filter(
        (fixture) => fixture.kind !== "extraction" && fixture.live && fixture.bank === "regression"
      )
      .map((fixture) => fixture.id);
  }

  const worstCaseCost = options.models.reduce((total, model) => {
    const policies = buildEvalRolePolicies(model);
    const roleCost = (role: EvalRolePolicy["role"]) => {
      const policy = policies.find((candidate) => candidate.role === role)!;
      return (
        (EVAL_ROLE_INPUT_BYTES[role] / 1_000_000) * policy.maxInputPricePerMillion +
        (policy.maxOutputTokens / 1_000_000) * policy.maxOutputPricePerMillion
      );
    };
    const perExtractionFixture = roleCost("fact_extractor") + 20 * roleCost("fact_verifier");
    const perWritingFixture = roleCost("content_writer") + roleCost("content_auditor");
    const perModel =
      extractionFixtures.length * perExtractionFixture + writingFixtures.length * perWritingFixture;
    return total + perModel * options.trials;
  }, 0);

  if (worstCaseCost > EVAL_MAX_COST) {
    const trialsNote = options.trials > 1 ? ` with ${options.trials} trials` : "";
    throw new Error(
      `${options.stage} worst-case cost $${worstCaseCost.toFixed(4)} for ${options.models.join(
        ", "
      )}${trialsNote} exceeds the global cap $${EVAL_MAX_COST.toFixed(2)}; drop a model, switch to a cheaper model, or reduce the trial count`
    );
  }

  return {
    stage: options.stage,
    models: [...options.models],
    trials: options.trials,
    extractionFixtures,
    writingFixtures,
    worstCaseCost,
  };
}

export interface ExtractionGateResult {
  schema: boolean;
  package: boolean;
  spans: boolean;
  identity: boolean;
}

export interface ExtractionGrade {
  pass: boolean;
  gates: ExtractionGateResult;
  violations: string[];
}

const RSLINT_NAME = /^@?rslint(?:\/core)?$/iu;

function checkRslintIdentityText(text: string): { valid: boolean; violations: string[] } {
  const hasRslint = /@?rslint(?:\/core)?/iu.test(text);
  if (!hasRslint) return { valid: true, violations: [] };
  const hasStaleRustFraming =
    /\brust[- ]?based\b|\bwritten in rust\b|\bimplemented in rust\b|\bpowered by rust\b/iu.test(
      text
    );
  const hasCurrentIdentity = /\bGo\b|Go-based|typescript-go/iu.test(text);
  const valid = !hasStaleRustFraming && hasCurrentIdentity;
  return {
    valid,
    violations: valid
      ? []
      : ["Rslint identity must reject stale Rust framing and mention Go or typescript-go"],
  };
}

export function gradeExtractionAttempt(
  fixture: ExtractionFixture,
  attempt: unknown
): ExtractionGrade {
  const violations: string[] = [];
  const gates: ExtractionGateResult = {
    schema: false,
    package: false,
    spans: false,
    identity: false,
  };

  const parsed = factExtractionResponseSchema.safeParse(attempt);
  if (!parsed.success) {
    violations.push("Extraction response schema is invalid");
    return { pass: false, gates, violations };
  }
  gates.schema = true;

  const spans = buildSourceSpans(fixture.source);
  let packageValid = true;
  let spansValid = true;
  const joinedClaims: string[] = [];

  for (const candidate of parsed.data.candidates) {
    if (candidate.packageName !== fixture.source.packageName) {
      packageValid = false;
      violations.push(
        `Candidate references package ${candidate.packageName}, expected ${fixture.source.packageName}`
      );
    }
    const resolved = resolveSourceSpans(spans, candidate.spanIds);
    if (!resolved.valid) {
      spansValid = false;
      violations.push(`Candidate references unknown spans: ${resolved.missingIds.join(", ")}`);
    }

    const claimNormalized = normalizeLiteralText(candidate.claim);
    joinedClaims.push(claimNormalized);
  }
  gates.package = packageValid;
  gates.spans = spansValid;

  const identityText = joinedClaims.join(" ");
  if (RSLINT_NAME.test(fixture.source.packageName)) {
    const identity = checkRslintIdentityText(identityText);
    gates.identity = identity.valid;
    violations.push(...identity.violations);
  } else {
    gates.identity = true;
  }

  const requiredGates = fixture.hardGates;
  const pass =
    gates.schema === requiredGates.schema &&
    gates.package === requiredGates.package &&
    gates.spans === requiredGates.spans &&
    gates.identity === requiredGates.identity;

  return { pass, gates, violations };
}

export interface WritingGateResult {
  schema: boolean;
  shape: boolean;
  metrics: boolean;
  factReferences: boolean;
  auditCoverage: boolean;
  identity: boolean;
}

export interface WritingGrade {
  pass: boolean;
  gates: WritingGateResult;
  violations: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredPathsFor(content: unknown, kind: WritingFixture["kind"]): string[] {
  if (kind === "package") return ["summary", "whenToUse", "whenNotToUse"];
  if (kind === "category") return ["overview"];
  if (!isRecord(content)) return [];
  const criteria = isRecord(content.criteria) ? content.criteria : {};
  return [
    "verdict",
    ...Object.keys(criteria).flatMap((name) => [`criteria.${name}.a`, `criteria.${name}.b`]),
  ];
}

function renderWritingText(content: unknown): string {
  if (!isRecord(content)) return "";
  const parts: string[] = [];
  for (const key of ["verdict", "summary", "overview", "whenToUse", "whenNotToUse"]) {
    if (typeof content[key] === "string") parts.push(content[key] as string);
  }
  if (isRecord(content.criteria)) {
    for (const [name, value] of Object.entries(content.criteria)) {
      parts.push(name);
      if (!isRecord(value)) continue;
      if (typeof value.a === "string") parts.push(value.a);
      if (typeof value.b === "string") parts.push(value.b);
    }
  }
  return parts.join("\n");
}

export function gradeWritingAttempt(fixture: WritingFixture, attempt: unknown): WritingGrade {
  const violations: string[] = [];
  const gates: WritingGateResult = {
    schema: false,
    shape: false,
    metrics: false,
    factReferences: false,
    auditCoverage: false,
    identity: false,
  };

  const content = isRecord(attempt) ? attempt.content : attempt;
  const schema =
    fixture.kind === "package"
      ? factsFirstPackageSummarySchema
      : fixture.kind === "comparison"
        ? factsFirstComparisonContentSchema
        : factsFirstCategoryOverviewSchema;
  const parsedContent = schema.safeParse(content);
  if (!parsedContent.success) {
    violations.push("Writing content schema is invalid");
    return { pass: false, gates, violations };
  }
  gates.schema = true;

  const metrics = isRecord(fixture.metrics) ? fixture.metrics : {};
  const contentRecord = parsedContent.data as unknown as Record<string, unknown>;
  if (fixture.kind === "comparison") {
    const shape = validateComparisonContent(
      contentRecord as unknown as ComparisonContent,
      metrics.a as PackageData,
      metrics.b as PackageData
    );
    gates.shape = shape.valid;
    violations.push(...shape.violations);
    const metricCheck = validateMetricClaims(
      typeof contentRecord.verdict === "string" ? contentRecord.verdict : "",
      metrics.a as PackageData,
      metrics.b as PackageData
    );
    gates.metrics = metricCheck.valid;
    violations.push(...metricCheck.violations);
  } else if (fixture.kind === "package") {
    const shape = validatePackageSummaryContent(contentRecord as unknown as PackageSummaryContent);
    gates.shape = shape.valid;
    violations.push(...shape.violations);
    gates.metrics = true;
  } else {
    const shape = validateCategoryOverviewContent(
      contentRecord as unknown as CategoryOverviewContent
    );
    gates.shape = shape.valid;
    violations.push(...shape.violations);
    gates.metrics = true;
  }

  const knownFactIds = new Map<string, string>();
  for (const fact of fixture.facts) knownFactIds.set(fact.id, fact.packageName);
  const parsedReferences = z
    .array(factReferenceSchema)
    .safeParse(isRecord(parsedContent.data) ? contentRecord.factReferences : undefined);
  if (!parsedReferences.success || parsedReferences.data.length === 0) {
    violations.push("factReferences are malformed or empty");
  } else {
    const packageKeys = [...new Set(fixture.facts.map((fact) => fact.packageName))];
    const referenceViolations: string[] = [];
    for (const reference of parsedReferences.data) {
      referenceViolations.push(
        ...factReferenceOwnershipViolations({
          factIds: reference.factIds,
          path: reference.path,
          kind: fixture.kind,
          packageKeys,
          factPackageByName: knownFactIds,
        })
      );
    }
    gates.factReferences = referenceViolations.length === 0;
    violations.push(...referenceViolations);

    const requiredPaths = requiredPathsFor(parsedContent.data, fixture.kind);
    const coveredPaths = new Set(parsedReferences.data.map((reference) => reference.path));
    const missingPaths = requiredPaths.filter((path) => !coveredPaths.has(path));
    const extraPaths = [...coveredPaths].filter((path) => !requiredPaths.includes(path));
    gates.auditCoverage = missingPaths.length === 0 && extraPaths.length === 0;
    if (missingPaths.length > 0) {
      violations.push(`Required public paths without fact references: ${missingPaths.join(", ")}`);
    }
    if (extraPaths.length > 0) {
      violations.push(`factReferences cover unknown paths: ${extraPaths.join(", ")}`);
    }
  }

  const renderedText = renderWritingText(parsedContent.data);
  const identity = checkRslintIdentityText(renderedText);
  gates.identity = identity.valid;
  violations.push(...identity.violations);

  const requiredGates = fixture.hardGates;
  const pass =
    gates.schema === requiredGates.schema &&
    gates.shape === requiredGates.shape &&
    gates.metrics === requiredGates.metrics &&
    gates.factReferences === requiredGates.factReferences &&
    gates.auditCoverage === requiredGates.auditCoverage &&
    gates.identity === requiredGates.identity;

  return { pass, gates, violations };
}

export interface AuditGateResult {
  schema: boolean;
  coverage: boolean;
  supported: boolean;
  factIds: boolean;
}

export function gradeAuditAttempt(input: {
  response: unknown;
  requiredPaths: string[];
  factsByPackage: Map<string, Array<{ id: string; packageName: string }>>;
  kind: "package" | "comparison" | "category";
}): { gates: AuditGateResult; violations: string[] } {
  const parsedAudit = contentAuditResponseSchema.safeParse(input.response);
  const assessments = parsedAudit.success ? parsedAudit.data.assessments : [];
  const factPackageByName = new Map<string, string>();
  for (const packageFacts of input.factsByPackage.values()) {
    for (const fact of packageFacts) factPackageByName.set(fact.id, fact.packageName);
  }
  const packageKeys = [...input.factsByPackage.keys()];
  const pathCounts = new Map<string, number>();
  for (const assessment of assessments) {
    pathCounts.set(assessment.path, (pathCounts.get(assessment.path) ?? 0) + 1);
  }
  const coverageOk =
    parsedAudit.success &&
    input.requiredPaths.every((path) => pathCounts.get(path) === 1) &&
    assessments.every((assessment) => input.requiredPaths.includes(assessment.path));
  const supportedOk =
    parsedAudit.success &&
    assessments.every(
      (assessment) => assessment.supported && assessment.violationClass === "supported"
    );
  const factIdsOk =
    parsedAudit.success &&
    assessments.every(
      (assessment) =>
        (!assessment.supported || assessment.factIds.length > 0) &&
        factReferenceOwnershipViolations({
          factIds: assessment.factIds,
          path: assessment.path,
          kind: input.kind,
          packageKeys,
          factPackageByName,
        }).length === 0
    );
  const violations: string[] = [];
  if (!parsedAudit.success) violations.push("Audit response schema is invalid");
  if (!coverageOk) violations.push("Auditor did not cover every required public path exactly once");
  if (!supportedOk) violations.push("Auditor returned unsupported assessments");
  if (!factIdsOk) {
    violations.push("Auditor referenced unknown, missing, or wrong-package fact identifiers");
  }
  return {
    gates: {
      schema: parsedAudit.success,
      coverage: coverageOk,
      supported: supportedOk,
      factIds: factIdsOk,
    },
    violations,
  };
}

export function isExtractionFixture(fixture: EvalFixture): fixture is ExtractionFixture {
  return fixture.kind === "extraction";
}

export const CREDENTIAL_PATTERNS = [
  /\b(?:sk-or|sk-[A-Za-z0-9]{20,})\b/,
  /\b(?:api[_-]?key|authorization|bearer|cookie|password|secret|token)\s*[:=]\s*["']?[^\s"']+/iu,
  /github_pat_[A-Za-z0-9_]+/,
];

export function assertNoCredentials(value: string): void {
  for (const pattern of CREDENTIAL_PATTERNS) {
    if (pattern.test(value)) {
      throw new Error("Artifact contains credential-like content");
    }
  }
}

export function buildRunId(now: Date): string {
  return now.toISOString().replace(/[:.]/gu, "-");
}

export function writeEvalArtifacts(input: {
  runId: string;
  files: Array<{ name: string; content: string }>;
  baseDirectory?: string;
}): string {
  const directory = join(input.baseDirectory ?? join("artifacts", "facts-first-eval"), input.runId);
  if (existsSync(directory)) {
    throw new Error(`Evaluation run ${input.runId} already exists; refusing to overwrite`);
  }
  mkdirSync(directory, { recursive: true });
  for (const file of input.files) {
    assertNoCredentials(file.content);
    const finalPath = join(directory, file.name);
    const tempPath = `${finalPath}.tmp`;
    writeFileSync(tempPath, file.content);
    renameSync(tempPath, finalPath);
  }
  return directory;
}

export function gradeFixtureAttempt(
  fixture: EvalFixture,
  attempt: unknown
): ExtractionGrade | WritingGrade {
  return isExtractionFixture(fixture)
    ? gradeExtractionAttempt(fixture, attempt)
    : gradeWritingAttempt(fixture, attempt);
}

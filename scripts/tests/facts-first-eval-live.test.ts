import "dotenv/config";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { existsSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import {
  EVAL_ROLE_INPUT_BYTES,
  assertNoCredentials,
  buildEvalRolePolicies,
  buildRunId,
  gradeAuditAttempt,
  gradeEvalModelConfigurations,
  gradeFixtureAttempt,
  loadEvalCorpus,
  parseEvalOptions,
  planEvalRun,
  runIsolatedEvalAttempt,
  type EvalFixture,
  type EvalRolePolicy,
} from "../lib/facts-first-eval";
import {
  callStructuredRole,
  preflightRoleModel,
  RoleCallError,
  type RoleModelPolicy,
  type RoleTransportClient,
  type StructuredRoleCall,
} from "../lib/ai-model-policy";
import { createOpenRouterClient, buildStrictResponseFormat } from "../lib/ai-canary-openrouter";
import {
  buildContentAuditPrompt,
  buildFactExtractionPrompt,
  buildFactVerificationPrompt,
  buildFactsCategoryOverviewPrompt,
  buildFactsComparisonPrompt,
  buildFactsPackageSummaryPrompt,
} from "../lib/prompts";
import {
  constrainFactCandidateValues,
  constrainFactReferenceIds,
  contentAuditResponseSchema,
  factExtractionResponseSchema,
  factVerificationResponseSchema,
  factsFirstCategoryOverviewSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
} from "../lib/ai-response-schemas";
import { buildSourceSpans, resolveSourceSpans } from "../lib/source-spans";
import type { PromptConfig } from "../lib/grounded-content";

function rolePolicy(policy: EvalRolePolicy): RoleModelPolicy {
  return {
    role: policy.role,
    model: policy.model,
    reasoningEffort: policy.reasoningEffort,
    maxInputPricePerMillion: policy.maxInputPricePerMillion,
    maxOutputPricePerMillion: policy.maxOutputPricePerMillion,
    maxOutputTokens: policy.maxOutputTokens,
    promptVersion: policy.promptVersion,
  };
}

interface AttemptRecord {
  content: unknown;
  publicProse: string;
  role: string;
  model: string;
  fixtureId: string;
  trial: number;
  schemaName: string;
  responseModel: string;
  finishReason: string | null;
  promptTokens: number;
  completionTokens: number;
  cost: number;
  latencyMs: number;
  gates: Record<string, boolean>;
  violations: string[];
}

async function callRole<T>(input: {
  role: string;
  policy: RoleModelPolicy;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  preflight: { eligible: true; catalogModelId: string };
  reserve: (worstCaseCost: number) => void;
  client: RoleTransportClient;
  maxInputBytes: number;
  fixtureId: string;
  trial: number;
  recordAttempt: (record: AttemptRecord) => void;
}): Promise<{ call: StructuredRoleCall<T>; latencyMs: number }> {
  const started = Date.now();
  try {
    const call = await callStructuredRole({
      policy: input.policy,
      schemaName: input.schemaName,
      jsonSchema: input.jsonSchema,
      systemPrompt: input.systemPrompt,
      userPrompt: input.userPrompt,
      schema: input.schema,
      preflight: input.preflight,
      reserveBudget: input.reserve,
      client: input.client,
      maxInputBytes: input.maxInputBytes,
    });
    return { call, latencyMs: Date.now() - started };
  } catch (error) {
    if (
      error instanceof RoleCallError &&
      (error.usage !== null ||
        error.cost > 0 ||
        error.code === "schema_invalid" ||
        error.code === "transport_error")
    ) {
      input.recordAttempt({
        content: null,
        publicProse: "",
        role: input.role,
        model: input.policy.model,
        fixtureId: input.fixtureId,
        trial: input.trial,
        schemaName: input.schemaName,
        responseModel: error.responseModel ?? "",
        finishReason: error.finishReason,
        promptTokens: error.usage?.promptTokens ?? 0,
        completionTokens: error.usage?.completionTokens ?? 0,
        cost: error.cost,
        latencyMs: Date.now() - started,
        gates: { schema: false },
        violations:
          error.schemaIssues.length > 0
            ? error.schemaIssues.map((issue) => `${error.code}:${issue.path}:${issue.code}`)
            : [
                error.transportStatus === null
                  ? error.code
                  : `${error.code}_http_${error.transportStatus}`,
              ],
      });
    }
    throw error;
  }
}

interface BudgetReservation {
  reserved: number;
  spent: number;
  maxCost: number;
}

function reserveBudget(budget: BudgetReservation): (worstCaseCost: number) => void {
  return (worstCaseCost) => {
    budget.reserved += worstCaseCost;
    if (budget.reserved > budget.maxCost) {
      throw new Error(
        `Evaluation budget exceeded ($${budget.reserved.toFixed(4)} / $${budget.maxCost.toFixed(4)})`
      );
    }
  };
}

async function runExtractionAttempt(input: {
  fixture: Extract<EvalFixture, { kind: "extraction" }>;
  extractorPolicy: RoleModelPolicy;
  verifierPolicy: RoleModelPolicy;
  client: RoleTransportClient;
  extractorPreflight: { eligible: true; catalogModelId: string };
  verifierPreflight: { eligible: true; catalogModelId: string };
  trial: number;
  reserve: (worstCaseCost: number) => void;
  recordAttempt: (record: AttemptRecord) => void;
}): Promise<void> {
  const format = buildStrictResponseFormat(
    "fact_extraction_response",
    factExtractionResponseSchema
  );
  const spans = buildSourceSpans(input.fixture.source);
  const prompt = buildFactExtractionPrompt({
    packageName: input.fixture.source.packageName,
    packageVersion: input.fixture.source.version,
    spans,
  });
  const { call, latencyMs } = await callRole({
    role: "fact_extractor",
    policy: input.extractorPolicy,
    schemaName: format.json_schema.name,
    jsonSchema: constrainFactCandidateValues(format.json_schema.schema, {
      packageName: input.fixture.source.packageName,
      spanIds: spans.map((span) => span.id),
    }),
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    schema: factExtractionResponseSchema,
    preflight: input.extractorPreflight,
    reserve: input.reserve,
    client: input.client,
    maxInputBytes: EVAL_ROLE_INPUT_BYTES.fact_extractor,
    fixtureId: input.fixture.id,
    trial: input.trial,
    recordAttempt: input.recordAttempt,
  });
  const grade = gradeFixtureAttempt(input.fixture, call.data);
  const extractorRecord: AttemptRecord = {
    content: call.data,
    publicProse: "",
    role: "fact_extractor",
    model: input.extractorPolicy.model,
    fixtureId: input.fixture.id,
    trial: input.trial,
    schemaName: format.json_schema.name,
    responseModel: call.responseModel,
    finishReason: call.finishReason,
    promptTokens: call.usage.promptTokens,
    completionTokens: call.usage.completionTokens,
    cost: call.usage.cost,
    latencyMs,
    gates: grade.gates as unknown as Record<string, boolean>,
    violations: grade.violations,
  };

  input.recordAttempt(extractorRecord);

  const parsed = factExtractionResponseSchema.safeParse(call.data);
  if (!parsed.success) return;

  const verifierFormat = buildStrictResponseFormat(
    "fact_verification_response",
    factVerificationResponseSchema
  );
  for (const [index, candidate] of parsed.data.candidates.entries()) {
    const candidateId = `candidate-${(index + 1).toString().padStart(3, "0")}`;
    const resolved = resolveSourceSpans(spans, candidate.spanIds);
    if (!resolved.valid) continue;
    const verifierPrompt = buildFactVerificationPrompt({
      candidateId,
      claim: candidate.claim,
      spans: resolved.spans,
    });
    const { call: verifierCall, latencyMs: verifierLatency } = await callRole({
      role: "fact_verifier",
      policy: input.verifierPolicy,
      schemaName: verifierFormat.json_schema.name,
      jsonSchema: verifierFormat.json_schema.schema,
      systemPrompt: verifierPrompt.system,
      userPrompt: verifierPrompt.user,
      schema: factVerificationResponseSchema,
      preflight: input.verifierPreflight,
      reserve: input.reserve,
      client: input.client,
      maxInputBytes: EVAL_ROLE_INPUT_BYTES.fact_verifier,
      fixtureId: input.fixture.id,
      trial: input.trial,
      recordAttempt: input.recordAttempt,
    });
    const parsedVerification = factVerificationResponseSchema.safeParse(verifierCall.data);
    const schemaOk = parsedVerification.success;
    const assessments = schemaOk ? parsedVerification.data.assessments : [];
    const coverageOk = assessments.length === 1 && assessments[0]?.candidateId === candidateId;
    const assessment = coverageOk ? assessments[0]! : null;
    const supportedOk =
      assessment !== null && assessment.supported && assessment.reasonCode === "supported";
    const violations: string[] = [];
    if (!schemaOk) violations.push("Verifier response schema is invalid");
    if (!coverageOk)
      violations.push(`Verifier did not return exactly one assessment for ${candidateId}`);
    if (!supportedOk) {
      violations.push(
        assessment
          ? `Candidate ${candidateId} unsupported (${assessment.reasonCode}): ${assessment.explanation}`
          : `Candidate ${candidateId} has no usable assessment`
      );
    }
    input.recordAttempt({
      content: verifierCall.data,
      publicProse: "",
      role: "fact_verifier",
      model: input.verifierPolicy.model,
      fixtureId: input.fixture.id,
      trial: input.trial,
      schemaName: verifierFormat.json_schema.name,
      responseModel: verifierCall.responseModel,
      finishReason: verifierCall.finishReason,
      promptTokens: verifierCall.usage.promptTokens,
      completionTokens: verifierCall.usage.completionTokens,
      cost: verifierCall.usage.cost,
      latencyMs: verifierLatency,
      gates: { schema: schemaOk, coverage: coverageOk, supported: supportedOk },
      violations,
    });
  }
}

async function runWritingAttempt(input: {
  fixture: Extract<EvalFixture, { kind: "package" | "comparison" | "category" }>;
  policy: RoleModelPolicy;
  auditorPolicy: RoleModelPolicy;
  client: RoleTransportClient;
  preflight: { eligible: true; catalogModelId: string };
  auditorPreflight: { eligible: true; catalogModelId: string };
  trial: number;
  reserve: (worstCaseCost: number) => void;
  recordAttempt: (record: AttemptRecord) => void;
}): Promise<void> {
  const writerFormats: Record<string, ReturnType<typeof buildStrictResponseFormat>> = {
    package: buildStrictResponseFormat(
      "facts_package_summary_response",
      factsFirstPackageSummarySchema
    ),
    comparison: buildStrictResponseFormat(
      "facts_comparison_response",
      factsFirstComparisonContentSchema
    ),
    category: buildStrictResponseFormat(
      "facts_category_overview_response",
      factsFirstCategoryOverviewSchema
    ),
  };
  const promptBuilders: Record<string, () => PromptConfig> = {
    package: buildFactsPackageSummaryPrompt,
    comparison: buildFactsComparisonPrompt,
    category: buildFactsCategoryOverviewPrompt,
  };
  const format = writerFormats[input.fixture.kind]!;
  const factsByPackage = new Map<string, typeof input.fixture.facts>();
  for (const fact of input.fixture.facts) {
    const existing = factsByPackage.get(fact.packageName) ?? [];
    existing.push(fact);
    factsByPackage.set(fact.packageName, existing);
  }
  const metrics = input.fixture.metrics;
  const prompt = promptBuilders[input.fixture.kind]!();
  const payload = {
    kind: input.fixture.kind,
    packageNames: [...factsByPackage.keys()],
    facts: Object.fromEntries(factsByPackage),
    metrics,
  };
  const { call: writerCall, latencyMs: writerLatency } = await callRole({
    role: "content_writer",
    policy: input.policy,
    schemaName: format.json_schema.name,
    jsonSchema: constrainFactReferenceIds(
      format.json_schema.schema,
      input.fixture.facts.map((fact) => fact.id)
    ),
    systemPrompt: prompt.system,
    userPrompt: prompt.buildUserPrompt(payload),
    schema: (input.fixture.kind === "package"
      ? factsFirstPackageSummarySchema
      : input.fixture.kind === "comparison"
        ? factsFirstComparisonContentSchema
        : factsFirstCategoryOverviewSchema) as unknown as Parameters<
      typeof callStructuredRole<unknown>
    >[0]["schema"],
    preflight: input.preflight,
    reserve: input.reserve,
    client: input.client,
    maxInputBytes: EVAL_ROLE_INPUT_BYTES.content_writer,
    fixtureId: input.fixture.id,
    trial: input.trial,
    recordAttempt: input.recordAttempt,
  });
  const grade = gradeFixtureAttempt(input.fixture, { content: writerCall.data });
  const prose = (() => {
    const record = writerCall.data as Record<string, unknown>;
    for (const key of ["verdict", "summary", "overview", "whenToUse", "whenNotToUse"]) {
      if (typeof record[key] === "string") return record[key] as string;
    }
    return "";
  })();
  input.recordAttempt({
    content: writerCall.data,
    publicProse: prose,
    role: "content_writer",
    model: input.policy.model,
    fixtureId: input.fixture.id,
    trial: input.trial,
    schemaName: format.json_schema.name,
    responseModel: writerCall.responseModel,
    finishReason: writerCall.finishReason,
    promptTokens: writerCall.usage.promptTokens,
    completionTokens: writerCall.usage.completionTokens,
    cost: writerCall.usage.cost,
    latencyMs: writerLatency,
    gates: grade.gates as unknown as Record<string, boolean>,
    violations: grade.violations,
  });

  const content = writerCall.data as {
    factReferences: Array<{ path: string; factIds: string[] }>;
  };
  const requiredPaths =
    input.fixture.kind === "package"
      ? ["summary", "whenToUse", "whenNotToUse"]
      : input.fixture.kind === "category"
        ? ["overview"]
        : [
            "verdict",
            ...Object.keys(
              (content as unknown as { criteria: Record<string, unknown> }).criteria ?? {}
            ).flatMap((name) => [`criteria.${name}.a`, `criteria.${name}.b`]),
          ];
  const auditFormat = buildStrictResponseFormat(
    "content_audit_response",
    contentAuditResponseSchema
  );
  const auditPrompt = buildContentAuditPrompt({
    content: writerCall.data,
    factsByPackage,
    metrics,
    requiredPaths,
  });
  const { call: auditCall, latencyMs: auditLatency } = await callRole({
    role: "content_auditor",
    policy: input.auditorPolicy,
    schemaName: auditFormat.json_schema.name,
    jsonSchema: constrainFactReferenceIds(
      auditFormat.json_schema.schema,
      input.fixture.facts.map((fact) => fact.id)
    ),
    systemPrompt: auditPrompt.system,
    userPrompt: auditPrompt.user,
    schema: contentAuditResponseSchema,
    preflight: input.auditorPreflight,
    reserve: input.reserve,
    client: input.client,
    maxInputBytes: EVAL_ROLE_INPUT_BYTES.content_auditor,
    fixtureId: input.fixture.id,
    trial: input.trial,
    recordAttempt: input.recordAttempt,
  });

  const auditGrade = gradeAuditAttempt({
    response: auditCall.data,
    requiredPaths,
    factsByPackage,
    kind: input.fixture.kind,
  });

  input.recordAttempt({
    content: auditCall.data,
    publicProse: "",
    role: "content_auditor",
    model: input.auditorPolicy.model,
    fixtureId: input.fixture.id,
    trial: input.trial,
    schemaName: auditFormat.json_schema.name,
    responseModel: auditCall.responseModel,
    finishReason: auditCall.finishReason,
    promptTokens: auditCall.usage.promptTokens,
    completionTokens: auditCall.usage.completionTokens,
    cost: auditCall.usage.cost,
    latencyMs: auditLatency,
    gates: { ...auditGrade.gates },
    violations: auditGrade.violations,
  });
}

async function main(): Promise<void> {
  const options = parseEvalOptions(process.argv.slice(2));
  const fixtures = loadEvalCorpus();
  const plan = planEvalRun(options, fixtures);

  const scopeLines = [
    `Dry guard: no model calls, no catalog calls, no artifacts.`,
    `stage: ${plan.stage}`,
    `models: ${plan.models.join(", ")}`,
    `trials: ${plan.trials}`,
    `extraction fixtures: ${plan.extractionFixtures.join(", ") || "(none)"}`,
    `writing fixtures: ${plan.writingFixtures.join(", ") || "(none)"}`,
    `worst-case cost: $${plan.worstCaseCost.toFixed(4)}`,
    `max cost: $${options.maxCost.toFixed(4)}`,
  ];

  if (!options.yes) {
    console.log(scopeLines.join("\n"));
    console.log(
      "Dry guard: run again with --yes and an approved max-cost to execute paid evaluation."
    );
    process.exit(0);
  }

  if (plan.worstCaseCost > options.maxCost) {
    console.error(
      `Projected worst-case cost $${plan.worstCaseCost.toFixed(4)} exceeds the approved cap $${options.maxCost.toFixed(4)}`
    );
    process.exit(1);
  }

  const byId = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
  const runId = buildRunId(new Date());
  const startedAt = new Date().toISOString();
  const records: AttemptRecord[] = [];
  const preflights = new Map<string, { eligible: true; catalogModelId: string }>();
  const client = createOpenRouterClient(
    process.env.OPENROUTER_API_KEY ?? ""
  ) as unknown as RoleTransportClient;
  const budget: BudgetReservation = { reserved: 0, spent: 0, maxCost: options.maxCost };
  const reserve = reserveBudget(budget);
  const recordAttempt = (record: AttemptRecord): void => {
    budget.spent += record.cost;
    records.push(record);
    writeCheckpoint(record, records.length - 1);
  };

  const runDirectory = join("artifacts", "facts-first-eval", runId);
  if (existsSync(runDirectory)) {
    throw new Error(`Evaluation run ${runId} already exists; refusing to overwrite`);
  }
  mkdirSync(runDirectory, { recursive: true });

  const writeRunFile = (name: string, content: string): void => {
    assertNoCredentials(content);
    const finalPath = join(runDirectory, name);
    const tempPath = `${finalPath}.tmp`;
    writeFileSync(tempPath, content);
    renameSync(tempPath, finalPath);
  };
  const writeCheckpoint = (record: AttemptRecord, index: number): void => {
    writeRunFile(
      `checkpoint-${(index + 1).toString().padStart(3, "0")}.json`,
      JSON.stringify(record, null, 2)
    );
  };
  const renderBlindReview = (): string => {
    const modelLabels = new Map(
      plan.models.map((model, index) => [model, String.fromCharCode(65 + index)])
    );
    const lines = [
      "# Blind Prose Review",
      "",
      "Samples are labeled Candidate A, Candidate B, and so on. Model names and prices are intentionally omitted.",
      "",
    ];
    for (const record of records) {
      if (!record.publicProse) continue;
      const label = `### Candidate ${modelLabels.get(record.model)} — ${record.fixtureId} (${record.role})`;
      lines.push(`${label}\n\n${record.publicProse}`);
    }
    lines.push("");
    return lines.join("\n");
  };
  const writeFinal = (summary: {
    status: string;
    error?: string;
    runId: string;
    startedAt: string;
    finishedAt: string;
    stage: string;
    models: string[];
    trials: number;
    maxCost: number;
    spent: number;
    passedRecords: number;
    totalRecords: number;
    passedModels: number;
    totalModels: number;
    modelResults: ReturnType<typeof gradeEvalModelConfigurations>;
  }): void => {
    const markdown = [
      `# Facts-First Evaluation ${summary.runId}`,
      "",
      `- Status: ${summary.status}`,
      `- Stage: ${summary.stage}`,
      `- Models: ${summary.models.join(", ")}`,
      `- Trials: ${summary.trials}`,
      `- Passed model configurations: ${summary.passedModels}/${summary.totalModels}`,
      `- Passed role checkpoints: ${summary.passedRecords}/${summary.totalRecords}`,
      `- Actual cost: $${summary.spent.toFixed(4)} / $${summary.maxCost.toFixed(4)}`,
      ...(summary.error ? [`- Error: ${summary.error}`] : []),
      "",
      ...summary.modelResults.flatMap((result) => [
        `## ${result.model}`,
        "",
        `- Result: ${result.pass ? "pass" : "fail"}`,
        ...(result.violations.length > 0
          ? result.violations.map((violation) => `- ${violation}`)
          : []),
        "",
      ]),
      "Blind prose review is exported separately without model names or prices.",
      "",
    ].join("\n");
    writeRunFile("manifest.json", JSON.stringify(summary, null, 2));
    writeRunFile("catalog.json", JSON.stringify([...preflights.entries()], null, 2));
    writeRunFile("summary.json", JSON.stringify(records, null, 2));
    writeRunFile("summary.md", markdown);
    writeRunFile("blind-review.md", renderBlindReview());
  };

  try {
    for (const model of plan.models) {
      const policies = buildEvalRolePolicies(model);
      const extractor = rolePolicy(policies.find((policy) => policy.role === "fact_extractor")!);
      const verifier = rolePolicy(policies.find((policy) => policy.role === "fact_verifier")!);
      const writer = rolePolicy(policies.find((policy) => policy.role === "content_writer")!);
      const auditor = rolePolicy(policies.find((policy) => policy.role === "content_auditor")!);
      const [extractorPreflight, verifierPreflight, writerPreflight, auditorPreflight] =
        await Promise.all([
          preflightRoleModel(extractor),
          preflightRoleModel(verifier),
          preflightRoleModel(writer),
          preflightRoleModel(auditor),
        ]);
      preflights.set(model, extractorPreflight);

      for (const fixtureId of plan.extractionFixtures) {
        const fixture = byId.get(fixtureId) as Extract<EvalFixture, { kind: "extraction" }>;
        for (let trial = 1; trial <= plan.trials; trial++) {
          await runIsolatedEvalAttempt(() =>
            runExtractionAttempt({
              fixture,
              extractorPolicy: extractor,
              verifierPolicy: verifier,
              client,
              extractorPreflight,
              verifierPreflight,
              trial,
              reserve,
              recordAttempt,
            })
          );
        }
      }

      for (const fixtureId of plan.writingFixtures) {
        const fixture = byId.get(fixtureId) as Extract<
          EvalFixture,
          { kind: "package" | "comparison" | "category" }
        >;
        for (let trial = 1; trial <= plan.trials; trial++) {
          await runIsolatedEvalAttempt(() =>
            runWritingAttempt({
              fixture,
              policy: writer,
              auditorPolicy: auditor,
              client,
              preflight: writerPreflight,
              auditorPreflight,
              trial,
              reserve,
              recordAttempt,
            })
          );
        }
      }
    }

    const passingRecords = records.filter((record) => Object.values(record.gates).every(Boolean));
    const modelResults = gradeEvalModelConfigurations({
      models: plan.models,
      extractionFixtures: plan.extractionFixtures,
      writingFixtures: plan.writingFixtures,
      trials: plan.trials,
      records,
    });
    const summary = {
      runId,
      startedAt,
      finishedAt: new Date().toISOString(),
      stage: plan.stage,
      models: plan.models,
      trials: plan.trials,
      maxCost: options.maxCost,
      spent: budget.spent,
      passedRecords: passingRecords.length,
      totalRecords: records.length,
      passedModels: modelResults.filter((result) => result.pass).length,
      totalModels: modelResults.length,
      modelResults,
      status: "completed",
    };
    writeFinal(summary);
    console.log(`Evaluation complete. Artifacts written to ${runDirectory}`);
    console.log(
      `Passed ${summary.passedModels}/${summary.totalModels} model configurations and ${summary.passedRecords}/${summary.totalRecords} role checkpoints; spent $${summary.spent.toFixed(4)}`
    );
  } catch (error) {
    const passingRecords = records.filter((record) => Object.values(record.gates).every(Boolean));
    const modelResults = gradeEvalModelConfigurations({
      models: plan.models,
      extractionFixtures: plan.extractionFixtures,
      writingFixtures: plan.writingFixtures,
      trials: plan.trials,
      records,
    });
    const summary = {
      runId,
      startedAt,
      finishedAt: new Date().toISOString(),
      stage: plan.stage,
      models: plan.models,
      trials: plan.trials,
      maxCost: options.maxCost,
      spent: budget.spent,
      passedRecords: passingRecords.length,
      totalRecords: records.length,
      passedModels: modelResults.filter((result) => result.pass).length,
      totalModels: modelResults.length,
      modelResults,
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
    };
    writeFinal(summary);
    console.error(
      `Evaluation failed after ${records.length} recorded attempts; partial artifacts written to ${runDirectory}`
    );
    console.error(summary.error);
    process.exit(1);
  }
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

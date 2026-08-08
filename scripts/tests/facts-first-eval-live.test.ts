import { fileURLToPath } from "node:url";
import {
  buildEvalRolePolicies,
  buildRunId,
  gradeFixtureAttempt,
  loadEvalCorpus,
  parseEvalOptions,
  planEvalRun,
  writeEvalArtifacts,
  type EvalFixture,
  type EvalRolePolicy,
} from "../lib/facts-first-eval";
import {
  callStructuredRole,
  preflightRoleModel,
  type RoleModelPolicy,
  type RoleTransportClient,
} from "../lib/ai-model-policy";
import { createOpenRouterClient, buildStrictResponseFormat } from "../lib/ai-canary-openrouter";
import {
  buildContentAuditPrompt,
  buildFactExtractionPrompt,
  buildFactsCategoryOverviewPrompt,
  buildFactsComparisonPrompt,
  buildFactsPackageSummaryPrompt,
} from "../lib/prompts";
import {
  contentAuditResponseSchema,
  factExtractionResponseSchema,
  factsFirstCategoryOverviewSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
} from "../lib/ai-response-schemas";
import { buildSourceSpans } from "../lib/source-spans";
import type { PromptConfig } from "../lib/grounded-content";

function rolePolicy(policy: EvalRolePolicy): RoleModelPolicy {
  return {
    role: policy.role,
    model: policy.model,
    reasoningEffort: null,
    maxInputPricePerMillion: policy.maxInputPricePerMillion,
    maxOutputPricePerMillion: policy.maxOutputPricePerMillion,
    maxOutputTokens: policy.maxOutputTokens,
    promptVersion: policy.promptVersion,
  };
}

interface AttemptRecord {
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

async function runExtractionAttempt(input: {
  fixture: Extract<EvalFixture, { kind: "extraction" }>;
  policy: RoleModelPolicy;
  client: RoleTransportClient;
  preflight: { eligible: true; catalogModelId: string };
}): Promise<AttemptRecord> {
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
  const started = Date.now();
  const call = await callStructuredRole({
    policy: input.policy,
    schemaName: format.json_schema.name,
    jsonSchema: format.json_schema.schema,
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    schema: factExtractionResponseSchema,
    preflight: input.preflight,
    reserveBudget: () => {},
    client: input.client,
  });
  const grade = gradeFixtureAttempt(input.fixture, call.data);
  return {
    role: "fact_extractor",
    model: input.policy.model,
    fixtureId: input.fixture.id,
    trial: 1,
    schemaName: format.json_schema.name,
    responseModel: call.responseModel,
    finishReason: call.finishReason,
    promptTokens: call.usage.promptTokens,
    completionTokens: call.usage.completionTokens,
    cost: call.usage.cost,
    latencyMs: Date.now() - started,
    gates: grade.gates as unknown as Record<string, boolean>,
    violations: grade.violations,
  };
}

async function runWritingAttempt(input: {
  fixture: Extract<EvalFixture, { kind: "package" | "comparison" | "category" }>;
  policy: RoleModelPolicy;
  auditorPolicy: RoleModelPolicy;
  client: RoleTransportClient;
  preflight: { eligible: true; catalogModelId: string };
  auditorPreflight: { eligible: true; catalogModelId: string };
}): Promise<AttemptRecord[]> {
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
  const started = Date.now();
  const writerCall = await callStructuredRole({
    policy: input.policy,
    schemaName: format.json_schema.name,
    jsonSchema: format.json_schema.schema,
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
    reserveBudget: () => {},
    client: input.client,
  });
  const writerLatency = Date.now() - started;

  const content = writerCall.data as { factReferences: Array<{ path: string; factIds: string[] }> };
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
  const auditStarted = Date.now();
  const auditCall = await callStructuredRole({
    policy: input.auditorPolicy,
    schemaName: auditFormat.json_schema.name,
    jsonSchema: auditFormat.json_schema.schema,
    systemPrompt: auditPrompt.system,
    userPrompt: auditPrompt.user,
    schema: contentAuditResponseSchema,
    preflight: input.auditorPreflight,
    reserveBudget: () => {},
    client: input.client,
  });
  const auditLatency = Date.now() - auditStarted;
  const grade = gradeFixtureAttempt(input.fixture, { content: writerCall.data });

  return [
    {
      role: "content_writer",
      model: input.policy.model,
      fixtureId: input.fixture.id,
      trial: 1,
      schemaName: format.json_schema.name,
      responseModel: writerCall.responseModel,
      finishReason: writerCall.finishReason,
      promptTokens: writerCall.usage.promptTokens,
      completionTokens: writerCall.usage.completionTokens,
      cost: writerCall.usage.cost,
      latencyMs: writerLatency,
      gates: grade.gates as unknown as Record<string, boolean>,
      violations: grade.violations,
    },
    {
      role: "content_auditor",
      model: input.auditorPolicy.model,
      fixtureId: input.fixture.id,
      trial: 1,
      schemaName: auditFormat.json_schema.name,
      responseModel: auditCall.responseModel,
      finishReason: auditCall.finishReason,
      promptTokens: auditCall.usage.promptTokens,
      completionTokens: auditCall.usage.completionTokens,
      cost: auditCall.usage.cost,
      latencyMs: auditLatency,
      gates: {},
      violations: [],
    },
  ];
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
  let spent = 0;

  for (const model of plan.models) {
    const policies = buildEvalRolePolicies(model);
    const extractor = rolePolicy(policies.find((policy) => policy.role === "fact_extractor")!);
    const writer = rolePolicy(policies.find((policy) => policy.role === "content_writer")!);
    const auditor = rolePolicy(policies.find((policy) => policy.role === "content_auditor")!);
    const [extractorPreflight, writerPreflight, auditorPreflight] = await Promise.all([
      preflightRoleModel(extractor),
      preflightRoleModel(writer),
      preflightRoleModel(auditor),
    ]);
    preflights.set(model, extractorPreflight);

    for (const fixtureId of plan.extractionFixtures) {
      const fixture = byId.get(fixtureId) as Extract<EvalFixture, { kind: "extraction" }>;
      for (let trial = 1; trial <= plan.trials; trial++) {
        const record = await runExtractionAttempt({
          fixture,
          policy: extractor,
          client,
          preflight: extractorPreflight,
        });
        spent += record.cost;
        records.push(record);
      }
    }

    for (const fixtureId of plan.writingFixtures) {
      const fixture = byId.get(fixtureId) as Extract<
        EvalFixture,
        { kind: "package" | "comparison" | "category" }
      >;
      for (let trial = 1; trial <= plan.trials; trial++) {
        const attemptRecords = await runWritingAttempt({
          fixture,
          policy: writer,
          auditorPolicy: auditor,
          client,
          preflight: writerPreflight,
          auditorPreflight,
        });
        for (const record of attemptRecords) {
          spent += record.cost;
          records.push(record);
        }
      }
    }
  }

  const passing = records.filter((record) => Object.values(record.gates).every(Boolean));
  const summary = {
    runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    stage: plan.stage,
    models: plan.models,
    trials: plan.trials,
    maxCost: options.maxCost,
    spent,
    passed: passing.length,
    total: records.length,
  };
  const summaryMarkdown = [
    `# Facts-First Evaluation ${runId}`,
    "",
    `- Stage: ${summary.stage}`,
    `- Models: ${summary.models.join(", ")}`,
    `- Trials: ${summary.trials}`,
    `- Passed attempts: ${summary.passed}/${summary.total}`,
    `- Actual cost: $${summary.spent.toFixed(4)} / $${summary.maxCost.toFixed(4)}`,
    "",
    "Blind prose review is exported separately without model names or prices.",
    "",
  ].join("\n");
  const blindReview = [
    "# Blind Prose Review",
    "",
    "Samples are labeled Candidate A, Candidate B, and so on. Model names and prices are intentionally omitted.",
    "",
    ...records.map(
      (record, index) =>
        `### Candidate ${String.fromCharCode(65 + (index % 26))} — ${record.fixtureId} (${record.role})`
    ),
    "",
  ].join("\n");

  const directory = writeEvalArtifacts({
    runId,
    files: [
      { name: "manifest.json", content: JSON.stringify(summary, null, 2) },
      { name: "catalog.json", content: JSON.stringify([...preflights.entries()], null, 2) },
      { name: "summary.json", content: JSON.stringify(records, null, 2) },
      { name: "summary.md", content: summaryMarkdown },
      { name: "blind-review.md", content: blindReview },
      ...records.map((record, index) => ({
        name: `checkpoint-${(index + 1).toString().padStart(3, "0")}.json`,
        content: JSON.stringify(record, null, 2),
      })),
    ],
  });
  console.log(`Evaluation complete. Artifacts written to ${directory}`);
  console.log(
    `Passed ${summary.passed}/${summary.total} attempts; spent $${summary.spent.toFixed(4)}`
  );
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

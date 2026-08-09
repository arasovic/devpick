import "dotenv/config";
import { fileURLToPath } from "node:url";
import {
  assertNoCredentials,
  buildRunId,
  loadEvalCorpus,
  type WritingFixture,
} from "./lib/facts-first-eval";
import {
  COMPOSITE_CANARY_FIXTURE_IDS,
  COMPOSITE_CANARY_ROLE_LIMITS,
  buildCompositeCanaryPolicies,
  parseCompositeCanaryOptions,
  planCompositeCanary,
} from "./lib/facts-first-composite-canary";
import { createContentAdapters } from "./generate-ai-content";
import { createOpenRouterClient } from "./lib/ai-canary-openrouter";
import { preflightRoleModel, RoleCallError, type RoleTransportClient } from "./lib/ai-model-policy";
import { generateGroundedContent, type GroundedContentResult } from "./lib/grounded-content";
import {
  comparisonContentInputSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
  packageSummaryInputSchema,
} from "./lib/ai-response-schemas";
import {
  buildFactsComparisonPrompt,
  buildFactsPackageSummaryPrompt,
  validateMetricClaims,
  type PackageData,
} from "./lib/prompts";
import {
  validateComparisonContentShape,
  validatePackageSummaryContent,
  type ComparisonContent,
} from "./lib/ai-content-shape";
import { writeEvalArtifacts } from "./lib/facts-first-eval";

function buildFactsByPackage(fixture: WritingFixture) {
  const factsByPackage = new Map<string, typeof fixture.facts>();
  for (const fact of fixture.facts) {
    const existing = factsByPackage.get(fact.packageName) ?? [];
    existing.push(fact);
    factsByPackage.set(fact.packageName, existing);
  }
  return factsByPackage;
}

async function main(): Promise<void> {
  const options = parseCompositeCanaryOptions(process.argv.slice(2));
  const plan = planCompositeCanary(options.maxCost);
  const lines = [
    "Composite facts-first canary",
    `fixtures: ${plan.fixtureIds.join(", ")}`,
    ...plan.roles.map(
      (role) =>
        `${role.role}: ${role.model}, ${role.maxInputBytes} input bytes, ${role.maxOutputTokens} output tokens`
    ),
    `worst-case calls: ${plan.worstCaseCalls}`,
    `worst-case cost: $${plan.worstCaseCost.toFixed(4)}`,
    `approved cap: $${plan.approvedCap.toFixed(4)}`,
    "database writes: disabled",
    "deployment: disabled",
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
  if (!options.yes) {
    process.stdout.write(
      "Dry guard: no catalog calls, model calls, database writes, or artifacts.\n"
    );
    return;
  }

  const fixturesById = new Map(loadEvalCorpus().map((fixture) => [fixture.id, fixture]));
  const fixtures = COMPOSITE_CANARY_FIXTURE_IDS.map((id) => {
    const fixture = fixturesById.get(id);
    if (!fixture || (fixture.kind !== "comparison" && fixture.kind !== "package")) {
      throw new Error(`Composite canary fixture ${id} is missing or unsupported`);
    }
    return fixture as WritingFixture & { kind: "comparison" | "package" };
  });
  const [writerPolicy, auditorPolicy] = buildCompositeCanaryPolicies();
  const [writerPreflight, auditorPreflight] = await Promise.all([
    preflightRoleModel(writerPolicy),
    preflightRoleModel(auditorPolicy),
  ]);
  const client = createOpenRouterClient(
    process.env.OPENROUTER_API_KEY ?? ""
  ) as unknown as RoleTransportClient;
  let reserved = 0;
  const reserveBudget = (cost: number): void => {
    const next = reserved + cost;
    if (next > options.maxCost) {
      throw new RoleCallError("budget_exceeded", 0);
    }
    reserved = next;
  };
  const adapters = createContentAdapters({
    writerPolicy,
    auditorPolicy,
    client,
    writerPreflight,
    auditorPreflight,
    writerMaxInputBytes: COMPOSITE_CANARY_ROLE_LIMITS.content_writer.maxInputBytes,
    auditorMaxInputBytes: COMPOSITE_CANARY_ROLE_LIMITS.content_auditor.maxInputBytes,
    onSpend: reserveBudget,
  });

  const startedAt = new Date();
  const results: Array<{
    fixtureId: string;
    kind: "comparison" | "package";
    result: GroundedContentResult<unknown>;
  }> = [];
  for (const fixture of fixtures) {
    const factsByPackage = buildFactsByPackage(fixture);
    let result: GroundedContentResult<unknown>;
    if (fixture.kind === "package") {
      result = await generateGroundedContent({
        kind: fixture.kind,
        itemId: fixture.id,
        prompt: buildFactsPackageSummaryPrompt(),
        factsByPackage,
        metrics: fixture.metrics,
        inputSchema: packageSummaryInputSchema,
        outputSchema: factsFirstPackageSummarySchema,
        requiredAuditPaths: () => ["summary", "whenToUse", "whenNotToUse"],
        validateShape: validatePackageSummaryContent,
        write: adapters.writeFor(fixture.kind),
        audit: adapters.audit,
      });
    } else {
      const metrics = fixture.metrics as { a: PackageData; b: PackageData };
      result = await generateGroundedContent({
        kind: fixture.kind,
        itemId: fixture.id,
        prompt: buildFactsComparisonPrompt(),
        factsByPackage,
        metrics,
        inputSchema: comparisonContentInputSchema,
        outputSchema: factsFirstComparisonContentSchema,
        requiredAuditPaths: (content) => [
          "verdict",
          ...Object.keys(content.criteria).flatMap((name) => [
            `criteria.${name}.a`,
            `criteria.${name}.b`,
          ]),
        ],
        validateShape: (content: ComparisonContent) =>
          validateComparisonContentShape(content, metrics.a, metrics.b),
        validateMetrics: (content) => validateMetricClaims(content.verdict, metrics.a, metrics.b),
        write: adapters.writeFor(fixture.kind),
        audit: adapters.audit,
      });
    }
    results.push({ fixtureId: fixture.id, kind: fixture.kind, result });
  }
  const actualCost = results.reduce((total, item) => total + item.result.usage.cost, 0);
  const passed = results.every((item) => item.result.ok);
  const summary = {
    status: passed ? "passed" : "failed",
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    plan,
    reservedCost: reserved,
    actualCost,
    roles: {
      extractor: "prior Gemini 2.5 Flash-Lite screen evidence reused",
      verifier: "prior Gemini 2.5 Flash-Lite screen evidence reused",
      writer: writerPolicy,
      auditor: auditorPolicy,
    },
    results,
  };
  const markdown = [
    "# Facts-First Composite Canary",
    "",
    `- Status: ${summary.status}`,
    `- Writer: ${writerPolicy.model} (${writerPolicy.reasoningEffort} effort)`,
    `- Auditor: ${auditorPolicy.model}`,
    `- Fixtures: ${plan.fixtureIds.join(", ")}`,
    `- Actual cost: $${actualCost.toFixed(6)} / $${options.maxCost.toFixed(4)}`,
    `- Reserved worst-case for attempted calls: $${reserved.toFixed(4)}`,
    "- Database writes: none",
    "- Deployment: none",
    "",
    ...results.flatMap((item) => [
      `## ${item.fixtureId}`,
      "",
      `- Result: ${item.result.ok ? "pass" : `fail (${item.result.code})`}`,
      `- Calls: ${item.result.usage.calls}`,
      `- Corrections: ${item.result.usage.corrections}`,
      `- Cost: $${item.result.usage.cost.toFixed(6)}`,
      ...(!item.result.ok && item.result.violations.length > 0
        ? item.result.violations.map((violation) => `- ${violation}`)
        : []),
      "",
    ]),
  ].join("\n");
  const manifest = JSON.stringify(summary, null, 2);
  assertNoCredentials(manifest);
  assertNoCredentials(markdown);
  const directory = writeEvalArtifacts({
    runId: `composite-${buildRunId(startedAt)}`,
    files: [
      { name: "manifest.json", content: manifest },
      { name: "summary.md", content: markdown },
    ],
  });
  process.stdout.write(
    `Composite canary ${summary.status}; spent $${actualCost.toFixed(6)}; artifacts: ${directory}\n`
  );
  if (!passed) process.exitCode = 1;
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

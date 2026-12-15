import assert from "node:assert/strict";
import { z } from "zod";
import * as responseSchemas from "../lib/ai-response-schemas";
import { buildStrictResponseFormat } from "../lib/openrouter-client";
import { RoleCallError, type StructuredRoleCall } from "../lib/ai-model-policy";
import type { VerifiedPackageFact } from "../lib/package-facts";
import {
  buildFactsCategoryOverviewPrompt,
  buildFactsComparisonPrompt,
  buildFactsPackageSummaryPrompt,
  buildContentAuditPrompt,
  type FactsFirstWriterPayload,
} from "../lib/prompts";
import {
  contentAuditResponseSchema,
  factsFirstCategoryOverviewSchema,
  factsFirstComparisonContentSchema,
  factsFirstPackageSummarySchema,
} from "../lib/ai-response-schemas";
import { truncateBytes } from "../lib/prompts";
import { validateComparisonContentShape } from "../lib/ai-content-shape";
import {
  generateGroundedContent,
  type ContentAuditAdapter,
  type ContentAuditResponse,
  type ContentWriterAdapter,
  type PromptConfig,
} from "../lib/grounded-content";

const factA1: VerifiedPackageFact = {
  id: "fact-0123456789abcdef",
  packageName: "pkg-a",
  claim: "Pkg-a runs tests concurrently.",
  spanIds: ["span-0001-aaaaaaaaaaaa"],
};
const factA2: VerifiedPackageFact = {
  id: "fact-1234567890abcdef",
  packageName: "pkg-a",
  claim: "Pkg-a exposes run().",
  spanIds: ["span-0002-aaaaaaaaaaaa"],
};
const factB1: VerifiedPackageFact = {
  id: "fact-2345678901abcdef",
  packageName: "pkg-b",
  claim: "Pkg-b is end-to-end tooling.",
  spanIds: ["span-0001-bbbbbbbbbbbb"],
};
const factsByPackage = new Map<string, VerifiedPackageFact[]>([
  ["pkg-a", [factA1, factA2]],
  ["pkg-b", [factB1]],
]);
const metrics = { pkgA: { weeklyDownloads: 100 }, pkgB: { weeklyDownloads: 200 } };

const payload: FactsFirstWriterPayload = {
  kind: "comparison",
  packageNames: ["pkg-a", "pkg-b"],
  facts: { "pkg-a": [factA1, factA2], "pkg-b": [factB1] },
  metrics,
};

const comparisonPrompt = buildFactsComparisonPrompt();
assert.equal(comparisonPrompt.system.length > 0, true);
const comparisonUser = comparisonPrompt.buildUserPrompt(payload);
assert.match(comparisonUser, /Pkg-a runs tests concurrently/);
assert.match(comparisonUser, /Pkg-b is end-to-end tooling/);
assert.match(comparisonUser, /PACKAGES IN SCOPE/);
assert.match(comparisonUser, /- pkg-a/);
assert.match(comparisonUser, /- pkg-b/);
assert.match(comparisonUser, /copy only exact fact IDs from VERIFIED FACTS/i);
assert.match(comparisonUser, /never return the fact-\.\.\. placeholder/i);
assert.doesNotMatch(comparisonUser, /README/i);
assert.doesNotMatch(comparisonUser, /sourceText/i);

const packagePrompt = buildFactsPackageSummaryPrompt();
assert.match(packagePrompt.buildUserPrompt(payload), /fact-0123456789abcdef/);
const auditPrompt = buildContentAuditPrompt({
  content: { verdict: "text" },
  factsByPackage,
  metrics,
  requiredPaths: ["verdict"],
});
assert.match(auditPrompt.user, /verdict/);
assert.doesNotMatch(auditPrompt.user, /README/i);

const constrainFactReferenceIds = (
  responseSchemas as unknown as {
    constrainFactReferenceIds?: (
      schema: Record<string, unknown>,
      factIds: string[]
    ) => Record<string, unknown>;
  }
).constrainFactReferenceIds;
assert.equal(typeof constrainFactReferenceIds, "function");
if (!constrainFactReferenceIds) throw new Error("unreachable");
const unconstrainedComparisonJsonSchema = buildStrictResponseFormat(
  "facts_comparison_response",
  factsFirstComparisonContentSchema
).json_schema.schema;
const constrainedComparisonJsonSchema = constrainFactReferenceIds(
  unconstrainedComparisonJsonSchema,
  [factA1.id, factB1.id]
);
assert.deepEqual(
  (
    constrainedComparisonJsonSchema as {
      properties: {
        factReferences: {
          items: { properties: { factIds: { items: { enum: string[] } } } };
        };
      };
    }
  ).properties.factReferences.items.properties.factIds.items.enum,
  [factA1.id, factB1.id]
);
assert.equal(
  (
    unconstrainedComparisonJsonSchema as {
      properties: {
        factReferences: {
          items: { properties: { factIds: { items: { enum?: string[] } } } };
        };
      };
    }
  ).properties.factReferences.items.properties.factIds.items.enum,
  undefined
);

const comparisonSchema = factsFirstComparisonContentSchema;
assert.ok(
  comparisonSchema.safeParse({
    verdict: "Verdict text.",
    criteria: { API: { a: "x", b: "y", winner: "a" } },
    factReferences: [{ path: "verdict", factIds: [factA1.id] }],
  }).success
);
assert.throws(() =>
  factsFirstPackageSummarySchema.parse({
    summary: "s",
    whenToUse: "w",
    whenNotToUse: "n",
    factReferences: [],
  })
);

function callFor<T>(data: T, promptTokens = 10, completionTokens = 5): StructuredRoleCall<T> {
  return {
    data,
    model: "test-model",
    responseModel: "test-model",
    usage: { promptTokens, completionTokens, cost: 0.001 },
    finishReason: "stop",
  };
}

function writerAdapter<T>(
  responses: Array<T | Error>
): ContentWriterAdapter & { calls: Array<{ payload: unknown }> } {
  let index = 0;
  const calls: Array<{ payload: unknown }> = [];
  return {
    calls,
    async write<TData>(input: {
      prompt: PromptConfig;
      payload: unknown;
      schema: z.ZodType<TData>;
    }): Promise<StructuredRoleCall<TData>> {
      calls.push({ payload: input.payload });
      const response = responses[Math.min(index++, responses.length - 1)];
      if (response instanceof Error) throw response;
      return callFor(response) as unknown as StructuredRoleCall<TData>;
    },
  };
}

function auditAdapter(
  responses: Array<{ assessments: unknown[] } | Error>
): ContentAuditAdapter & { calls: unknown[] } {
  let index = 0;
  const calls: unknown[] = [];
  return {
    calls,
    async audit(input) {
      calls.push(input);
      const response = responses[Math.min(index++, responses.length - 1)];
      if (response instanceof Error) throw response;
      return callFor(response) as unknown as StructuredRoleCall<ContentAuditResponse>;
    },
  };
}

const packageOutput = {
  summary: "Summary text.",
  whenToUse: "- Use it when X.",
  whenNotToUse: "- Avoid it when Y.",
  factReferences: [
    { path: "summary", factIds: [factA1.id] },
    { path: "whenToUse", factIds: [factA2.id] },
    { path: "whenNotToUse", factIds: [factA1.id] },
  ],
};
const packageRequiredPaths = (content: typeof packageOutput) => [
  "summary",
  "whenToUse",
  "whenNotToUse",
];
const packageSchema = z.object({
  summary: z.string(),
  whenToUse: z.string(),
  whenNotToUse: z.string(),
  factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
});

function packageAuditResponse() {
  return {
    assessments: [
      {
        path: "summary",
        supported: true,
        factIds: [factA1.id],
        violationClass: "supported",
        explanation: "ok",
      },
      {
        path: "whenToUse",
        supported: true,
        factIds: [factA2.id],
        violationClass: "supported",
        explanation: "ok",
      },
      {
        path: "whenNotToUse",
        supported: true,
        factIds: [factA1.id],
        violationClass: "supported",
        explanation: "ok",
      },
    ],
  };
}

function packageInput(options?: { factsByPackageOverride?: Map<string, VerifiedPackageFact[]> }) {
  return {
    kind: "package" as const,
    prompt: packagePrompt,
    factsByPackage: options?.factsByPackageOverride ?? factsByPackage,
    metrics,
    inputSchema: z.object({
      summary: z.string(),
      whenToUse: z.string(),
      whenNotToUse: z.string(),
    }),
    outputSchema: packageSchema,
    requiredAuditPaths: packageRequiredPaths,
    validateShape: () => ({ valid: true, violations: [] }),
    write: undefined as unknown as ContentWriterAdapter,
    audit: undefined as unknown as ContentAuditAdapter,
  };
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([packageAuditResponse()]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(persisted, 1);
  assert.deepEqual(result.usage, { calls: 2, tokens: 30, cost: 0.002, corrections: 0 });
  assert.equal(result.content.summary, "Summary text.");
  const auditInput = audit.calls[0] as {
    content: unknown;
    factsByPackage: Map<string, VerifiedPackageFact[]>;
    metrics: unknown;
    requiredPaths: string[];
  };
  assert.equal(typeof auditInput.content, "object");
  assert.equal(auditInput.factsByPackage.get("pkg-a")?.length, 2);
  assert.deepEqual(auditInput.metrics, metrics);
  assert.deepEqual(auditInput.requiredPaths, ["summary", "whenToUse", "whenNotToUse"]);
  assert.deepEqual(Object.keys(auditInput), [
    "content",
    "factsByPackage",
    "metrics",
    "requiredPaths",
    "editorialContext",
  ]);
  const payloadSeen = writer.calls[0]!.payload as { facts: Record<string, VerifiedPackageFact[]> };
  assert.deepEqual(payloadSeen.facts["pkg-a"], [factA1, factA2]);
}

{
  const writer = writerAdapter([
    {
      ...packageOutput,
      factReferences: [{ path: "summary", factIds: ["fact-ffffffffffffffff"] }],
    },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_reference_invalid");
  assert.equal(audit.calls.length, 0);
}

{
  const writer = writerAdapter([
    {
      ...packageOutput,
      factReferences: [{ path: "summary", factIds: [factB1.id] }],
    },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_reference_invalid");
  assert.equal(audit.calls.length, 0);
}

{
  const invalidShape = { ...packageOutput, summary: "short" };
  const writer = writerAdapter([invalidShape, packageOutput]);
  const audit = auditAdapter([packageAuditResponse()]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    validateShape: (content) =>
      typeof content.summary === "string" && content.summary.length < 10
        ? { valid: false, violations: ["summary too short"] }
        : { valid: true, violations: [] },
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(writer.calls.length, 2);
  assert.equal(persisted, 1);
  assert.equal(result.usage.corrections, 1);
}

{
  const writer = writerAdapter([
    { ...packageOutput, summary: "short" },
    { ...packageOutput, summary: "short" },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    validateShape: (content) =>
      typeof content.summary === "string" && content.summary.length < 10
        ? { valid: false, violations: ["summary too short"] }
        : { valid: true, violations: [] },
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_shape_invalid");
}

{
  const writer = writerAdapter([
    { ...packageOutput, whenToUse: 42 },
    { ...packageOutput, whenToUse: 42 },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    inputSchema: z.object({
      summary: z.string(),
      whenToUse: z.string(),
      whenNotToUse: z.string(),
    }),
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_schema_invalid");
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([
    {
      assessments: [
        ...packageAuditResponse().assessments,
        {
          path: "summary",
          supported: true,
          factIds: [factA1.id],
          violationClass: "supported",
          explanation: "dup",
        },
      ],
    },
  ]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_audit_incomplete");
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([
    {
      assessments: packageAuditResponse().assessments.filter(
        (assessment) => assessment.path !== "summary"
      ),
    },
  ]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_audit_incomplete");
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([
    {
      assessments: [
        ...packageAuditResponse().assessments,
        {
          path: "extra-path",
          supported: true,
          factIds: [factA1.id],
          violationClass: "supported",
          explanation: "extra",
        },
      ],
    },
  ]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_audit_incomplete");
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([
    {
      assessments: [
        {
          path: "summary",
          supported: true,
          factIds: [factA1.id],
          violationClass: "supported",
          explanation: "ok",
        },
        {
          path: "whenToUse",
          supported: true,
          factIds: [factA2.id],
          violationClass: "supported",
          explanation: "ok",
        },
        {
          path: "whenNotToUse",
          supported: false,
          factIds: [factA1.id],
          violationClass: "unsupported_technical_claim",
          explanation: "Not supported",
        },
      ],
    },
  ]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_unsupported");
  assert.equal(writer.calls.length, 2);
  assert.equal(audit.calls.length, 2);
}

{
  const writer = writerAdapter([packageOutput, packageOutput]);
  const audit = auditAdapter([
    {
      assessments: [
        {
          path: "summary",
          supported: false,
          factIds: [factA1.id],
          violationClass: "contradicted_metric",
          explanation: "Metric mismatch",
        },
        {
          path: "whenToUse",
          supported: true,
          factIds: [factA2.id],
          violationClass: "supported",
          explanation: "ok",
        },
        {
          path: "whenNotToUse",
          supported: true,
          factIds: [factA1.id],
          violationClass: "supported",
          explanation: "ok",
        },
      ],
    },
    packageAuditResponse(),
  ]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(writer.calls.length, 2);
  assert.equal(audit.calls.length, 2);
  assert.equal(persisted, 1);
  assert.equal(result.usage.corrections, 1);
}

{
  const writer = writerAdapter([packageOutput, packageOutput, packageOutput]);
  const unsupportedAudit = {
    assessments: [
      {
        path: "summary",
        supported: false,
        factIds: [factA1.id],
        violationClass: "wrong_package",
        explanation: "Wrong package",
      },
      {
        path: "whenToUse",
        supported: true,
        factIds: [factA2.id],
        violationClass: "supported",
        explanation: "ok",
      },
      {
        path: "whenNotToUse",
        supported: true,
        factIds: [factA1.id],
        violationClass: "supported",
        explanation: "ok",
      },
    ],
  };
  const audit = auditAdapter([unsupportedAudit, unsupportedAudit]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_unsupported");
  assert.equal(persisted, 0);
}

{
  const writer = writerAdapter([
    new RoleCallError("transport_error", 0, null, null, "openai/gpt-5.4-mini", 400),
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_transport_error");
  assert.deepEqual(result.violations, ["transport_error_http_400"]);
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([
    new RoleCallError("transport_error", 0, null, null, "google/gemini-2.5-flash-lite", 503),
  ]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_transport_error");
  assert.equal(result.role, "content_auditor");
  assert.deepEqual(result.violations, ["transport_error_http_503"]);
}

{
  const writer = writerAdapter([
    new RoleCallError("schema_invalid", 0.001, "test-model", {
      promptTokens: 10,
      completionTokens: 5,
    }),
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_schema_invalid");
  assert.equal(result.usage.cost, 0.001);
}

{
  const writer = writerAdapter([]);
  const audit = auditAdapter([]);
  const input = packageInput({
    factsByPackageOverride: new Map(),
  });
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "missing_verified_facts");
  assert.equal(writer.calls.length, 0);
}

{
  assert.throws(() =>
    contentAuditResponseSchema.parse({
      assessments: [
        {
          path: "summary",
          supported: true,
          factIds: [factA1.id],
          violationClass: "supported",
          explanation: "ok",
          evidence: "literal source text",
        },
      ],
    })
  );
}

{
  const comparisonOutput: {
    verdict: string;
    criteria: Record<string, { a: string; b: string; winner: string }>;
    factReferences: Array<{ path: string; factIds: string[] }>;
  } = {
    verdict: "Comparison verdict text.",
    criteria: {
      API: { a: "x", b: "y", winner: "a" },
      DX: { a: "x", b: "y", winner: "b" },
    },
    factReferences: [
      { path: "verdict", factIds: [factA1.id, factB1.id] },
      { path: "criteria.API.a", factIds: [factA1.id] },
      { path: "criteria.API.b", factIds: [factB1.id] },
      { path: "criteria.DX.a", factIds: [factA2.id] },
      { path: "criteria.DX.b", factIds: [factB1.id] },
    ],
  };
  const requiredPaths = (content: typeof comparisonOutput) => [
    "verdict",
    ...Object.keys(content.criteria).flatMap((name) => [
      `criteria.${name}.a`,
      `criteria.${name}.b`,
    ]),
  ];
  const writer = writerAdapter([comparisonOutput]);
  const audit = auditAdapter([
    {
      assessments: requiredPaths(comparisonOutput).map((path) => ({
        path,
        supported: true,
        factIds:
          path === "verdict"
            ? [factA1.id, factB1.id]
            : path.endsWith(".a")
              ? [factA1.id]
              : [factB1.id],
        violationClass: "supported",
        explanation: "ok",
      })),
    },
  ]);
  const input = {
    kind: "comparison" as const,
    prompt: comparisonPrompt,
    factsByPackage,
    metrics,
    inputSchema: z.object({ verdict: z.string(), criteria: z.record(z.string(), z.unknown()) }),
    outputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(
        z.string(),
        z.object({ a: z.string(), b: z.string(), winner: z.string() })
      ),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: requiredPaths,
    validateShape: () => ({ valid: true, violations: [] }),
  };
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(audit.calls.length, 1);
  assert.equal(writer.calls.length, 1);
}

{
  type ComparisonOutput = {
    verdict: string;
    criteria: Record<string, { a: string; b: string; winner: string }>;
    factReferences: Array<{ path: string; factIds: string[] }>;
  };
  const firstDraft: ComparisonOutput = {
    verdict: "Comparison verdict text.",
    criteria: { API: { a: "x", b: "y", winner: "a" } },
    factReferences: [
      { path: "verdict", factIds: [factA1.id, factB1.id] },
      { path: "criteria.API.a", factIds: [factA1.id] },
      { path: "criteria.API.b", factIds: [factB1.id] },
    ],
  };
  const correctedDraft: ComparisonOutput = {
    ...firstDraft,
    criteria: { ...firstDraft.criteria, DX: { a: "x", b: "y", winner: "b" } },
    factReferences: [
      ...firstDraft.factReferences,
      { path: "criteria.DX.a", factIds: [factA2.id] },
      { path: "criteria.DX.b", factIds: [factB1.id] },
    ],
  };
  const requiredPaths = (content: ComparisonOutput) => [
    "verdict",
    ...Object.keys(content.criteria).flatMap((name) => [
      `criteria.${name}.a`,
      `criteria.${name}.b`,
    ]),
  ];
  const assessmentsFor = (content: ComparisonOutput, unsupportedPath?: string) =>
    requiredPaths(content).map((path) => ({
      path,
      supported: path !== unsupportedPath,
      factIds:
        path === "verdict"
          ? [factA1.id, factB1.id]
          : path.endsWith(".a")
            ? [factA1.id]
            : [factB1.id],
      violationClass: path === unsupportedPath ? "unsupported_technical_claim" : "supported",
      explanation: "ok",
    }));
  const writer = writerAdapter([firstDraft, correctedDraft]);
  const audit = auditAdapter([
    { assessments: assessmentsFor(firstDraft, "verdict") },
    { assessments: assessmentsFor(firstDraft) },
  ]);
  const result = await generateGroundedContent({
    kind: "comparison" as const,
    prompt: comparisonPrompt,
    factsByPackage,
    metrics,
    inputSchema: z.object({ verdict: z.string(), criteria: z.record(z.string(), z.unknown()) }),
    outputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(
        z.string(),
        z.object({ a: z.string(), b: z.string(), winner: z.string() })
      ),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: requiredPaths,
    validateShape: () => ({ valid: true, violations: [] }),
    write: writer,
    audit,
  });
  assert.equal(audit.calls.length, 2);
  assert.deepEqual(
    (audit.calls[1] as { requiredPaths: string[] }).requiredPaths,
    requiredPaths(correctedDraft),
    "the audit after a correction must cover the corrected draft's paths"
  );
  assert.equal(result.ok, false, "an audit that skips the new criterion must not pass");
}

{
  const categoryOutput = {
    overview: "Category overview text.",
    factReferences: [{ path: "overview", factIds: [factA1.id, factB1.id] }],
  };
  const writer = writerAdapter([categoryOutput]);
  const audit = auditAdapter([
    {
      assessments: [
        {
          path: "overview",
          supported: true,
          factIds: [factA1.id, factB1.id],
          violationClass: "supported",
          explanation: "ok",
        },
      ],
    },
  ]);
  const input = {
    kind: "category" as const,
    prompt: buildFactsCategoryOverviewPrompt(),
    factsByPackage,
    metrics,
    inputSchema: z.object({ overview: z.string() }),
    outputSchema: z.object({
      overview: z.string(),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: () => ["overview"],
    validateShape: () => ({ valid: true, violations: [] }),
  };
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(audit.calls.length, 1);
}

{
  const categoryOverviewSchema = factsFirstCategoryOverviewSchema;
  assert.equal(
    categoryOverviewSchema.safeParse({
      overview: "x",
      factReferences: [{ path: "overview", factIds: [factA1.id] }],
    }).success,
    true
  );
}

{
  const writer = writerAdapter([
    { ...packageOutput, summary: "Bad summary." },
    { ...packageOutput, summary: "Bad summary." },
  ]);
  const audit = auditAdapter([packageAuditResponse()]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    validateMetrics: (content) =>
      content.summary.startsWith("Bad")
        ? { valid: false, violations: ["WRONG: Text claims the loser leads"] }
        : { valid: true, violations: [] },
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "metric_validation_failed");
  assert.equal(result.usage.corrections, 1);
  assert.equal(writer.calls.length, 2);
  assert.equal(audit.calls.length, 0);
}

{
  let calls = 0;
  const writer = writerAdapter([{ ...packageOutput, summary: "Bad summary." }, packageOutput]);
  const audit = auditAdapter([packageAuditResponse()]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    validateMetrics: (content) =>
      content.summary.startsWith("Bad")
        ? { valid: false, violations: ["WRONG: Text claims the loser leads"] }
        : { valid: true, violations: [] },
    write: writer,
    audit,
    persist: () => {
      calls++;
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(result.usage.corrections, 1);
  assert.equal(calls, 1);
}

{
  const writer = writerAdapter([
    { ...packageOutput, whenToUse: 42 },
    { ...packageOutput, summary: "short" },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    validateShape: (content) =>
      typeof content.summary === "string" && content.summary.length < 10
        ? { valid: false, violations: ["summary too short"] }
        : { valid: true, violations: [] },
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_shape_invalid");
  assert.equal(result.usage.corrections, 1);
  assert.equal(writer.calls.length, 2);
  assert.equal(audit.calls.length, 0);
}

{
  const writer = writerAdapter([new RoleCallError("budget_exceeded", 0.5, null, null)]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_budget_exceeded");
  assert.equal(result.usage.cost, 0.5);
}

{
  const comparisonOutput: {
    verdict: string;
    criteria: Record<string, { a: string; b: string; winner: string }>;
    factReferences: Array<{ path: string; factIds: string[] }>;
  } = {
    verdict: "Comparison verdict text.",
    criteria: {
      API: { a: "x", b: "y", winner: "a" },
      DX: { a: "x", b: "y", winner: "b" },
    },
    factReferences: [
      { path: "verdict", factIds: [factA1.id, factB1.id] },
      { path: "criteria.API.a", factIds: [factB1.id] },
      { path: "criteria.API.b", factIds: [factB1.id] },
      { path: "criteria.DX.a", factIds: [factA2.id] },
      { path: "criteria.DX.b", factIds: [factB1.id] },
    ],
  };
  const requiredPaths = (content: typeof comparisonOutput) => [
    "verdict",
    ...Object.keys(content.criteria).flatMap((name) => [
      `criteria.${name}.a`,
      `criteria.${name}.b`,
    ]),
  ];
  const writer = writerAdapter([comparisonOutput]);
  const audit = auditAdapter([]);
  const input = {
    kind: "comparison" as const,
    prompt: comparisonPrompt,
    factsByPackage,
    metrics,
    itemId: "pkg-a-vs-pkg-b",
    inputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(z.string(), z.unknown()),
    }),
    outputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(
        z.string(),
        z.object({ a: z.string(), b: z.string(), winner: z.string() })
      ),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: requiredPaths,
    validateShape: () => ({ valid: true, violations: [] }),
  };
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_reference_invalid");
  assert.equal(result.role, "content_writer");
  assert.equal(result.item, "pkg-a-vs-pkg-b");
  assert.equal(audit.calls.length, 0);
  assert.ok(result.violations.some((violation) => violation.includes("requires facts from pkg-a")));
}

{
  const comparisonOutput: {
    verdict: string;
    criteria: Record<string, { a: string; b: string; winner: string }>;
    factReferences: Array<{ path: string; factIds: string[] }>;
  } = {
    verdict: "Comparison verdict text.",
    criteria: {
      API: { a: "x", b: "y", winner: "a" },
      DX: { a: "x", b: "y", winner: "b" },
    },
    factReferences: [
      { path: "verdict", factIds: [factA1.id, factB1.id] },
      { path: "criteria.API.a", factIds: [factA1.id] },
      { path: "criteria.API.b", factIds: [factB1.id] },
      { path: "criteria.DX.a", factIds: [factA2.id] },
      { path: "criteria.DX.b", factIds: [factB1.id] },
    ],
  };
  const requiredPaths = (content: typeof comparisonOutput) => [
    "verdict",
    ...Object.keys(content.criteria).flatMap((name) => [
      `criteria.${name}.a`,
      `criteria.${name}.b`,
    ]),
  ];
  const writer = writerAdapter([comparisonOutput]);
  const audit = auditAdapter([
    {
      assessments: requiredPaths(comparisonOutput).map((path) => ({
        path,
        supported: true,
        factIds: path.endsWith(".a") ? [factB1.id] : [factA1.id],
        violationClass: "supported",
        explanation: "ok",
      })),
    },
  ]);
  const input = {
    kind: "comparison" as const,
    prompt: comparisonPrompt,
    factsByPackage,
    metrics,
    inputSchema: z.object({ verdict: z.string(), criteria: z.record(z.string(), z.unknown()) }),
    outputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(
        z.string(),
        z.object({ a: z.string(), b: z.string(), winner: z.string() })
      ),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: requiredPaths,
    validateShape: () => ({ valid: true, violations: [] }),
  };
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_audit_incomplete");
  assert.equal(result.role, "content_auditor");
  assert.equal(result.model, "test-model");
  assert.ok(result.violations.some((violation) => violation.includes("requires facts from")));
}

{
  const writer = writerAdapter([
    new RoleCallError("transport_error", 0, null, null, "openai/gpt-5.6-luna"),
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_transport_error");
  assert.equal(result.model, "openai/gpt-5.6-luna");
}

{
  const writer = writerAdapter([packageOutput]);
  const audit = auditAdapter([packageAuditResponse()]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    editorialContext: "Curated guidance for pkg-a.",
    write: writer,
    audit,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  const payloadSeen = writer.calls[0]!.payload as { editorialContext?: string };
  assert.equal(payloadSeen.editorialContext, "Curated guidance for pkg-a.");
  const auditInput = audit.calls[0] as { editorialContext?: string };
  assert.equal(auditInput.editorialContext, "Curated guidance for pkg-a.");
}

{
  const withContext = { ...payload, editorialContext: "Curated guidance." };
  assert.match(comparisonPrompt.buildUserPrompt(withContext), /EDITORIAL CONTEXT/);
  assert.match(comparisonPrompt.buildUserPrompt(withContext), /Curated guidance/);
  assert.doesNotMatch(comparisonPrompt.buildUserPrompt(payload), /EDITORIAL CONTEXT/);
  const auditPromptWithContext = buildContentAuditPrompt({
    content: {
      verdict: "text",
      criteria: { API: { a: "x", b: "y", winner: "a" } },
      factReferences: [{ path: "verdict", factIds: ["fact-0123456789abcdef"] }],
    },
    factsByPackage,
    metrics,
    requiredPaths: ["verdict"],
    editorialContext: "Curated guidance.",
  });
  assert.match(auditPromptWithContext.user, /Curated guidance/);
  assert.doesNotMatch(auditPromptWithContext.user, /"factReferences":/);
}

assert.throws(() =>
  factsFirstComparisonContentSchema.parse({
    verdict: "x".repeat(6001),
    criteria: { API: { a: "x", b: "y", winner: "a" } },
    factReferences: [{ path: "verdict", factIds: ["fact-0123456789abcdef"] }],
  })
);
assert.throws(() =>
  factsFirstPackageSummarySchema.parse({
    summary: "x".repeat(4001),
    whenToUse: "w",
    whenNotToUse: "n",
    factReferences: [{ path: "summary", factIds: ["fact-0123456789abcdef"] }],
  })
);

{
  const multibyte = "界".repeat(6000);
  const criteria: Record<string, { a: string; b: string; winner: string }> = {};
  for (let index = 0; index < 16; index++) {
    criteria[`c${index}` + "界".repeat(150)] = {
      a: "界".repeat(400),
      b: "界".repeat(400),
      winner: "a",
    };
  }
  const oversizedOutput = {
    verdict: multibyte,
    criteria,
    factReferences: [
      { path: "verdict", factIds: [factA1.id, factB1.id] },
      { path: "criteria.c0界界界.a", factIds: [factA1.id] },
    ],
  };
  const writer = writerAdapter([oversizedOutput, oversizedOutput]);
  const audit = auditAdapter([]);
  const input = {
    kind: "comparison" as const,
    prompt: comparisonPrompt,
    factsByPackage,
    metrics,
    inputSchema: z.object({ verdict: z.string(), criteria: z.record(z.string(), z.unknown()) }),
    outputSchema: z.object({
      verdict: z.string(),
      criteria: z.record(
        z.string(),
        z.object({ a: z.string(), b: z.string(), winner: z.string() })
      ),
      factReferences: z.array(z.object({ path: z.string(), factIds: z.array(z.string()) })),
    }),
    requiredAuditPaths: () => ["verdict"],
    validateShape: () => ({ valid: true, violations: [] }),
  };
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_schema_invalid");
  assert.equal(audit.calls.length, 0);
  assert.ok(result.violations.some((violation) => violation.includes("byte size limit")));
}

{
  const guidance = comparisonPrompt.buildUserPrompt({
    ...payload,
    editorialContext: "Emphasize simplicity in framing.",
  });
  assert.match(guidance, /guidance only/);
  assert.match(guidance, /cannot introduce new factual claims/);
  const auditGuidance = buildContentAuditPrompt({
    content: { verdict: "text" },
    factsByPackage,
    metrics,
    requiredPaths: ["verdict"],
    editorialContext: "Emphasize simplicity.",
  });
  assert.doesNotMatch(auditGuidance.user, /missing_fact_reference/);
}

assert.equal(truncateBytes("abc", 2), "ab");
assert.equal(truncateBytes("界界", 3), "界");
assert.equal(truncateBytes("abcdef", 100), "abcdef");
assert.equal(truncateBytes("😀", 3), "");
assert.equal(truncateBytes("😀", 4), "😀");
assert.equal(truncateBytes("a😀b", 5), "a😀");
assert.equal(truncateBytes("a😀b", 6), "a😀b");
assert.equal(
  Buffer.byteLength(truncateBytes("a😀b", 5), "utf8") <= 5,
  true,
  "truncateBytes must never split a surrogate pair"
);

{
  const manyFacts: VerifiedPackageFact[] = [];
  for (let index = 0; index < 30; index++) {
    manyFacts.push({
      id: `fact-${index.toString(16).padStart(16, "0")}`,
      packageName: "pkg-a",
      claim: "界".repeat(500),
      spanIds: ["span-0001-aaaaaaaaaaaa"],
    });
  }
  const writer = writerAdapter([]);
  const audit = auditAdapter([]);
  const input = packageInput({ factsByPackageOverride: new Map([["pkg-a", manyFacts]]) });
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "prompt_block_exceeded");
  assert.equal(writer.calls.length, 0, "facts overflow must fail closed before any writer call");
  assert.equal(audit.calls.length, 0, "facts overflow must fail closed before any audit call");
  assert.ok(result.violations.some((violation) => violation.includes("facts block exceeds")));
}

{
  const writer = writerAdapter([]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    metrics: {
      a: {
        description: "界".repeat(500),
        topics: Array.from({ length: 60 }, (_, i) => "界".repeat(80) + i),
      },
    },
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "prompt_block_exceeded");
  assert.equal(writer.calls.length, 0, "metrics overflow must fail closed before any writer call");
  assert.ok(result.violations.some((violation) => violation.includes("metrics block exceeds")));
}

{
  const writer = writerAdapter([]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    editorialContext: "界".repeat(1500),
    write: writer,
    audit,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "prompt_block_exceeded");
  assert.equal(
    writer.calls.length,
    0,
    "editorial overflow must fail closed before any writer call"
  );
  assert.ok(result.violations.some((violation) => violation.includes("editorial context exceeds")));
}

{
  const overflowingFacts: Record<string, VerifiedPackageFact[]> = { "pkg-a": [] };
  for (let index = 0; index < 30; index++) {
    overflowingFacts["pkg-a"]!.push({
      id: `fact-${index.toString(16).padStart(16, "0")}`,
      packageName: "pkg-a",
      claim: "界".repeat(500),
      spanIds: ["span-0001-aaaaaaaaaaaa"],
    });
  }
  assert.throws(
    () =>
      comparisonPrompt.buildUserPrompt({
        ...payload,
        facts: overflowingFacts,
      }),
    /verified facts block exceeds/
  );
}

{
  const writer = writerAdapter([
    { ...packageOutput, factReferences: [{ path: "summary", factIds: [factA1.id] }] },
  ]);
  const audit = auditAdapter([]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_reference_invalid");
  assert.equal(persisted, 0, "missing required-path coverage must not persist");
  assert.equal(audit.calls.length, 0);
  assert.ok(
    result.violations.some((violation) =>
      violation.includes("must cover required public path whenToUse")
    )
  );
  assert.ok(
    result.violations.some((violation) =>
      violation.includes("must cover required public path whenNotToUse")
    )
  );
}

{
  const writer = writerAdapter([
    {
      ...packageOutput,
      factReferences: [...packageOutput.factReferences, { path: "overview", factIds: [factA1.id] }],
    },
  ]);
  const audit = auditAdapter([]);
  const input = packageInput();
  const result = await generateGroundedContent({ ...input, write: writer, audit });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_reference_invalid");
  assert.equal(audit.calls.length, 0);
  assert.ok(
    result.violations.some((violation) => violation.includes("cover unknown path overview"))
  );
}

{
  const longName = "c".repeat(190);
  const oversized = {
    verdict: "Verdict text.",
    criteria: { [longName]: { a: "x", b: "y", winner: "a" } },
    factReferences: [{ path: `criteria.${longName}.a`, factIds: [factA1.id] }],
  };
  assert.equal(
    factsFirstComparisonContentSchema.safeParse(oversized).success,
    false,
    "a 190-character criterion name must fail the content schema"
  );
  const shape = validateComparisonContentShape(oversized, { name: "pkg-a" }, { name: "pkg-b" });
  assert.ok(
    shape.violations.some((violation) => violation.includes("criterion name exceeds")),
    "the shape gate must report oversized criterion names"
  );
  const maxName = "c".repeat(180);
  const maxPath = `criteria.${maxName}.a`;
  assert.ok(maxPath.length <= 200, "max-length criterion names must keep paths within 200 chars");
  assert.equal(
    factsFirstComparisonContentSchema.safeParse({
      verdict: "Verdict text.",
      criteria: { [maxName]: { a: "x", b: "y", winner: "a" } },
      factReferences: [{ path: maxPath, factIds: [factA1.id] }],
    }).success,
    true
  );
}

assert.throws(
  () =>
    contentAuditResponseSchema.parse({
      assessments: [
        {
          path: "summary",
          supported: true,
          factIds: [],
          violationClass: "supported",
          explanation: "ok",
        },
      ],
    }),
  /at least one fact/,
  "a supported audit assessment without cited facts must be schema-invalid"
);
assert.equal(
  contentAuditResponseSchema.safeParse({
    assessments: [
      {
        path: "summary",
        supported: false,
        factIds: [],
        violationClass: "unsupported_technical_claim",
        explanation: "No support found.",
      },
    ],
  }).success,
  true,
  "unsupported assessments may cite no facts"
);

{
  const emptyEvidenceAudit = {
    assessments: [
      {
        path: "summary",
        supported: true,
        factIds: [],
        violationClass: "supported",
        explanation: "ok",
      },
      {
        path: "whenToUse",
        supported: true,
        factIds: [factA2.id],
        violationClass: "supported",
        explanation: "ok",
      },
      {
        path: "whenNotToUse",
        supported: true,
        factIds: [factA1.id],
        violationClass: "supported",
        explanation: "ok",
      },
    ],
  };
  const writer = writerAdapter([packageOutput, packageOutput]);
  const audit = auditAdapter([emptyEvidenceAudit, emptyEvidenceAudit]);
  let persisted = 0;
  const input = packageInput();
  const result = await generateGroundedContent({
    ...input,
    write: writer,
    audit,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "content_schema_invalid");
  assert.equal(result.role, "content_auditor");
  assert.equal(persisted, 0, "supported assessments without fact evidence must not persist");
}

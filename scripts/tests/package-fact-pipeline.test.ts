import assert from "node:assert/strict";
import { RoleCallError, type StructuredRoleCall } from "../lib/ai-model-policy";
import { buildStrictResponseFormat } from "../lib/ai-canary-openrouter";
import * as responseSchemas from "../lib/ai-response-schemas";
import { factExtractionResponseSchema } from "../lib/ai-response-schemas";
import type { SourceSpan } from "../lib/source-spans";
import { buildSourceSpans } from "../lib/source-spans";
import { verifiedPackageFactSchema } from "../lib/package-facts";
import { PromptBlockTooLargeError } from "../lib/prompts";
import {
  extractVerifiedPackageFacts,
  type FactExtractionAdapter,
  type FactExtractionInput,
  type FactExtractionResponse,
  type FactVerificationAdapter,
  type FactVerificationInput,
  type FactVerificationResponse,
  type VerifiedPackageFactSet,
} from "../lib/package-fact-pipeline";
import type { GroundingSource } from "../lib/package-grounding";

const source: GroundingSource = {
  packageName: "tool",
  kind: "npm_readme",
  text: [
    "# Tool",
    "",
    "Tool provides a deterministic developer workflow for creating, configuring, and running reusable tools across supported environments.",
    "",
    "## API",
    "",
    "- createTool() creates a configured tool instance for the current project.\n- close() releases the resources owned by that instance.",
    "",
    "## Lifecycle",
    "",
    "Instances can be reused across related operations and should be closed when the caller no longer needs their allocated resources.",
  ].join("\n"),
  hash: "source-hash",
};
const spans = buildSourceSpans(source);

const constrainFactCandidateValues = (
  responseSchemas as unknown as {
    constrainFactCandidateValues?: (
      schema: Record<string, unknown>,
      input: { packageName: string; spanIds: string[] }
    ) => Record<string, unknown>;
  }
).constrainFactCandidateValues;
assert.equal(typeof constrainFactCandidateValues, "function");
if (!constrainFactCandidateValues) throw new Error("unreachable");
const constrainedExtractionJsonSchema = constrainFactCandidateValues(
  buildStrictResponseFormat("fact_extraction_response", factExtractionResponseSchema).json_schema
    .schema,
  { packageName: source.packageName, spanIds: spans.map((span) => span.id) }
);
const candidateProperties = (
  constrainedExtractionJsonSchema as {
    properties: {
      candidates: {
        items: {
          properties: {
            packageName: { enum?: string[] };
            spanIds: { items: { enum?: string[] } };
          };
        };
      };
    };
  }
).properties.candidates.items.properties;
assert.deepEqual(candidateProperties.packageName.enum, [source.packageName]);
assert.deepEqual(
  candidateProperties.spanIds.items.enum,
  spans.map((span) => span.id)
);

function supportedAssessment(candidateId: string): FactVerificationResponse {
  return {
    assessments: [
      {
        candidateId,
        supported: true,
        reasonCode: "supported",
        explanation: "Supported by the referenced spans.",
      },
    ],
  };
}

function callFor<T>(response: T): StructuredRoleCall<T> {
  return {
    data: response,
    model: "test-model",
    responseModel: "test-model",
    usage: { promptTokens: 10, completionTokens: 5, cost: 0.001 },
    finishReason: "stop",
  };
}

function extractionAdapter(
  responses: Array<FactExtractionResponse | Error>
): FactExtractionAdapter & { calls: FactExtractionInput[] } {
  let index = 0;
  const calls: FactExtractionInput[] = [];
  return {
    calls,
    async extract(input) {
      calls.push(input);
      const response = responses[Math.min(index++, responses.length - 1)];
      if (response instanceof Error) throw response;
      return { response, call: callFor(response) };
    },
  };
}

function verificationAdapter(
  responses: Array<FactVerificationResponse | Error>
): FactVerificationAdapter & { calls: FactVerificationInput[] } {
  let index = 0;
  const calls: FactVerificationInput[] = [];
  return {
    calls,
    async verify(input) {
      calls.push(input);
      const response = responses[Math.min(index++, responses.length - 1)];
      if (response instanceof Error) throw response;
      return { response, call: callFor(response) };
    },
  };
}

{
  const candidate = {
    packageName: "tool",
    claim: "Tool is built around two public entry points.",
    spanIds: [spans[3]!.id],
  };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([supportedAssessment("candidate-001")]);
  const persisted: VerifiedPackageFactSet[] = [];
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
    persist: (value) => {
      persisted.push(value);
    },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0]?.packageName, "tool");
  assert.equal(persisted[0]?.packageVersion, "1.0.0");
  assert.equal(persisted[0]?.sourceHash, "source-hash");
  assert.equal(persisted[0]?.facts.length, 1);
  assert.match(persisted[0]!.facts[0]!.id, /^fact-[a-f0-9]{16}$/u);
  assert.deepEqual(persisted[0]!.facts[0]!.spanIds, candidate.spanIds);
  assert.deepEqual(result.usage, { calls: 2, tokens: 30, cost: 0.002, corrections: 0 });

  const again = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(again.ok, true);
  if (again.ok) {
    assert.equal(again.value.facts[0]!.id, persisted[0]!.facts[0]!.id);
  }
}

{
  const extract = extractionAdapter([
    { candidates: [{ packageName: "other", claim: "Claim", spanIds: [spans[1]!.id] }] },
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_schema_invalid");
  assert.equal(verify.calls.length, 0);
}

for (const badSpanIds of [["span-9999-deadbeefdead"], [spans[1]!.id, spans[1]!.id]]) {
  const extract = extractionAdapter([
    { candidates: [{ packageName: "tool", claim: "Claim", spanIds: badSpanIds }] },
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "invalid_span_reference");
  assert.equal(verify.calls.length, 0);
}

{
  const first = { packageName: "tool", claim: "First claim.", spanIds: [spans[1]!.id] };
  const second = { packageName: "tool", claim: "Second claim.", spanIds: [spans[3]!.id] };
  const extract = extractionAdapter([{ candidates: [first, second] }]);
  const verify = verificationAdapter([
    supportedAssessment("candidate-001"),
    supportedAssessment("candidate-002"),
  ]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, true);
  assert.equal(verify.calls.length, 2);
  assert.deepEqual(verify.calls[0]!.spans, [spans[1]!]);
  assert.deepEqual(verify.calls[1]!.spans, [spans[3]!]);
  assert.equal(verify.calls[0]!.candidate.claim, "First claim.");
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([
    {
      assessments: [
        supportedAssessment("candidate-001").assessments[0]!,
        supportedAssessment("candidate-001").assessments[0]!,
      ],
    },
  ]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_verification_incomplete");
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([
    {
      assessments: [
        {
          candidateId: "candidate-002",
          supported: true,
          reasonCode: "supported",
          explanation: "Unknown candidate.",
        },
      ],
    },
  ]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_verification_incomplete");
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([
    {
      assessments: [
        {
          candidateId: "candidate-001",
          supported: true,
          reasonCode: "supported" as const,
          explanation: "Supported.",
          evidence: "literal quote",
        },
      ],
    } as unknown as FactVerificationResponse,
  ]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_schema_invalid");
}

{
  const unsupported: FactVerificationResponse = {
    assessments: [
      {
        candidateId: "candidate-001",
        supported: false,
        reasonCode: "contradicted",
        explanation: "Source says otherwise.",
      },
    ],
  };
  const correctedCandidate = {
    packageName: "tool",
    claim: "Corrected claim.",
    spanIds: [spans[1]!.id],
  };
  const extract = extractionAdapter([
    { candidates: [{ packageName: "tool", claim: "Original claim.", spanIds: [spans[1]!.id] }] },
    { candidates: [correctedCandidate] },
  ]);
  const verify = verificationAdapter([unsupported, supportedAssessment("candidate-001")]);
  let persisted = 0;
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, true);
  assert.equal(extract.calls.length, 2);
  assert.deepEqual(extract.calls[1]!.correction?.violations, [
    "candidate-001 unsupported (contradicted): Source says otherwise.",
  ]);
  assert.equal(verify.calls.length, 2);
  assert.equal(persisted, 1);
}

{
  const unsupported: FactVerificationResponse = {
    assessments: [
      {
        candidateId: "candidate-001",
        supported: false,
        reasonCode: "insufficient",
        explanation: "Not enough source coverage.",
      },
    ],
  };
  const extract = extractionAdapter([
    { candidates: [{ packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] }] },
    { candidates: [{ packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] }] },
  ]);
  const verify = verificationAdapter([unsupported, unsupported]);
  let persisted = 0;
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_unsupported");
  assert.equal(persisted, 0);
  assert.equal(result.usage.corrections, 1);
}

{
  const extract = extractionAdapter([
    new RoleCallError("schema_invalid", 0.001, "test-model", {
      promptTokens: 10,
      completionTokens: 5,
    }),
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_schema_invalid");
  assert.deepEqual(result.usage, { calls: 1, tokens: 15, cost: 0.001, corrections: 0 });
}

{
  const extract = extractionAdapter([
    new PromptBlockTooLargeError("editorial context exceeds 2000 bytes"),
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "prompt_block_exceeded");
  assert.deepEqual(
    result.usage,
    { calls: 0, tokens: 0, cost: 0, corrections: 0 },
    "a prompt block overflow precedes any model call and must not count one"
  );
  assert.ok(
    result.violations.some((violation) => violation.includes("editorial context exceeds")),
    "the overflow message must surface as a violation"
  );
}

{
  const extract = extractionAdapter([new RoleCallError("transport_error", 0, null, null)]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_transport_error");
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([new RoleCallError("transport_error", 0, null, null)]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_transport_error");
  assert.equal(result.usage.calls, 2);
  assert.equal(result.usage.cost, 0.001);
}

{
  const extract = extractionAdapter([
    { candidates: [{ packageName: "tool", claim: "", spanIds: [spans[1]!.id] }] },
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_schema_invalid");
  assert.equal(result.usage.cost, 0.001);
}

{
  const extract = extractionAdapter([]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source: { ...source, text: "   " },
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "missing_grounding");
  assert.equal(extract.calls.length, 0);
  assert.equal(verify.calls.length, 0);
}

{
  const extract = extractionAdapter([]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source: { ...source, text: "Package moved." },
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "missing_grounding");
  assert.deepEqual(result.violations, ["Grounding source is insufficient"]);
  assert.equal(extract.calls.length, 0);
  assert.equal(verify.calls.length, 0);
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([supportedAssessment("candidate-001")]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    editorialContext: "Editorial guidance.",
    extract,
    verify,
  });
  assert.equal(result.ok, true);
  assert.equal(extract.calls[0]!.editorialContext, "Editorial guidance.");
}

verifiedPackageFactSchema;

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([
    {
      assessments: [
        {
          candidateId: "candidate-001",
          supported: true,
          reasonCode: "wrong_package",
          explanation: "Claim belongs elsewhere.",
        },
      ],
    },
  ]);
  let persisted = 0;
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
    persist: () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_schema_invalid");
  assert.equal(persisted, 0);
}

{
  // A budget reservation failure must map to fact_budget_exceeded.
  const extract = extractionAdapter([new RoleCallError("budget_exceeded", 0.02, null, null)]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_budget_exceeded");
  assert.equal(result.usage.cost, 0.02);
}

{
  const extract = extractionAdapter([
    { candidates: [{ packageName: "other", claim: "Claim", spanIds: [spans[1]!.id] }] },
  ]);
  const verify = verificationAdapter([]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.role, "fact_extractor");
  assert.equal(result.item, "tool");
  assert.equal(result.model, "test-model");
  assert.ok(Array.isArray(result.violations));
}

{
  const candidate = { packageName: "tool", claim: "Claim.", spanIds: [spans[1]!.id] };
  const extract = extractionAdapter([{ candidates: [candidate] }]);
  const verify = verificationAdapter([
    new RoleCallError("transport_error", 0, null, null, "openai/gpt-5.6-luna"),
  ]);
  const result = await extractVerifiedPackageFacts({
    packageName: "tool",
    packageVersion: "1.0.0",
    source,
    extract,
    verify,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("unreachable");
  assert.equal(result.code, "fact_transport_error");
  assert.equal(result.model, "openai/gpt-5.6-luna");
  assert.equal(result.role, "fact_verifier");
}

import { RoleCallError, type StructuredRoleCall } from "./ai-model-policy";
import {
  factExtractionResponseSchema,
  factVerificationResponseSchema,
  type FactExtractionResponse,
  type FactVerificationResponse,
} from "./ai-response-schemas";

export type { FactExtractionResponse, FactVerificationResponse } from "./ai-response-schemas";
import {
  buildFactId,
  verifiedPackageFactSchema,
  type FactCandidate,
  type VerifiedPackageFact,
} from "./package-facts";
import { isGroundingTextSufficient } from "./grounding-collection";
import type { GroundingSource } from "./package-grounding";
import { buildSourceSpans, resolveSourceSpans, type SourceSpan } from "./source-spans";
import { PromptBlockTooLargeError } from "./prompts";

export type FactFailureCode =
  | "missing_grounding"
  | "stale_grounding"
  | "invalid_span_reference"
  | "fact_schema_invalid"
  | "fact_verification_incomplete"
  | "fact_unsupported"
  | "fact_budget_exceeded"
  | "prompt_block_exceeded"
  | "fact_transport_error";

export type FactCandidateWithId = FactCandidate & { candidateId: string };

export interface FactExtractionInput {
  packageName: string;
  packageVersion: string;
  spans: SourceSpan[];
  editorialContext?: string;
  correction?: { violations: string[] };
}

export interface FactVerificationInput {
  candidateId: string;
  candidate: FactCandidate;
  spans: SourceSpan[];
}

export interface FactExtractionAdapter {
  extract(input: FactExtractionInput): Promise<{
    response: FactExtractionResponse;
    call: StructuredRoleCall<FactExtractionResponse>;
  }>;
}

export interface FactVerificationAdapter {
  verify(input: FactVerificationInput): Promise<{
    response: FactVerificationResponse;
    call: StructuredRoleCall<FactVerificationResponse>;
  }>;
}

export interface VerifiedPackageFactSet {
  packageName: string;
  packageVersion: string;
  sourceHash: string;
  facts: VerifiedPackageFact[];
}

export interface PackageFactUsage {
  calls: number;
  tokens: number;
  cost: number;
  corrections: number;
}

export interface FactFailureDetail {
  role: string;
  model: string | null;
  item: string;
  violations: string[];
}

export type PackageFactPipelineResult =
  | {
      ok: true;
      value: VerifiedPackageFactSet;
      usage: PackageFactUsage;
    }
  | {
      ok: false;
      code: FactFailureCode;
      usage: PackageFactUsage;
      role: string;
      model: string | null;
      item: string;
      violations: string[];
    };

export interface ExtractVerifiedPackageFactsInput {
  packageName: string;
  packageVersion: string;
  source: GroundingSource;
  editorialContext?: string;
  extract: FactExtractionAdapter;
  verify: FactVerificationAdapter;
  persist?: (result: VerifiedPackageFactSet) => Promise<void> | void;
}

function failureCodeForCallError(error: unknown): FactFailureCode {
  if (error instanceof PromptBlockTooLargeError) {
    return "prompt_block_exceeded";
  }
  if (error instanceof RoleCallError && error.code === "schema_invalid") {
    return "fact_schema_invalid";
  }
  if (error instanceof RoleCallError && error.code === "budget_exceeded") {
    return "fact_budget_exceeded";
  }
  return "fact_transport_error";
}

function failureViolations(error: unknown): string[] {
  return error instanceof PromptBlockTooLargeError ? [error.message] : [];
}

function candidateIdForIndex(index: number): string {
  return `candidate-${(index + 1).toString().padStart(3, "0")}`;
}

export async function extractVerifiedPackageFacts(
  input: ExtractVerifiedPackageFactsInput
): Promise<PackageFactPipelineResult> {
  const usage: PackageFactUsage = { calls: 0, tokens: 0, cost: 0, corrections: 0 };
  let lastModel: string | null = null;

  const addCall = (call: StructuredRoleCall<unknown>): void => {
    usage.calls += 1;
    usage.tokens += call.usage.promptTokens + call.usage.completionTokens;
    usage.cost += call.usage.cost;
    lastModel = call.model;
  };

  const fail = (
    code: FactFailureCode,
    role: string,
    violations: string[] = []
  ): PackageFactPipelineResult => ({
    ok: false,
    code,
    usage,
    role,
    model: lastModel,
    item: input.packageName,
    violations: violations.slice(0, 10),
  });

  const addFailedCall = (error: unknown): void => {
    if (error instanceof PromptBlockTooLargeError) return;
    usage.calls += 1;
    if (error instanceof RoleCallError) {
      usage.tokens += (error.usage?.promptTokens ?? 0) + (error.usage?.completionTokens ?? 0);
      usage.cost += error.cost;
      if (error.requestedModel) lastModel = error.requestedModel;
    }
  };

  if (
    input.source.kind === "editorial_context" ||
    !isGroundingTextSufficient({
      packageName: input.packageName,
      version: input.packageVersion,
      sourceKind: input.source.kind,
      text: input.source.text,
    })
  ) {
    return fail("missing_grounding", "local", ["Grounding source is insufficient"]);
  }
  const spans = buildSourceSpans(input.source);

  let correction: { violations: string[] } | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    let extractionResponse: FactExtractionResponse;
    try {
      const extracted = await input.extract.extract({
        packageName: input.packageName,
        packageVersion: input.packageVersion,
        spans,
        editorialContext: input.editorialContext,
        correction,
      });
      extractionResponse = extracted.response;
      addCall(extracted.call);
    } catch (error) {
      addFailedCall(error);
      return fail(failureCodeForCallError(error), "fact_extractor", failureViolations(error));
    }

    const parsedExtraction = factExtractionResponseSchema.safeParse(extractionResponse);
    if (!parsedExtraction.success) {
      return fail("fact_schema_invalid", "fact_extractor", [
        "Extraction response schema is invalid",
      ]);
    }

    const candidates: FactCandidateWithId[] = [];
    for (const [index, candidate] of parsedExtraction.data.candidates.entries()) {
      if (candidate.packageName !== input.packageName) {
        return fail("fact_schema_invalid", "fact_extractor", [
          "Candidate package does not match the grounding source",
        ]);
      }
      const resolved = resolveSourceSpans(spans, candidate.spanIds);
      if (!resolved.valid) {
        return fail("invalid_span_reference", "fact_extractor", [
          "Candidate references unknown span identifiers",
        ]);
      }
      candidates.push({ ...candidate, candidateId: candidateIdForIndex(index) });
    }

    const unsupported: string[] = [];
    for (const candidate of candidates) {
      const resolved = resolveSourceSpans(spans, candidate.spanIds);
      if (!resolved.valid) {
        return fail("invalid_span_reference", "fact_extractor", [
          "Candidate references unknown span identifiers",
        ]);
      }

      let verificationResponse: FactVerificationResponse;
      try {
        const verified = await input.verify.verify({
          candidateId: candidate.candidateId,
          candidate,
          spans: resolved.spans,
        });
        verificationResponse = verified.response;
        addCall(verified.call);
      } catch (error) {
        addFailedCall(error);
        return fail(failureCodeForCallError(error), "fact_verifier", failureViolations(error));
      }

      const parsedVerification = factVerificationResponseSchema.safeParse(verificationResponse);
      if (!parsedVerification.success) {
        return fail("fact_schema_invalid", "fact_verifier", [
          "Verification response schema is invalid",
        ]);
      }
      const assessments = parsedVerification.data.assessments;
      if (assessments.length !== 1 || assessments[0]?.candidateId !== candidate.candidateId) {
        return fail("fact_verification_incomplete", "fact_verifier", [
          "Verifier did not return exactly one assessment for the candidate",
        ]);
      }
      const assessment = assessments[0]!;
      if (!assessment.supported) {
        unsupported.push(
          `${candidate.candidateId} unsupported (${assessment.reasonCode}): ${assessment.explanation}`
        );
      }
    }

    if (unsupported.length === 0) {
      const facts = candidates.map((candidate) =>
        verifiedPackageFactSchema.parse({
          id: buildFactId(candidate.claim, candidate.spanIds),
          packageName: candidate.packageName,
          claim: candidate.claim,
          spanIds: candidate.spanIds,
        })
      );
      const value: VerifiedPackageFactSet = {
        packageName: input.packageName,
        packageVersion: input.packageVersion,
        sourceHash: input.source.hash,
        facts,
      };
      await input.persist?.(value);
      return { ok: true, value, usage };
    }

    if (attempt === 0) {
      usage.corrections += 1;
      correction = { violations: unsupported };
      continue;
    }
    return fail("fact_unsupported", "fact_verifier", [
      "Candidates remained unsupported after one correction",
    ]);
  }

  return fail("fact_unsupported", "fact_verifier", [
    "Candidates remained unsupported after one correction",
  ]);
}

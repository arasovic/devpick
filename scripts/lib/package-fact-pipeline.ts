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
import type { GroundingSource } from "./package-grounding";
import { buildSourceSpans, resolveSourceSpans, type SourceSpan } from "./source-spans";

export type FactFailureCode =
  | "missing_grounding"
  | "stale_grounding"
  | "invalid_span_reference"
  | "fact_schema_invalid"
  | "fact_verification_incomplete"
  | "fact_unsupported"
  | "fact_budget_exceeded"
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
  if (error instanceof RoleCallError && error.code === "schema_invalid") {
    return "fact_schema_invalid";
  }
  if (error instanceof RoleCallError && error.code === "budget_exceeded") {
    return "fact_budget_exceeded";
  }
  return "fact_transport_error";
}

function candidateIdForIndex(index: number): string {
  return `candidate-${(index + 1).toString().padStart(3, "0")}`;
}

export async function extractVerifiedPackageFacts(
  input: ExtractVerifiedPackageFactsInput
): Promise<PackageFactPipelineResult> {
  const usage: PackageFactUsage = { calls: 0, tokens: 0, cost: 0, corrections: 0 };

  const addCall = (call: StructuredRoleCall<unknown>): void => {
    usage.calls += 1;
    usage.tokens += call.usage.promptTokens + call.usage.completionTokens;
    usage.cost += call.usage.cost;
  };

  const addFailedCall = (error: unknown): void => {
    usage.calls += 1;
    if (error instanceof RoleCallError) {
      usage.tokens += (error.usage?.promptTokens ?? 0) + (error.usage?.completionTokens ?? 0);
      usage.cost += error.cost;
    }
  };

  const spans = buildSourceSpans(input.source);
  if (spans.length === 0) {
    return { ok: false, code: "missing_grounding", usage };
  }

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
      return { ok: false, code: failureCodeForCallError(error), usage };
    }

    const parsedExtraction = factExtractionResponseSchema.safeParse(extractionResponse);
    if (!parsedExtraction.success) {
      return { ok: false, code: "fact_schema_invalid", usage };
    }

    const candidates: FactCandidateWithId[] = [];
    for (const [index, candidate] of parsedExtraction.data.candidates.entries()) {
      if (candidate.packageName !== input.packageName) {
        return { ok: false, code: "fact_schema_invalid", usage };
      }
      const resolved = resolveSourceSpans(spans, candidate.spanIds);
      if (!resolved.valid) {
        return { ok: false, code: "invalid_span_reference", usage };
      }
      candidates.push({ ...candidate, candidateId: candidateIdForIndex(index) });
    }

    const unsupported: string[] = [];
    for (const candidate of candidates) {
      const resolved = resolveSourceSpans(spans, candidate.spanIds);
      if (!resolved.valid) {
        return { ok: false, code: "invalid_span_reference", usage };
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
        return { ok: false, code: failureCodeForCallError(error), usage };
      }

      const parsedVerification = factVerificationResponseSchema.safeParse(verificationResponse);
      if (!parsedVerification.success) {
        return { ok: false, code: "fact_schema_invalid", usage };
      }
      const assessments = parsedVerification.data.assessments;
      if (assessments.length !== 1 || assessments[0]?.candidateId !== candidate.candidateId) {
        return { ok: false, code: "fact_verification_incomplete", usage };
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
    return { ok: false, code: "fact_unsupported", usage };
  }

  return { ok: false, code: "fact_unsupported", usage };
}

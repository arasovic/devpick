import { createHash } from "node:crypto";
import { z } from "zod";
import { buildPackageFingerprint, normalizeEvidenceText } from "./package-grounding";
import { SPAN_ALGORITHM_VERSION } from "./source-spans";

export const FACT_SCHEMA_VERSION = "v1";
export const FACT_EXTRACTION_PROMPT_VERSION = "v1";
export const FACT_VERIFICATION_PROMPT_VERSION = "v1";

export const factCandidateSchema = z
  .object({
    packageName: z.string().min(1),
    claim: z.string().min(1).max(500),
    spanIds: z
      .array(z.string().regex(/^span-\d{4}-[a-f0-9]{12}$/u))
      .min(1)
      .max(4),
  })
  .strict();

export const verifiedPackageFactSchema = factCandidateSchema
  .extend({
    id: z.string().regex(/^fact-[a-f0-9]{16}$/u),
  })
  .strict();

export type FactCandidate = z.infer<typeof factCandidateSchema>;
export type VerifiedPackageFact = z.infer<typeof verifiedPackageFactSchema>;

export interface PackageFactsFreshnessFields {
  packageVersion: string;
  groundingFingerprint: string;
  sourceHash: string;
  spanAlgorithmVersion: string;
  factSchemaVersion: string;
  extractionModel: string;
  extractionPromptVersion: string;
  verificationModel: string;
  verificationPromptVersion: string;
}

export interface PackageFactsFreshnessInput {
  stored: PackageFactsFreshnessFields;
  expected: PackageFactsFreshnessFields;
}

export function buildFactId(claim: string, spanIds: string[]): string {
  const uniqueSortedSpanIds = [...new Set(spanIds)].sort();
  if (uniqueSortedSpanIds.length !== spanIds.length) {
    throw new Error("Duplicate span identifiers are not allowed in a fact");
  }
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        "fact",
        normalizeEvidenceText(claim),
        uniqueSortedSpanIds,
      ])
    )
    .digest("hex");
  return `fact-${digest.slice(0, 16)}`;
}

export function buildPackageFactsFingerprint(input: {
  sourceHash: string;
  editorialHash: string;
  spanAlgorithmVersion: string;
  factSchemaVersion: string;
  extractionPromptVersion: string;
  extractionModel: string;
  verificationPromptVersion: string;
  verificationModel: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "package-facts-v1",
        input.sourceHash,
        input.editorialHash,
        input.spanAlgorithmVersion,
        input.factSchemaVersion,
        input.extractionPromptVersion,
        input.extractionModel,
        input.verificationPromptVersion,
        input.verificationModel,
      ])
    )
    .digest("hex");
}

export interface ExpectedPackageFactsInput {
  packageVersion: string;
  sourceHash: string;
  latestVersion: string | null;
  editorialHash: string;
  extractionModel: string;
  verificationModel: string;
  spanAlgorithmVersion?: string;
  factSchemaVersion?: string;
  extractionPromptVersion?: string;
  verificationPromptVersion?: string;
}

export function buildExpectedPackageFactsFields(
  input: ExpectedPackageFactsInput
): PackageFactsFreshnessFields | null {
  if (!input.latestVersion || input.packageVersion !== input.latestVersion) {
    return null;
  }
  return {
    packageVersion: input.packageVersion,
    groundingFingerprint: buildPackageFingerprint(input.sourceHash, input.editorialHash),
    sourceHash: input.sourceHash,
    spanAlgorithmVersion: input.spanAlgorithmVersion ?? SPAN_ALGORITHM_VERSION,
    factSchemaVersion: input.factSchemaVersion ?? FACT_SCHEMA_VERSION,
    extractionModel: input.extractionModel,
    extractionPromptVersion: input.extractionPromptVersion ?? FACT_EXTRACTION_PROMPT_VERSION,
    verificationModel: input.verificationModel,
    verificationPromptVersion: input.verificationPromptVersion ?? FACT_VERIFICATION_PROMPT_VERSION,
  };
}

export function isPackageFactsCurrent(input: PackageFactsFreshnessInput): boolean {
  const stored = input.stored;
  const expected = input.expected;
  return (
    stored.packageVersion === expected.packageVersion &&
    stored.groundingFingerprint === expected.groundingFingerprint &&
    stored.sourceHash === expected.sourceHash &&
    stored.spanAlgorithmVersion === expected.spanAlgorithmVersion &&
    stored.factSchemaVersion === expected.factSchemaVersion &&
    stored.extractionModel === expected.extractionModel &&
    stored.extractionPromptVersion === expected.extractionPromptVersion &&
    stored.verificationModel === expected.verificationModel &&
    stored.verificationPromptVersion === expected.verificationPromptVersion
  );
}

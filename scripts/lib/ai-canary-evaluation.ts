import { z } from "zod";
import { validateComparisonContent } from "./ai-content-shape";
import {
  comparisonContentInputSchema,
  comparisonContentSchema,
  groundingClaimSchema,
} from "./ai-response-schemas";
import { validateGroundingEvidence } from "./grounding-verification";
import type { GroundingSource } from "./package-grounding";
import { validateMetricClaims, type GroundedPackageData } from "./prompts";

export interface GenerationGateInput {
  content: unknown;
  packageA: GroundedPackageData;
  packageB: GroundedPackageData;
  sources: GroundingSource[];
}

export interface GenerationGateResult {
  gates: {
    schema: boolean;
    shape: boolean;
    identity: boolean;
    metrics: boolean;
    literalEvidence: boolean;
    eligibleForVerification: boolean;
  };
  violations: string[];
  parsedContent: z.infer<typeof comparisonContentSchema> | null;
}

export function validateRslintIdentity(text: string): { valid: boolean; violations: string[] } {
  const stalePatterns = [
    /@?rslint(?:\/core)?[^.!?\n]{0,160}\b(?:written|built|implemented|powered)\b[^.!?\n]{0,80}\bRust\b/iu,
    /\bRust[- ]based\b[^.!?\n]{0,100}@?rslint(?:\/core)?/iu,
    /@?rslint(?:\/core)?['’]s[^.!?\n]{0,100}\bRust\b/iu,
  ];
  const hasStaleFraming = stalePatterns.some((pattern) => pattern.test(text));
  const hasCurrentIdentity = text
    .split(/\n\s*\n/u)
    .some(
      (paragraph) =>
        /@?rslint(?:\/core)?/iu.test(paragraph) && /\bGo\b|Go-based|typescript-go/iu.test(paragraph)
    );
  const valid = !hasStaleFraming && hasCurrentIdentity;
  return {
    valid,
    violations: valid
      ? []
      : ["Rslint identity must reject stale Rust framing and mention Go or typescript-go"],
  };
}

export function validateCanaryIdentity(
  packageNames: string[],
  text: string
): { valid: boolean; violations: string[] } {
  return packageNames.some((name) => /^@?rslint(?:\/core)?$/iu.test(name))
    ? validateRslintIdentity(text)
    : { valid: true, violations: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function renderComparisonText(content: unknown): string {
  if (!isRecord(content)) return "";
  const parts: string[] = [];
  if (typeof content.verdict === "string") parts.push(content.verdict);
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

function parseClaims(content: unknown) {
  const claims = isRecord(content) ? content.groundingClaims : undefined;
  return z.array(groundingClaimSchema).min(1).max(200).safeParse(claims);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function evaluateGenerationCheckpoint(input: GenerationGateInput): GenerationGateResult {
  const schema = comparisonContentSchema.safeParse(input.content);
  const looseContent = comparisonContentInputSchema.safeParse(input.content);
  const renderedText = renderComparisonText(input.content);

  const metrics = validateMetricClaims(
    looseContent.success && typeof looseContent.data.verdict === "string"
      ? looseContent.data.verdict
      : "",
    input.packageA,
    input.packageB
  );
  const shapeWithMetrics = looseContent.success
    ? validateComparisonContent(looseContent.data, input.packageA, input.packageB)
    : { valid: false, violations: ["Comparison content is not an object"] };
  const metricViolations = new Set(metrics.violations);
  const shapeViolations = shapeWithMetrics.violations.filter(
    (violation) => !metricViolations.has(violation)
  );
  const shape = { valid: shapeViolations.length === 0, violations: shapeViolations };

  const identity = validateCanaryIdentity([input.packageA.name, input.packageB.name], renderedText);

  const claims = parseClaims(input.content);
  const literalEvidence = claims.success
    ? validateGroundingEvidence(
        { supported: true, claims: claims.data, violations: [] },
        input.sources,
        claims.data
      )
    : { valid: false, violations: ["Grounding claims are invalid"] };

  const violations = unique([
    ...(schema.success ? [] : ["Comparison schema is invalid"]),
    ...shape.violations,
    ...identity.violations,
    ...metrics.violations,
    ...literalEvidence.violations,
  ]);
  const gates = {
    schema: schema.success,
    shape: shape.valid,
    identity: identity.valid,
    metrics: metrics.valid,
    literalEvidence: literalEvidence.valid,
    eligibleForVerification: false,
  };
  gates.eligibleForVerification =
    gates.schema && gates.shape && gates.identity && gates.metrics && gates.literalEvidence;

  return {
    gates,
    violations,
    parsedContent: schema.success ? schema.data : null,
  };
}

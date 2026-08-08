import { z } from "zod";
import { groundingClaimSchema, groundingVerificationSchema } from "./ai-response-schemas";
import { validateRslintIdentity } from "./ai-canary-evaluation";
import {
  buildGroundingVerificationPrompt,
  validateGroundingEvidence,
} from "./grounding-verification";
import { hashGroundingText, normalizeEvidenceText } from "./package-grounding";

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);

const verifierSourceSchema = z
  .object({
    packageName: z.string().trim().min(1).max(255),
    kind: z.enum(["npm_readme", "github_readme"]),
    text: z.string().trim().min(1).max(24_000),
    hash: sha256Schema,
  })
  .strict()
  .superRefine((source, context) => {
    if (hashGroundingText(source.text) !== source.hash) {
      context.addIssue({ code: "custom", path: ["hash"], message: "Source hash mismatch" });
    }
  });

export const verifierCaseSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u),
    provenance: z
      .object({
        runId: z.string().trim().min(1).max(100),
        generatorModel: z.string().trim().min(1).max(255),
      })
      .strict(),
    sources: z.array(verifierSourceSchema).min(1).max(4),
    claims: z.array(groundingClaimSchema).min(1).max(4),
    expected: z
      .object({
        supported: z.boolean(),
        evidenceValid: z.boolean(),
        identityValid: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const verifierCorpusSchema = z
  .object({
    schemaVersion: z.literal(1),
    cases: z.array(verifierCaseSchema).min(1).max(20),
  })
  .strict()
  .superRefine((corpus, context) => {
    const ids = new Set<string>();
    corpus.cases.forEach((testCase, index) => {
      if (ids.has(testCase.id)) {
        context.addIssue({
          code: "custom",
          path: ["cases", index, "id"],
          message: "Verifier case IDs must be unique",
        });
      }
      ids.add(testCase.id);
    });
  });

export type VerifierCase = z.infer<typeof verifierCaseSchema>;

export interface VerifierOptions {
  approved: boolean;
  maxCost: number | null;
  models: string[] | null;
  cases: string[] | null;
}

export interface VerifierPrice {
  prompt: number;
  completion: number;
}

export function parseVerifierOptions(args: string[]): VerifierOptions {
  let approved = false;
  let maxCost: number | null = null;
  let models: string[] | null = null;
  let cases: string[] | null = null;
  for (const arg of args) {
    if (arg === "--yes") {
      approved = true;
      continue;
    }
    if (arg.startsWith("--max-cost=")) {
      maxCost = Number(arg.slice("--max-cost=".length));
      if (!Number.isFinite(maxCost) || maxCost <= 0) {
        throw new Error("--max-cost must be a positive number");
      }
      if (maxCost > 0.5) throw new Error("--max-cost exceeds the $0.50 safety maximum");
      continue;
    }
    if (arg.startsWith("--models=")) {
      models = arg
        .slice("--models=".length)
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (models.length === 0) throw new Error("--models requires at least one model");
      continue;
    }
    if (arg.startsWith("--cases=")) {
      cases = arg
        .slice("--cases=".length)
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (cases.length === 0) throw new Error("--cases requires at least one case");
      continue;
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  if (approved && maxCost === null) throw new Error("--yes requires --max-cost");
  if (!approved && maxCost !== null) throw new Error("--max-cost requires --yes");
  return { approved, maxCost, models, cases };
}

export function buildVerifierPrompt(testCaseInput: VerifierCase) {
  const testCase = verifierCaseSchema.parse(testCaseInput);
  return buildGroundingVerificationPrompt(
    { caseId: testCase.id, claims: testCase.claims },
    testCase.claims,
    testCase.sources
  );
}

export function estimateInputTokens(system: string, user: string): number {
  return Math.ceil((system.length + user.length) / 3);
}

export function estimateVerifierRunCost(
  testCases: VerifierCase[],
  prices: VerifierPrice[]
): { calls: number; maximumCost: number } {
  const maximumCost = prices.reduce(
    (total, price) =>
      total +
      testCases.reduce((caseTotal, testCase) => {
        const prompt = buildVerifierPrompt(testCase);
        return (
          caseTotal +
          estimateInputTokens(prompt.system, prompt.user) * price.prompt +
          prompt.maxTokens * price.completion
        );
      }, 0),
    0
  );
  return { calls: testCases.length * prices.length, maximumCost };
}

export interface VerifierEvaluation {
  passed: boolean;
  schemaValid: boolean;
  claimCoverageValid: boolean;
  verdictMatches: boolean;
  deterministicEvidenceValid: boolean | null;
  identityValid: boolean | null;
  violations: string[];
}

function claimKey(claim: z.infer<typeof groundingClaimSchema>): string {
  return JSON.stringify([
    normalizeEvidenceText(claim.packageName),
    normalizeEvidenceText(claim.claim),
  ]);
}

function evaluateIdentity(testCase: VerifierCase): boolean {
  const identityClaims = testCase.claims.filter(
    (claim) =>
      /^@?rslint(?:\/core)?$/iu.test(claim.packageName) &&
      /\b(?:Rust|Go|typescript-go|written|built|implemented|powered)\b/iu.test(claim.claim)
  );
  if (identityClaims.length === 0) return true;
  return validateRslintIdentity(identityClaims.map((claim) => claim.claim).join("\n\n")).valid;
}

function failed(violations: string[]): VerifierEvaluation {
  return {
    passed: false,
    schemaValid: false,
    claimCoverageValid: false,
    verdictMatches: false,
    deterministicEvidenceValid: null,
    identityValid: null,
    violations,
  };
}

export function evaluateVerifierResponse(
  testCaseInput: VerifierCase,
  rawResponse: string
): VerifierEvaluation {
  const testCase = verifierCaseSchema.parse(testCaseInput);
  if (!rawResponse.trim()) return failed(["Verifier returned an empty response"]);

  let rawValue: unknown;
  try {
    rawValue = JSON.parse(rawResponse);
  } catch {
    return failed(["Verifier response is not valid JSON"]);
  }

  const parsed = groundingVerificationSchema.safeParse(rawValue);
  if (!parsed.success) {
    return failed(parsed.error.issues.map((issue) => issue.message));
  }

  const expectedClaimKeys = new Set(testCase.claims.map(claimKey));
  const returnedClaimKeys = new Set(parsed.data.claims.map(claimKey));
  const claimCoverageValid =
    expectedClaimKeys.size === returnedClaimKeys.size &&
    [...expectedClaimKeys].every((key) => returnedClaimKeys.has(key));
  const deterministicEvidence = validateGroundingEvidence(
    { supported: true, claims: parsed.data.claims, violations: [] },
    testCase.sources,
    testCase.claims
  );
  const identityValid = evaluateIdentity(testCase);
  const verdictMatches = parsed.data.supported === testCase.expected.supported;
  const evidenceMatches = deterministicEvidence.valid === testCase.expected.evidenceValid;
  const identityMatches = identityValid === testCase.expected.identityValid;
  const violations = [
    ...(claimCoverageValid
      ? []
      : ["Verifier response does not cover every expected claim exactly once"]),
    ...(verdictMatches ? [] : ["Verifier verdict does not match the expected verdict"]),
    ...(evidenceMatches ? [] : ["Deterministic evidence result does not match the fixture"]),
    ...(identityMatches ? [] : ["Rslint identity result does not match the fixture"]),
  ];

  return {
    passed: violations.length === 0,
    schemaValid: true,
    claimCoverageValid,
    verdictMatches,
    deterministicEvidenceValid: deterministicEvidence.valid,
    identityValid,
    violations,
  };
}

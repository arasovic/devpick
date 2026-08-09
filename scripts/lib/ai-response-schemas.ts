import { z } from "zod";
import { factCandidateSchema } from "./package-facts";

const FACT_ID_PATTERN = /^fact-[a-f0-9]{16}$/u;
const SPAN_ID_PATTERN = /^span-\d{4}-[a-f0-9]{12}$/u;

export const factExtractionResponseSchema = z
  .object({
    candidates: z.array(factCandidateSchema).min(1).max(20),
  })
  .strict();

export const factVerificationResponseSchema = z
  .object({
    assessments: z
      .array(
        z
          .object({
            candidateId: z.string().regex(/^candidate-\d{3}$/u),
            supported: z.boolean(),
            reasonCode: z.enum(["supported", "contradicted", "insufficient", "wrong_package"]),
            explanation: z.string().max(300),
          })
          .strict()
          .refine(
            (assessment) => assessment.supported === (assessment.reasonCode === "supported"),
            {
              message: 'reasonCode must be "supported" exactly when supported is true',
            }
          )
      )
      .min(1)
      .max(20),
  })
  .strict();

export type FactExtractionResponse = z.infer<typeof factExtractionResponseSchema>;
export type FactVerificationResponse = z.infer<typeof factVerificationResponseSchema>;

export const factReferenceSchema = z
  .object({
    path: z.string().min(1).max(200),
    factIds: z.array(z.string().regex(FACT_ID_PATTERN)).min(1).max(20),
  })
  .strict();

export const contentAuditResponseSchema = z
  .object({
    assessments: z
      .array(
        z
          .object({
            path: z.string().min(1).max(200),
            supported: z.boolean(),
            factIds: z.array(z.string().regex(FACT_ID_PATTERN)).max(20),
            violationClass: z.enum([
              "supported",
              "unsupported_technical_claim",
              "contradicted_metric",
              "wrong_package",
            ]),
            explanation: z.string().max(300),
          })
          .strict()
          .superRefine((assessment, context) => {
            if (assessment.supported && assessment.factIds.length === 0) {
              context.addIssue({
                code: "custom",
                message: "supported assessments must cite at least one fact",
                path: ["factIds"],
              });
            }
          })
      )
      .min(1)
      .max(200),
  })
  .strict();

export type ContentAuditResponse = z.infer<typeof contentAuditResponseSchema>;

function jsonSchemaRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function constrainStringValues(
  jsonSchema: Record<string, unknown>,
  constraints: Record<string, string[]>
): Record<string, unknown> {
  const constrained = structuredClone(jsonSchema);
  const constrainedProperties = new Set<string>();
  const visit = (value: unknown): void => {
    const record = jsonSchemaRecord(value);
    if (!record) {
      if (Array.isArray(value)) value.forEach(visit);
      return;
    }
    for (const [propertyName, allowedValues] of Object.entries(constraints)) {
      const propertySchema = jsonSchemaRecord(record[propertyName]);
      if (!propertySchema) continue;
      const enumTarget =
        propertySchema.type === "array" ? jsonSchemaRecord(propertySchema.items) : propertySchema;
      if (!enumTarget) continue;
      enumTarget.enum = allowedValues;
      constrainedProperties.add(propertyName);
    }
    Object.values(record).forEach(visit);
  };
  visit(constrained);
  for (const propertyName of Object.keys(constraints)) {
    if (!constrainedProperties.has(propertyName)) {
      throw new Error(`JSON Schema property ${propertyName} is unavailable`);
    }
  }
  return constrained;
}

export function constrainFactReferenceIds(
  jsonSchema: Record<string, unknown>,
  factIds: string[]
): Record<string, unknown> {
  const allowedFactIds = [...new Set(factIds)];
  if (
    allowedFactIds.length === 0 ||
    allowedFactIds.some((factId) => !FACT_ID_PATTERN.test(factId))
  ) {
    throw new Error("Fact reference constraints require valid fact identifiers");
  }
  return constrainStringValues(jsonSchema, { factIds: allowedFactIds });
}

export function constrainFactCandidateValues(
  jsonSchema: Record<string, unknown>,
  input: { packageName: string; spanIds: string[] }
): Record<string, unknown> {
  const spanIds = [...new Set(input.spanIds)];
  if (
    input.packageName.trim() === "" ||
    spanIds.length === 0 ||
    spanIds.some((spanId) => !SPAN_ID_PATTERN.test(spanId))
  ) {
    throw new Error("Fact candidate constraints require a package and valid span identifiers");
  }
  return constrainStringValues(jsonSchema, {
    packageName: [input.packageName],
    spanIds,
  });
}

export const MAX_CRITERION_NAME_CHARS = 180;

export const factsFirstComparisonContentSchema = z
  .object({
    verdict: z.string().max(6000),
    criteria: z.record(
      z.string().min(1).max(MAX_CRITERION_NAME_CHARS),
      z.object({
        a: z.string().max(400),
        b: z.string().max(400),
        winner: z.enum(["a", "b", "tie"]),
      })
    ),
    factReferences: z.array(factReferenceSchema).min(1).max(200),
  })
  .strict();

export const factsFirstPackageSummarySchema = z
  .object({
    summary: z.string().max(4000),
    whenToUse: z.string().max(3000),
    whenNotToUse: z.string().max(3000),
    factReferences: z.array(factReferenceSchema).min(1).max(200),
  })
  .strict();

export const factsFirstCategoryOverviewSchema = z
  .object({
    overview: z.string().max(3000),
    factReferences: z.array(factReferenceSchema).min(1).max(200),
  })
  .strict();

export type FactsFirstComparisonContent = z.infer<typeof factsFirstComparisonContentSchema>;
export type FactsFirstPackageSummary = z.infer<typeof factsFirstPackageSummarySchema>;
export type FactsFirstCategoryOverview = z.infer<typeof factsFirstCategoryOverviewSchema>;

export const categoryClassificationSchema = z.object({
  category: z.string().min(1),
  confidence: z.enum(["low", "medium", "high"]),
});

export const groundingClaimSchema = z
  .object({
    packageName: z.string().trim().min(1).max(255),
    claim: z.string().trim().min(1).max(1000),
    evidence: z.string().trim().min(1).max(1000),
  })
  .strict();

const groundingClaimsSchema = z.array(groundingClaimSchema).min(1).max(200);

export const groundingVerificationSchema = z
  .object({
    supported: z.boolean(),
    claims: z.array(groundingClaimSchema).max(200),
    violations: z.array(z.string().trim().min(1).max(1000)).max(200),
  })
  .strict()
  .refine((value) => value.supported === (value.violations.length === 0), {
    message: "supported must match whether violations is empty",
  });

export type GroundingClaim = z.infer<typeof groundingClaimSchema>;
export type GroundingVerification = z.infer<typeof groundingVerificationSchema>;

export const comparisonContentInputSchema = z.object({
  verdict: z.unknown().optional(),
  criteria: z.unknown().optional(),
  groundingClaims: z.unknown().optional(),
});

export const comparisonContentSchema = z.object({
  verdict: z.string(),
  criteria: z.record(
    z.string(),
    z.object({
      a: z.string(),
      b: z.string(),
      winner: z.enum(["a", "b", "tie"]),
    })
  ),
  groundingClaims: groundingClaimsSchema,
});

export const packageSummaryInputSchema = z.object({
  summary: z.unknown().optional(),
  whenToUse: z.unknown().optional(),
  whenNotToUse: z.unknown().optional(),
  groundingClaims: z.unknown().optional(),
});

export const packageSummarySchema = z.object({
  summary: z.string(),
  whenToUse: z.string(),
  whenNotToUse: z.string(),
  groundingClaims: groundingClaimsSchema,
});

export const categoryOverviewInputSchema = z.object({
  overview: z.unknown().optional(),
  groundingClaims: z.unknown().optional(),
});

export const categoryOverviewSchema = z.object({
  overview: z.string(),
  groundingClaims: groundingClaimsSchema,
});

export function createEvaluationResponseSchema(
  candidateNames: ReadonlySet<string>,
  categorySlugs: ReadonlySet<string>
) {
  const decisionSchema = z.object({
    name: z.string().refine((name) => candidateNames.has(name), "Unknown candidate name"),
    decision: z.enum(["approve", "reject", "blocklist"]),
    score: z.number().int().min(0).max(100),
    reasoning: z.string().trim().min(1),
    categoryOverride: z
      .string()
      .refine((slug) => categorySlugs.has(slug), "Unknown category slug")
      .optional(),
  });

  return z.object({
    decisions: z.array(decisionSchema).superRefine((decisions, context) => {
      const seenNames = new Set<string>();
      decisions.forEach((decision, index) => {
        if (seenNames.has(decision.name)) {
          context.addIssue({
            code: "custom",
            message: `Duplicate candidate name: ${decision.name}`,
            path: [index, "name"],
          });
        }
        seenNames.add(decision.name);
      });
    }),
    summary: z.string(),
  });
}

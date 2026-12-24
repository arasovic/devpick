import { z } from "zod";

export const MAX_CRITERION_NAME_CHARS = 180;

const publishedText = z.string().transform((text) => text.replace(/[ \t]*—[ \t]*/g, ", "));

export const categoryClassificationSchema = z.object({
  category: z.string().min(1),
  confidence: z.enum(["low", "medium", "high"]),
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

export const comparisonContentInputSchema = z.object({
  verdict: z.unknown().optional(),
  criteria: z.unknown().optional(),
});

export const comparisonContentSchema = z.object({
  verdict: publishedText,
  criteria: z.record(
    z.string(),
    z.object({
      a: publishedText,
      b: publishedText,
    })
  ),
});

export const packageSummaryInputSchema = z.object({
  summary: z.unknown().optional(),
  whenToUse: z.unknown().optional(),
  whenNotToUse: z.unknown().optional(),
});

export const packageSummarySchema = z.object({
  summary: publishedText,
  whenToUse: publishedText,
  whenNotToUse: publishedText,
});

export const categoryOverviewInputSchema = z.object({
  overview: z.unknown().optional(),
});

export const categoryOverviewSchema = z.object({
  overview: publishedText,
});

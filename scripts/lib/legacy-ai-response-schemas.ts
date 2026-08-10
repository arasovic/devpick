import { z } from "zod";

export const legacyComparisonContentInputSchema = z.object({
  verdict: z.unknown().optional(),
  criteria: z.unknown().optional(),
});

export const legacyComparisonContentSchema = z.object({
  verdict: z.string(),
  criteria: z.record(
    z.string(),
    z.object({
      a: z.string(),
      b: z.string(),
      winner: z.enum(["a", "b", "tie"]),
    })
  ),
});

export const legacyPackageSummaryInputSchema = z.object({
  summary: z.unknown().optional(),
  whenToUse: z.unknown().optional(),
  whenNotToUse: z.unknown().optional(),
});

export const legacyPackageSummarySchema = z.object({
  summary: z.string(),
  whenToUse: z.string(),
  whenNotToUse: z.string(),
});

export const legacyCategoryOverviewInputSchema = z.object({
  overview: z.unknown().optional(),
});

export const legacyCategoryOverviewSchema = z.object({
  overview: z.string(),
});

import { z } from "zod";

const packageNameSchema = z.string().trim().min(1).max(255);

export const searchPackagesInputSchema = z.object({
  query: z.string().trim().min(1).max(100),
  limit: z.number().int().min(1).max(50).default(10),
});

export const comparePackagesInputSchema = z
  .object({
    packageA: packageNameSchema,
    packageB: packageNameSchema,
  })
  .refine((input) => input.packageA !== input.packageB, {
    message: "packageA and packageB must be different packages",
    path: ["packageB"],
  });

export const getPackageStatsInputSchema = z.object({
  name: packageNameSchema,
});

export const getTrendingInputSchema = z.object({
  category: z.string().trim().min(1).max(255).optional(),
  limit: z.number().int().min(1).max(30).default(10),
});

export const getPackageDetailsInputSchema = z.object({
  name: packageNameSchema,
});

export type SearchPackagesInput = z.infer<typeof searchPackagesInputSchema>;
export type ComparePackagesInput = z.infer<typeof comparePackagesInputSchema>;
export type GetPackageStatsInput = z.infer<typeof getPackageStatsInputSchema>;
export type GetTrendingInput = z.infer<typeof getTrendingInputSchema>;
export type GetPackageDetailsInput = z.infer<typeof getPackageDetailsInputSchema>;

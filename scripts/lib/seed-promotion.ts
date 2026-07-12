import { z } from "zod";
import { MAX_PACKAGES_PER_CATEGORY } from "./discovery-targeting";

const packagePart = "[a-z0-9][a-z0-9._~-]*";
const packageNamePattern = new RegExp(`^(?:@${packagePart}/${packagePart}|${packagePart})$`);

const seedCategorySchema = z
  .object({
    slug: z.string().min(1),
    name: z.string().min(1),
    packages: z.array(z.string().min(1)),
  })
  .strict();

const seedDataSchema = z
  .object({
    categories: z.array(seedCategorySchema).min(1),
  })
  .strict();

interface SeedCategory {
  slug: string;
  name: string;
  packages: string[];
}

export interface SeedPromotionCategoryDelta {
  slug: string;
  before: number;
  addedPackages: string[];
  after: number;
}

function validateCategory(category: SeedCategory): void {
  if (category.packages.length > MAX_PACKAGES_PER_CATEGORY) {
    throw new Error(
      `Seed promotion exceeds the ${MAX_PACKAGES_PER_CATEGORY}-package limit in ${category.slug}`
    );
  }
  if (new Set(category.packages).size !== category.packages.length) {
    throw new Error(`Seed promotion contains duplicate packages in ${category.slug}`);
  }

  for (const packageName of category.packages) {
    if (!packageNamePattern.test(packageName)) {
      throw new Error(`Invalid npm package name: ${packageName}`);
    }
  }
}

export function validateSeedPromotion(baseInput: unknown, currentInput: unknown): string[] {
  const base = seedDataSchema.parse(baseInput);
  const current = seedDataSchema.parse(currentInput);
  const baseCategories = new Map(base.categories.map((category) => [category.slug, category]));
  const currentCategories = new Map(
    current.categories.map((category) => [category.slug, category])
  );

  if (
    baseCategories.size !== base.categories.length ||
    currentCategories.size !== current.categories.length
  ) {
    throw new Error("Seed promotion contains duplicate category slugs");
  }

  if (baseCategories.size !== currentCategories.size) {
    throw new Error("Seed promotion must not change category metadata");
  }

  const addedMemberships: string[] = [];
  const basePackageNames = new Set(base.categories.flatMap((category) => category.packages));

  for (const currentCategory of current.categories) {
    validateCategory(currentCategory);
    const baseCategory = baseCategories.get(currentCategory.slug);
    if (!baseCategory || baseCategory.name !== currentCategory.name) {
      throw new Error("Seed promotion must not change category metadata");
    }

    const currentPackages = new Set(currentCategory.packages);
    for (const packageName of baseCategory.packages) {
      if (!currentPackages.has(packageName)) {
        throw new Error(
          `Seed promotion must not remove ${packageName} from ${currentCategory.slug}`
        );
      }
    }

    const basePackages = new Set(baseCategory.packages);
    for (const packageName of currentCategory.packages) {
      if (!basePackages.has(packageName)) {
        if (basePackageNames.has(packageName)) {
          throw new Error(`Seed promotion must not recategorize existing package ${packageName}`);
        }
        addedMemberships.push(packageName);
      }
    }
  }

  if (addedMemberships.length > 3) {
    throw new Error("Seed promotion may add at most 3 new packages");
  }

  if (new Set(addedMemberships).size !== addedMemberships.length) {
    throw new Error("Seed promotion must add each package to exactly one category");
  }

  return addedMemberships.sort();
}

export function getSeedPromotionCategoryDeltas(
  baseInput: unknown,
  currentInput: unknown
): SeedPromotionCategoryDelta[] {
  const base = seedDataSchema.parse(baseInput);
  const current = seedDataSchema.parse(currentInput);
  const baseCategories = new Map(base.categories.map((category) => [category.slug, category]));

  return current.categories.flatMap((category) => {
    const baseCategory = baseCategories.get(category.slug);
    if (!baseCategory) return [];
    const basePackages = new Set(baseCategory.packages);
    const addedPackages = category.packages.filter((name) => !basePackages.has(name)).sort();
    if (addedPackages.length === 0) return [];
    return [
      {
        slug: category.slug,
        before: baseCategory.packages.length,
        addedPackages,
        after: category.packages.length,
      },
    ];
  });
}

interface CandidateApproval {
  name: string;
  status: string;
}

export function findInvalidCandidateApprovals(
  addedPackages: string[],
  candidateRows: CandidateApproval[]
): string[] {
  const statuses = new Map(candidateRows.map((row) => [row.name, row.status]));
  return addedPackages.filter((name) => statuses.get(name) !== "approved");
}

import { createHash } from "node:crypto";

export const CATEGORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function hashParts(label: string, parts: unknown[]): string {
  return createHash("sha256")
    .update(JSON.stringify([label, ...parts]))
    .digest("hex");
}

export function buildFactsBasedPackageFingerprint(
  factFingerprint: string,
  editorialHash: string
): string {
  return hashParts("facts-package", [factFingerprint, editorialHash]);
}

export function buildFactsBasedComparisonFingerprint(
  factFingerprints: string[],
  context: string
): string {
  return hashParts("facts-comparison", [factFingerprints, context]);
}

export function buildFactsBasedCategoryFingerprint(
  packages: Array<{ packageId: number; factFingerprint: string }>,
  context: string
): string {
  const sortedPackages = [...packages].sort(
    (left, right) =>
      left.packageId - right.packageId || left.factFingerprint.localeCompare(right.factFingerprint)
  );
  return hashParts("facts-category", [sortedPackages, context]);
}

interface CommonStalenessInput {
  hasContent: boolean;
  sameModel: boolean;
  storedFingerprint: string | null;
  expectedFingerprint: string | null;
  force: boolean;
}

interface PackageStalenessInput extends CommonStalenessInput {
  sameVersion: boolean;
}

interface ComparisonStalenessInput extends CommonStalenessInput {
  versionsMatch: boolean;
}

interface CategoryStalenessInput extends CommonStalenessInput {
  generatedAt: Date | null;
  now: Date;
}

function commonContentIsStale(input: CommonStalenessInput): boolean {
  if (input.force) return true;
  if (!input.hasContent || !input.sameModel) return true;
  if (!input.expectedFingerprint || !input.storedFingerprint) return true;
  return input.storedFingerprint !== input.expectedFingerprint;
}

export function isPackageContentStale(input: PackageStalenessInput): boolean {
  return commonContentIsStale(input) || !input.sameVersion;
}

export function isComparisonContentStale(input: ComparisonStalenessInput): boolean {
  return commonContentIsStale(input) || !input.versionsMatch;
}

export function isCategoryContentStale(input: CategoryStalenessInput): boolean {
  if (commonContentIsStale(input)) return true;
  if (!input.generatedAt) return true;
  return input.now.getTime() - input.generatedAt.getTime() >= CATEGORY_MAX_AGE_MS;
}

function legacyContentIsStale(input: CommonStalenessInput): boolean {
  if (input.force || !input.hasContent || !input.sameModel) return true;
  if (input.storedFingerprint === null) return false;
  if (input.expectedFingerprint === null) return true;
  return input.storedFingerprint !== input.expectedFingerprint;
}

export function isLegacyPackageContentStale(input: PackageStalenessInput): boolean {
  return legacyContentIsStale(input) || !input.sameVersion;
}

export function isLegacyComparisonContentStale(input: ComparisonStalenessInput): boolean {
  return legacyContentIsStale(input) || !input.versionsMatch;
}

export function isLegacyCategoryContentStale(input: CategoryStalenessInput): boolean {
  if (legacyContentIsStale(input)) return true;
  if (input.storedFingerprint === null) return false;
  if (!input.generatedAt) return true;
  return input.now.getTime() - input.generatedAt.getTime() >= CATEGORY_MAX_AGE_MS;
}

export function isPackageContentStaleByFacts(
  input: Omit<PackageStalenessInput, "expectedFingerprint"> & {
    factFingerprint: string | null;
    editorialHash: string;
  }
): boolean {
  return isPackageContentStale({
    ...input,
    expectedFingerprint: input.factFingerprint
      ? buildFactsBasedPackageFingerprint(input.factFingerprint, input.editorialHash)
      : null,
  });
}

export function isComparisonContentStaleByFacts(
  input: Omit<ComparisonStalenessInput, "expectedFingerprint"> & {
    factFingerprints: [string, string] | null;
    context: string;
  }
): boolean {
  return isComparisonContentStale({
    ...input,
    expectedFingerprint: input.factFingerprints
      ? buildFactsBasedComparisonFingerprint(input.factFingerprints, input.context)
      : null,
  });
}

export function isCategoryContentStaleByFacts(
  input: Omit<CategoryStalenessInput, "expectedFingerprint"> & {
    members: Array<{ packageId: number; factFingerprint: string }>;
    context: string;
  }
): boolean {
  const expectedFingerprint =
    input.members.length > 0
      ? buildFactsBasedCategoryFingerprint(input.members, input.context)
      : null;
  return isCategoryContentStale({
    ...input,
    expectedFingerprint,
  });
}

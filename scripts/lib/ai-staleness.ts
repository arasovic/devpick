export const CATEGORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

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

export const CATEGORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function isCategoryContentStale(generatedAt: Date | null, now: number): boolean {
  return !generatedAt || now - generatedAt.getTime() >= CATEGORY_MAX_AGE_MS;
}

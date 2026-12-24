const DAY_MS = 24 * 60 * 60 * 1000;
const CATEGORY_MAX_AGE_MS = 30 * DAY_MS;
const TEXT_MAX_AGE_MS = 90 * DAY_MS;
const MAX_EXPIRED_TEXTS_PER_RUN = 30;
const deprecationPattern = /\bdeprecat|\bno longer (?:maintained|supported)\b/i;

interface TextSubject {
  writtenFor: string | null;
  latest: string | null | undefined;
  deprecated: string | null | undefined;
}

export function isCategoryContentStale(generatedAt: Date | null, now: number): boolean {
  return !generatedAt || now - generatedAt.getTime() >= CATEGORY_MAX_AGE_MS;
}

export function releaseLine(version: string | null | undefined): string | null {
  if (!version) return null;
  const [major, minor] = version.split(".");
  return major === "0" ? `0.${minor}` : major;
}

export function isTextOutdated(text: string | null, subjects: TextSubject[]): boolean {
  if (!text) return true;
  return subjects.some(
    ({ writtenFor, latest, deprecated }) =>
      releaseLine(writtenFor) !== releaseLine(latest) ||
      (Boolean(deprecated) && !deprecationPattern.test(text))
  );
}

export function pickExpired<Row extends { generatedAt: Date | null }>(
  rows: Row[],
  now: number
): Row[] {
  const writtenAt = (row: Row) => row.generatedAt?.getTime() ?? 0;
  return rows
    .filter((row) => now - writtenAt(row) >= TEXT_MAX_AGE_MS)
    .toSorted((a, b) => writtenAt(a) - writtenAt(b))
    .slice(0, MAX_EXPIRED_TEXTS_PER_RUN);
}

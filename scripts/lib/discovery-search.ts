export const DISCOVERY_SEARCH_BATCH_SIZE = 1;
export const DISCOVERY_SEARCH_DELAY_MS = 2500;
export const DISCOVERY_DETAILS_BATCH_SIZE = 1;
export const DISCOVERY_DETAILS_DELAY_MS = 2500;

export interface DiscoverySearchStats {
  total: number;
  succeeded: number;
  empty: number;
  http429: number;
  httpErrors: number;
  networkErrors: number;
}

export interface DiscoverySearchOutcome {
  ok: boolean;
  resultCount: number;
  status?: number;
}

export interface DiscoveryDownloadStats {
  total: number;
  succeeded: number;
  http429: number;
  httpErrors: number;
  networkErrors: number;
}

export interface DiscoveryDownloadOutcome {
  ok: boolean;
  status?: number;
}

export function createDiscoverySearchStats(total: number): DiscoverySearchStats {
  return {
    total,
    succeeded: 0,
    empty: 0,
    http429: 0,
    httpErrors: 0,
    networkErrors: 0,
  };
}

export function recordDiscoverySearchOutcome(
  stats: DiscoverySearchStats,
  outcome: DiscoverySearchOutcome
): void {
  if (outcome.ok) {
    stats.succeeded++;
    if (outcome.resultCount === 0) stats.empty++;
    return;
  }

  if (outcome.status == null) {
    stats.networkErrors++;
    return;
  }

  stats.httpErrors++;
  if (outcome.status === 429) stats.http429++;
}

export function createDiscoveryDownloadStats(): DiscoveryDownloadStats {
  return {
    total: 0,
    succeeded: 0,
    http429: 0,
    httpErrors: 0,
    networkErrors: 0,
  };
}

export function recordDiscoveryDownloadOutcome(
  stats: DiscoveryDownloadStats,
  outcome: DiscoveryDownloadOutcome
): void {
  stats.total++;

  if (outcome.ok) {
    stats.succeeded++;
    return;
  }

  if (outcome.status == null) {
    stats.networkErrors++;
    return;
  }

  stats.httpErrors++;
  if (outcome.status === 429) stats.http429++;
}

export function getRetryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;

    const retryDate = Date.parse(retryAfter);
    if (Number.isFinite(retryDate)) {
      const delayMs = retryDate - Date.now();
      if (delayMs > 0) return delayMs;
    }
  }

  return Math.pow(2, attempt) * 1000;
}

export function shouldWarnAboutDiscoverySearch(stats: DiscoverySearchStats): boolean {
  return stats.http429 > 0 || stats.httpErrors > 0 || stats.networkErrors > 0;
}

export function shouldWarnAboutDiscoveryDownloads(stats: DiscoveryDownloadStats): boolean {
  return stats.http429 > 0 || stats.httpErrors > 0 || stats.networkErrors > 0;
}

export function shouldWarnAboutDiscoveryGithubStars(status: number): boolean {
  return status !== 404;
}

export function formatDiscoverySearchSummary(stats: DiscoverySearchStats): string {
  return `| Stage | Count |
|-------|-------|
| npm search queries | ${stats.total} |
| npm search succeeded | ${stats.succeeded} |
| npm search empty results | ${stats.empty} |
| npm search HTTP 429 | ${stats.http429} |
| npm search HTTP errors | ${stats.httpErrors} |
| npm search network errors | ${stats.networkErrors} |`;
}

export function formatDiscoveryDownloadSummary(stats: DiscoveryDownloadStats): string {
  return `| Stage | Count |
|-------|-------|
| npm downloads queries | ${stats.total} |
| npm downloads succeeded | ${stats.succeeded} |
| npm downloads HTTP 429 | ${stats.http429} |
| npm downloads HTTP errors | ${stats.httpErrors} |
| npm downloads network errors | ${stats.networkErrors} |`;
}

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
  schemaErrors: number;
}

export type DiscoveryRequestOutcome =
  | { ok: true }
  | { ok: false; kind: "http"; status: number }
  | { ok: false; kind: "network" | "schema" };

export type DiscoverySearchOutcome = DiscoveryRequestOutcome & { resultCount: number };

export interface DiscoveryRequestStats {
  total: number;
  succeeded: number;
  http429: number;
  httpErrors: number;
  networkErrors: number;
  schemaErrors: number;
}

export interface DiscoveryParsedResponse<T> {
  data: T | null;
  outcome: DiscoveryRequestOutcome;
  error: string | null;
}

export function createDiscoverySearchStats(total: number): DiscoverySearchStats {
  return {
    total,
    succeeded: 0,
    empty: 0,
    http429: 0,
    httpErrors: 0,
    networkErrors: 0,
    schemaErrors: 0,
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

  if (outcome.kind === "network") stats.networkErrors++;
  if (outcome.kind === "schema") stats.schemaErrors++;
  if (outcome.kind === "http") {
    stats.httpErrors++;
    if (outcome.status === 429) stats.http429++;
  }
}

export function createDiscoveryRequestStats(): DiscoveryRequestStats {
  return {
    total: 0,
    succeeded: 0,
    http429: 0,
    httpErrors: 0,
    networkErrors: 0,
    schemaErrors: 0,
  };
}

export function recordDiscoveryRequestOutcome(
  stats: DiscoveryRequestStats,
  outcome: DiscoveryRequestOutcome
): void {
  stats.total++;

  if (outcome.ok) {
    stats.succeeded++;
    return;
  }

  if (outcome.kind === "network") stats.networkErrors++;
  if (outcome.kind === "schema") stats.schemaErrors++;
  if (outcome.kind === "http") {
    stats.httpErrors++;
    if (outcome.status === 429) stats.http429++;
  }
}

export async function parseDiscoverySettledResponse<T>(
  result: PromiseSettledResult<Response>,
  parser: (value: unknown) => T
): Promise<DiscoveryParsedResponse<T>> {
  if (result.status === "rejected") {
    return {
      data: null,
      outcome: { ok: false, kind: "network" },
      error: result.reason instanceof Error ? result.reason.message : String(result.reason),
    };
  }

  if (!result.value.ok) {
    return {
      data: null,
      outcome: { ok: false, kind: "http", status: result.value.status },
      error: `HTTP ${result.value.status} ${result.value.statusText}`.trim(),
    };
  }

  let value: unknown;
  try {
    value = await result.value.json();
  } catch (error) {
    const kind = error instanceof SyntaxError ? "schema" : "network";
    return {
      data: null,
      outcome: { ok: false, kind },
      error: error instanceof Error ? error.message : String(error),
    };
  }

  try {
    return {
      data: parser(value),
      outcome: { ok: true },
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      outcome: { ok: false, kind: "schema" },
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function parseDiscoveryPackageResponses<Registry, Downloads>(
  registryResult: PromiseSettledResult<Response>,
  downloadsResult: PromiseSettledResult<Response>,
  registryParser: (value: unknown) => Registry,
  downloadsParser: (value: unknown) => Downloads
): Promise<{
  registry: DiscoveryParsedResponse<Registry>;
  downloads: DiscoveryParsedResponse<Downloads>;
}> {
  const [registry, downloads] = await Promise.all([
    parseDiscoverySettledResponse(registryResult, registryParser),
    parseDiscoverySettledResponse(downloadsResult, downloadsParser),
  ]);
  return { registry, downloads };
}

export const MAX_RETRY_DELAY_MS = 60_000;

export function getRetryDelayMs(response: Response, attempt: number): number {
  return Math.min(getRequestedRetryDelayMs(response, attempt), MAX_RETRY_DELAY_MS);
}

function getRequestedRetryDelayMs(response: Response, attempt: number): number {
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
  return (
    stats.http429 > 0 || stats.httpErrors > 0 || stats.networkErrors > 0 || stats.schemaErrors > 0
  );
}

export function shouldWarnAboutDiscoveryRequests(stats: DiscoveryRequestStats): boolean {
  return (
    stats.http429 > 0 || stats.httpErrors > 0 || stats.networkErrors > 0 || stats.schemaErrors > 0
  );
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
| npm search network errors | ${stats.networkErrors} |
| npm search schema errors | ${stats.schemaErrors} |`;
}

export function formatDiscoveryRequestSummary(stage: string, stats: DiscoveryRequestStats): string {
  return `| Stage | Count |
|-------|-------|
| ${stage} queries | ${stats.total} |
| ${stage} succeeded | ${stats.succeeded} |
| ${stage} HTTP 429 | ${stats.http429} |
| ${stage} HTTP errors | ${stats.httpErrors} |
| ${stage} network errors | ${stats.networkErrors} |
| ${stage} schema errors | ${stats.schemaErrors} |`;
}

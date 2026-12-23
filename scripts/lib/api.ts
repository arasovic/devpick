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

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createRequestThrottle(
  minimumIntervalMs: number,
  now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = delay
): () => Promise<void> {
  let lastRequestAt: number | null = null;

  return async () => {
    if (lastRequestAt != null) {
      const remainingMs = minimumIntervalMs - (now() - lastRequestAt);
      if (remainingMs > 0) await wait(remainingMs);
    }

    lastRequestAt = now();
  };
}

export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<void>
): Promise<void> {
  let nextIndex = 0;
  let failed = false;
  const workers = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (!failed && nextIndex < items.length) {
        const index = nextIndex++;
        try {
          await run(items[index], index);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    })
  );
  const rejected = workers.find((worker) => worker.status === "rejected");
  if (rejected) throw rejected.reason;
}

export function githubHeaders(token: string | undefined): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    ...(token && { Authorization: `Bearer ${token}` }),
  };
}

export function encodePackageName(name: string): string {
  return name.replaceAll("/", "%2f");
}

export function parseGithubUrl(
  repoUrl: string | null | undefined
): { owner: string; repo: string } | null {
  if (!repoUrl) return null;
  const match = repoUrl
    .trim()
    .match(
      /^(?:(?:git\+)?(?:https?|git|ssh):\/\/(?:git@)?(?:www\.)?github\.com\/|git@github\.com:|github:|(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/#].*)?$/
    );
  if (!match) return null;
  return { owner: match[1], repo: match[2] };
}

export async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  retries = 3,
  timeoutMs = 15_000,
  beforeAttempt?: () => Promise<void>
): Promise<Response> {
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      await beforeAttempt?.();
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response;

      lastResponse = response;

      if (response.status === 429 || response.status >= 500) {
        if (attempt === retries - 1) {
          console.warn(`Giving up on ${url} (${response.status}) after ${retries} attempts`);
          return response;
        }
        const backoff = getRetryDelayMs(response, attempt);
        console.warn(
          `Retry ${attempt + 1}/${retries} for ${url} (${response.status}), waiting ${backoff}ms`
        );
        await delay(backoff);
        continue;
      }

      return response;
    } catch (error) {
      if (attempt === retries - 1) {
        if (lastResponse) return lastResponse;
        throw error;
      }
      const backoff = Math.pow(2, attempt) * 1000;
      console.warn(
        `Retry ${attempt + 1}/${retries} for ${url} (network error), waiting ${backoff}ms`
      );
      await delay(backoff);
    }
  }

  if (lastResponse) return lastResponse;
  throw new Error(`Failed after ${retries} retries: ${url}`);
}

export function parseSize(sizeStr: string): number | null {
  const match = sizeStr.match(/^\s*([\d.]+)\s*(kB|MB|GB|B)\s*$/i);
  if (!match) return null;
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1000,
    mb: 1_000_000,
    gb: 1_000_000_000,
  };
  const bytes = Math.round(Number(match[1]) * multipliers[match[2].toLowerCase()]);
  return Number.isFinite(bytes) ? bytes : null;
}

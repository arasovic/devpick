type WarmupQuery = () => Promise<unknown>;
type Wait = (ms: number) => Promise<void>;

const defaultWait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDbWarmup(query: WarmupQuery, wait: Wait = defaultWait): () => Promise<void> {
  let warmedUp = false;
  let warmupPromise: Promise<void> | null = null;

  async function performWarmup(): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await query();
        warmedUp = true;
        return;
      } catch {
        if (attempt < 3) await wait(2000 * attempt);
      }
    }

    try {
      await query();
      warmedUp = true;
    } catch (err) {
      throw new Error("Database warmup failed after 3 retries", { cause: err });
    }
  }

  return async function warmupDb(): Promise<void> {
    if (warmedUp) return;
    if (warmupPromise) return warmupPromise;

    warmupPromise = performWarmup().catch((err) => {
      warmupPromise = null;
      throw err;
    });

    return warmupPromise;
  };
}

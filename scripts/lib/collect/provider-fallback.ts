export async function runProviderFallback<T>(
  primary: () => Promise<T | null>,
  fallback: () => Promise<T | null>,
  onError: (provider: "primary" | "fallback", error: unknown) => void
): Promise<T | null> {
  try {
    const result = await primary();
    if (result) return result;
  } catch (error) {
    onError("primary", error);
  }

  try {
    return await fallback();
  } catch (error) {
    onError("fallback", error);
    return null;
  }
}

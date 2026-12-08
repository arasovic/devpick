export function getSafeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;

  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeInternalPath(url: string): boolean {
  if (!url.startsWith("/") || url.startsWith("//")) return false;

  try {
    const parsed = new URL(url, "https://dp.arasmehmet.com");
    return parsed.origin === "https://dp.arasmehmet.com";
  } catch {
    return false;
  }
}

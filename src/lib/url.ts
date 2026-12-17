export const SITE_URL = "https://dp.arasmehmet.com";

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

export function isSameExternalPage(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const pageKey = (url: string) => {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  };
  return pageKey(a) === pageKey(b);
}

export function isSafeInternalPath(url: string): boolean {
  if (!url.startsWith("/") || url.startsWith("//")) return false;

  try {
    return new URL(url, SITE_URL).origin === SITE_URL;
  } catch {
    return false;
  }
}

export function absoluteUrl(path: string): string {
  if (path.startsWith("https://") || path.startsWith("http://")) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

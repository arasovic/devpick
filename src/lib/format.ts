export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 999_950) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function formatNumber(n: number): string {
  if (n >= 999_950_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function timeAgo(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000);

  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeJsonLd(obj: Record<string, unknown>): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

export function formatInline(text: string): string {
  return escapeHtml(text).replace(/`([^`\n]+)`/g, '<code class="type-mono">$1</code>');
}

export function formatProse(text: string): string {
  const escaped = formatInline(text);
  const paragraphs = escaped.split(/\n\n+/).filter((p) => p.trim());
  if (paragraphs.length <= 1) return `<p>${escaped.trim()}</p>`;
  return paragraphs.map((p) => `<p>${p.trim()}</p>`).join("");
}

export function formatBulletList(text: string): string {
  const escaped = formatInline(text);
  const items = escaped.split("\n").filter((s) => s.trim());
  if (items.length <= 1) return `<p>${escaped.replace(/^[-•*]\s*/, "").trim()}</p>`;
  return (
    "<ul>" +
    items.map((item) => `<li>${item.replace(/^[-•*]\s*/, "").trim()}</li>`).join("") +
    "</ul>"
  );
}

export function getBundleSizeDisplay(
  bundle: { gzipSizeBytes: number | null; installSizeBytes: number | null } | null | undefined,
  unpackedSize: number | null | undefined
): { label: string; value: string; bytes: number } | null {
  if (bundle?.gzipSizeBytes != null) {
    return {
      label: "Gzip Size",
      value: formatBytes(bundle.gzipSizeBytes),
      bytes: bundle.gzipSizeBytes,
    };
  }
  if (bundle?.installSizeBytes != null) {
    return {
      label: "Install Size",
      value: formatBytes(bundle.installSizeBytes),
      bytes: bundle.installSizeBytes,
    };
  }
  if (unpackedSize != null) {
    return { label: "Publish Size", value: formatBytes(unpackedSize), bytes: unpackedSize };
  }
  return null;
}

export function formatBundleSizeValue(
  display: { label: string; value: string } | null | undefined
): string | null {
  if (!display) return null;
  return display.label === "Gzip Size" ? display.value : `${display.value} (${display.label})`;
}

export function truncateAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const truncated = text.slice(0, max);
  const lastPeriod = truncated.lastIndexOf(". ");
  if (lastPeriod > max * 0.4) return truncated.slice(0, lastPeriod + 1);
  const lastSpace = truncated.lastIndexOf(" ");
  return lastSpace > 0 ? truncated.slice(0, lastSpace) + "..." : truncated + "...";
}

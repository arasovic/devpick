import { createHash } from "node:crypto";
import { normalizeEvidenceText, type GroundingSource } from "./package-grounding";

export const SPAN_ALGORITHM_VERSION = "v1";
export const MAX_SOURCE_SPAN_CHARS = 1_600;

export interface SourceSpan {
  id: string;
  packageName: string;
  ordinal: number;
  heading: string;
  text: string;
}

const HEADING_PATTERN = /^(#{1,6})\s+(.+)$/u;
const FENCE_PATTERN = /^\s*```/u;

function buildSpanId(ordinal: number, text: string): string {
  const digest = createHash("sha256").update(normalizeEvidenceText(text)).digest("hex");
  return `span-${ordinal.toString().padStart(4, "0")}-${digest.slice(0, 12)}`;
}

function splitOversizedBlock(text: string, maxChars: number): string[] {
  const lines = text.split("\n");
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;

  const flush = () => {
    if (current.length === 0) return;
    chunks.push(current.join("\n"));
    current = [];
    currentLength = 0;
  };

  for (const line of lines) {
    if (currentLength > 0 && currentLength + 1 + line.length > maxChars) flush();
    if (line.length > maxChars) {
      flush();
      for (let offset = 0; offset < line.length; offset += maxChars) {
        chunks.push(line.slice(offset, offset + maxChars));
      }
      continue;
    }
    if (current.length > 0) currentLength += 1;
    current.push(line);
    currentLength += line.length;
  }
  flush();
  return chunks;
}

export function buildSourceSpans(source: GroundingSource): SourceSpan[] {
  if (!source.text.trim()) return [];

  const spans: SourceSpan[] = [];
  const lines = source.text.split("\n");
  let current: string[] = [];
  let heading = "";
  let fenced = false;

  const flush = () => {
    const block = current.join("\n").trim();
    current = [];
    if (!block) return;
    for (const text of splitOversizedBlock(block, MAX_SOURCE_SPAN_CHARS)) {
      spans.push({
        id: buildSpanId(spans.length, text),
        packageName: source.packageName,
        ordinal: spans.length,
        heading,
        text,
      });
    }
  };

  for (const line of lines) {
    if (FENCE_PATTERN.test(line)) {
      fenced = !fenced;
      current.push(line);
      continue;
    }
    if (!fenced) {
      const headingMatch = HEADING_PATTERN.exec(line);
      if (headingMatch) {
        flush();
        heading = headingMatch[2]?.trim() ?? "";
      }
      if (line.trim() === "") {
        flush();
        continue;
      }
    }
    current.push(line);
  }
  flush();
  return spans;
}

export function resolveSourceSpans(
  spans: SourceSpan[],
  spanIds: string[]
):
  | { valid: true; spans: SourceSpan[] }
  | { valid: false; missingIds: string[] } {
  const byId = new Map(spans.map((span) => [span.id, span]));
  const missingIds: string[] = [];
  const resolved: SourceSpan[] = [];
  const seen = new Set<string>();

  for (const spanId of spanIds) {
    const span = byId.get(spanId);
    if (!span || seen.has(spanId)) {
      missingIds.push(spanId);
      continue;
    }
    seen.add(spanId);
    resolved.push(span);
  }

  return missingIds.length > 0
    ? { valid: false, missingIds }
    : { valid: true, spans: resolved };
}

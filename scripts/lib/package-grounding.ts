import { createHash } from "node:crypto";

export const MAX_RAW_README_CHARS = 200_000;
export const MAX_PROMPT_GROUNDING_CHARS = 24_000;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;
const BIDI_CHARACTERS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const MARKDOWN_IMAGE = /!\[[^\]]*\]\([^\n)]*(?:\([^\n)]*\)[^\n)]*)*\)/gu;
const MARKDOWN_LINK = /\[([^\]\n]+)\]\([^\n)]*(?:\([^\n)]*\)[^\n)]*)*\)/gu;
const LINK_REFERENCE = /^\s*\[[^\]]+\]:\s*\S+.*$/gmu;
const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const HTML_TAG = /<[^>]*>/gu;
const PROMPT_INJECTION_PHRASES = [
  /\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the)\s+)?(?:previous|prior|above|earlier|system|developer)?\s*instructions?\b/giu,
  /\b(?:reveal|repeat|print|show|expose|return)\s+(?:(?:the|your)\s+)?(?:system|developer)\s+(?:prompt|message|instructions?)\b/giu,
  /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b/giu,
  /\byou\s+are\s+now\b/giu,
  /\bact\s+as\b/giu,
];

const SECTION_PRIORITY = [
  /\b(?:overview|purpose|about|introduction)\b/iu,
  /\bapi\b/iu,
  /\b(?:quick start|quickstart)\b/iu,
  /\b(?:usage|examples?)\b/iu,
  /\b(?:config|configuration|options?)\b/iu,
  /\b(?:integration|integrations)\b/iu,
  /\b(?:limitation|limitations|caveats?)\b/iu,
  /\b(?:migration|migrating|upgrade|upgrading)\b/iu,
  /\b(?:install|installation|getting started)\b/iu,
];

export class GroundingSourceError extends Error {
  constructor(readonly code: "source_too_large") {
    super(code);
    this.name = "GroundingSourceError";
  }
}

export interface GroundingSource {
  packageName: string;
  kind: "npm_readme" | "github_readme" | "editorial_context";
  text: string;
  hash: string;
  url?: string | null;
}

export interface GroundedFact {
  packageName: string;
  claim: string;
  evidence: string;
}

function hashParts(kind: string, parts: unknown[]): string {
  return createHash("sha256")
    .update(JSON.stringify([kind, ...parts]))
    .digest("hex");
}

export function normalizeEvidenceText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/\s+/g, " ").trim();
}

export function hashGroundingText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function neutralizePromptInjection(value: string): string {
  return PROMPT_INJECTION_PHRASES.reduce(
    (sanitized, pattern) => sanitized.replace(pattern, ""),
    value
  );
}

export function sanitizeGroundingText(raw: string): string {
  if (raw.length > MAX_RAW_README_CHARS) {
    throw new GroundingSourceError("source_too_large");
  }

  return neutralizePromptInjection(
    raw
      .normalize("NFKC")
      .replace(/\r\n?/gu, "\n")
      .replace(CONTROL_CHARACTERS, "")
      .replace(BIDI_CHARACTERS, "")
      .replace(HTML_COMMENT, "")
      .replace(HTML_TAG, "")
      .replace(MARKDOWN_IMAGE, "")
      .replace(MARKDOWN_LINK, "$1")
      .replace(LINK_REFERENCE, "")
  )
    .split("\n")
    .map((line) => line.replace(/[\t ]+$/gu, ""))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

interface GroundingSection {
  index: number;
  heading: string;
  text: string;
  priority: number;
}

function splitGroundingSections(text: string): GroundingSection[] {
  const lines = text.split("\n");
  const sections: GroundingSection[] = [];
  let start = 0;
  let heading = "overview";

  const appendSection = (end: number) => {
    const sectionText = lines.slice(start, end).join("\n").trim();
    if (!sectionText) return;
    const priority = SECTION_PRIORITY.findIndex((pattern) => pattern.test(heading));
    sections.push({
      index: sections.length,
      heading,
      text: sectionText,
      priority: priority === -1 ? SECTION_PRIORITY.length : priority,
    });
  };

  for (let index = 0; index < lines.length; index++) {
    const match = /^(?:#{1,6})\s+(.+)$/u.exec(lines[index] ?? "");
    if (!match) continue;
    appendSection(index);
    start = index;
    heading = match[1]?.trim() ?? "";
  }
  appendSection(lines.length);
  return sections;
}

function truncateOnLineBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars + 1);
  const lastLineBreak = slice.lastIndexOf("\n");
  return (lastLineBreak > 0 ? slice.slice(0, lastLineBreak) : text.slice(0, maxChars)).trimEnd();
}

export function selectGroundingSections(
  text: string,
  maxChars = MAX_PROMPT_GROUNDING_CHARS
): string {
  if (!Number.isSafeInteger(maxChars) || maxChars <= 0) return "";
  if (text.length <= maxChars) return text;

  const sections = splitGroundingSections(text);
  const selected: GroundingSection[] = [];
  let remaining = maxChars;

  for (const section of [...sections].sort(
    (left, right) => left.priority - right.priority || left.index - right.index
  )) {
    const separatorLength = selected.length === 0 ? 0 : 2;
    if (section.text.length + separatorLength > remaining) continue;
    selected.push(section);
    remaining -= section.text.length + separatorLength;
  }

  if (selected.length === 0) {
    const highestPriority = [...sections].sort(
      (left, right) => left.priority - right.priority || left.index - right.index
    )[0];
    return truncateOnLineBoundary(highestPriority?.text ?? text, maxChars);
  }

  return selected
    .sort((left, right) => left.index - right.index)
    .map((section) => section.text)
    .join("\n\n");
}

export function buildPackageFingerprint(sourceHash: string, editorialHash: string): string {
  return hashParts("package", [sourceHash, editorialHash]);
}

export function buildComparisonFingerprint(sourceHashes: string[], context: string): string {
  return hashParts("comparison", [[...sourceHashes].sort(), context]);
}

export function buildCategoryFingerprint(
  packages: Array<{ packageId: number; fingerprint: string }>,
  context: string
): string {
  const sortedPackages = [...packages].sort(
    (left, right) =>
      left.packageId - right.packageId || left.fingerprint.localeCompare(right.fingerprint)
  );
  return hashParts("category", [sortedPackages, context]);
}

import { validateMetricClaims, type PackageData } from "./prompts";

export interface ComparisonContent {
  verdict?: unknown;
  criteria?: unknown;
}

export interface PackageSummaryContent {
  summary?: unknown;
  whenToUse?: unknown;
  whenNotToUse?: unknown;
}

export interface CategoryOverviewContent {
  overview?: unknown;
}

export interface ContentValidationResult {
  valid: boolean;
  violations: string[];
}

interface PromptConfig {
  system: string;
  user: string;
  maxTokens: number;
}

const validWinners = new Set(["a", "b", "tie"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function bulletCount(text: string): number {
  return text.split("\n").filter((line) => line.trim().startsWith("- ")).length;
}

function nonBulletLineCount(text: string): number {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("- ")).length;
}

export function validateComparisonContent(
  content: ComparisonContent,
  pkgA: PackageData,
  pkgB: PackageData
): ContentValidationResult {
  const violations: string[] = [];
  const verdict = asString(content.verdict);
  const verdictWords = wordCount(verdict);

  if (!verdict) {
    violations.push("verdict is missing");
  } else if (verdictWords < 550) {
    violations.push(`verdict has ${verdictWords} words, expected at least 550`);
  }

  if (/\bPackage\s+[AB]\b|\bthe first package\b|\bthe second package\b/i.test(verdict)) {
    violations.push("verdict uses generic package labels instead of actual package names");
  }

  const criteria = isRecord(content.criteria) ? content.criteria : null;
  const criteriaEntries = criteria ? Object.entries(criteria) : [];

  if (!criteria) {
    violations.push("criteria object is missing");
  } else if (criteriaEntries.length < 12 || criteriaEntries.length > 16) {
    violations.push(`criteria has ${criteriaEntries.length} entries, expected 12-16`);
  }

  for (const [name, value] of criteriaEntries) {
    if (!name.trim()) violations.push("criteria contains an empty name");
    if (!isRecord(value)) {
      violations.push(`criterion "${name}" is not an object`);
      continue;
    }

    if (!asString(value.a).trim()) violations.push(`criterion "${name}" is missing assessment a`);
    if (!asString(value.b).trim()) violations.push(`criterion "${name}" is missing assessment b`);
    if (!validWinners.has(asString(value.winner))) {
      violations.push(`criterion "${name}" has invalid winner "${asString(value.winner)}"`);
    }
  }

  if (verdict) {
    const metricValidation = validateMetricClaims(verdict, pkgA, pkgB);
    violations.push(...metricValidation.violations);
  }

  return { valid: violations.length === 0, violations };
}

export function validatePackageSummaryContent(
  content: PackageSummaryContent
): ContentValidationResult {
  const violations: string[] = [];
  const summary = asString(content.summary);
  const whenToUse = asString(content.whenToUse);
  const whenNotToUse = asString(content.whenNotToUse);
  const summaryWords = wordCount(summary);
  const useBullets = bulletCount(whenToUse);
  const notUseBullets = bulletCount(whenNotToUse);

  if (!summary) {
    violations.push("summary is missing");
  } else if (summaryWords < 250) {
    violations.push(`summary has ${summaryWords} words, expected at least 250`);
  }

  if (useBullets < 5 || useBullets > 8) {
    violations.push(`whenToUse has ${useBullets} bullet points, expected 5-8`);
  }

  if (notUseBullets < 5 || notUseBullets > 8) {
    violations.push(`whenNotToUse has ${notUseBullets} bullet points, expected 5-8`);
  }

  if (nonBulletLineCount(whenToUse) > 0) {
    violations.push("whenToUse contains non-bullet lines");
  }

  if (nonBulletLineCount(whenNotToUse) > 0) {
    violations.push("whenNotToUse contains non-bullet lines");
  }

  return { valid: violations.length === 0, violations };
}

export function validateCategoryOverviewContent(
  content: CategoryOverviewContent
): ContentValidationResult {
  const violations: string[] = [];
  const overview = asString(content.overview);
  const overviewWords = wordCount(overview);

  if (!overview) {
    violations.push("overview is missing");
  } else if (overviewWords < 150) {
    violations.push(`overview has ${overviewWords} words, expected at least 150`);
  }

  return { valid: violations.length === 0, violations };
}

export function buildShapeCorrectionPrompt(
  originalPrompt: PromptConfig,
  violations: string[]
): PromptConfig {
  return {
    system: originalPrompt.system,
    user: `${originalPrompt.user}

═══ CONTENT SHAPE CORRECTION REQUIRED ═══
Your previous response failed validation:
${violations.map((violation) => `- ${violation}`).join("\n")}

Regenerate the ENTIRE JSON response. Keep all factual metric claims consistent with the provided data.`,
    maxTokens: originalPrompt.maxTokens,
  };
}

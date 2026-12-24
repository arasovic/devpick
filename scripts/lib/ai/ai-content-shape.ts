import { validateMetricClaims, type PackageData } from "./prompts";
import { MAX_CRITERION_NAME_CHARS } from "./ai-response-schemas";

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
const genericTypeNames = new Set([
  "any",
  "bigint",
  "boolean",
  "e",
  "k",
  "never",
  "null",
  "number",
  "r",
  "string",
  "symbol",
  "t",
  "undefined",
  "unknown",
  "v",
  "void",
]);
const htmlTagNames = new Set(
  [
    "a abbr acronym address applet area article aside audio b base bdi bdo big blink blockquote body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption figure font footer form frame frameset",
    "h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd keygen label legend li link main map mark marquee math menu meta meter nav noframes noscript object ol optgroup option output p picture plaintext portal pre progress q rp rt ruby",
    "s samp script search section select slot small source span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp foreignobject",
  ]
    .join(" ")
    .split(" ")
);
const angleExpressionPattern = /<([A-Za-z][A-Za-z0-9-]*)([^>]*)>/g;
const genericTypeAtom = String.raw`[A-Za-z_$][\w.$]*(?:\[\])*`;
const genericTuplePattern = new RegExp(
  String.raw`^,\s*${genericTypeAtom}(?:\s*,\s*${genericTypeAtom})*\s*$`
);
const nestedGenericPattern = new RegExp(
  String.raw`^<\s*${genericTypeAtom}(?:\s*,\s*${genericTypeAtom})*\s*$`
);

const reports = String.raw`(?:\w+ly\s+|also\s+)?(?:specif(?:y|ies)|states?|mentions?|establish(?:es)?|indicates?|identif(?:y|ies)|describes?|documents?|discloses?|says?|shows?|confirms?|details?|explains?|lists?|gives?|provides?|names?|reports?|records?|suggests?|points?\s+to|calls?\s+out|emphasi[sz]es?|highlights?|foregrounds?|positions?|supports?)`;
const reported = String.raw`(?:specified|stated|documented|described|detailed|disclosed|mentioned|reported|identified|indicated|listed|supplied)`;
const outsideCondition = String.raw`(?<!\b(?:if|when|whenever|unless|until|while|where|once|that|which|whose)\b[^.;]{0,80})`;
const sourceLeakPattern = new RegExp(
  [
    String.raw`(?<!-)\b(?:supplied|provided|available|given|listed|reported|stated)\s+(?:(?:package|npm|registry|gzip|size)\s+)*(?:details|figures?|metadata|descriptions?|facts|topics|snapshot)\b`,
    String.raw`(?<!-)\b(?:supplied|listed|reported|stated)\s+(?:focus|scope|purpose|evidence|comparison)\b`,
    String.raw`(?<!-)\bsupplied\s+(?:size|version|license|topic|gzip|downloads?)\b`,
    String.raw`\b(?:in|from|by|on|beyond|with|per)\s+(?:the\s+)?(?:supplied|provided|available|given)\s+(?:package\s+)?information\b`,
    String.raw`\b(?:in|by)\s+(?:the\s+)?(?:supplied|provided|available)\s+data\b`,
    String.raw`\b(?:supplied|provided|available)\s+(?:(?:package|project|npm|registry)\s+(?:data|information)\b|(?:data|information)\s+${reports}\b)`,
    String.raw`\b(?:data|details|figures|information|metadata|descriptions?|topics|README)\s+(?:(?:alone|here|provided|supplied|available|above)\s+)*(?:(?:do|does)\s+not\s+${reports}|gives?\s+no|provides?\s+no|(?:is|are)\s+not\s+(?:provided|available|included))\b`,
    String.raw`(?:^|\b(?:the|its|their|package|npm|neither)\s+|['’]s\s+)(?:description|metadata|README)\s+(?:and\s+topics\s+)?${reports}\b`,
    String.raw`\baccording\s+to\s+(?:the|its|their)\s+(?:package\s+)?(?:README|descriptions?|documentation|docs|metadata|data|source)\b`,
    String.raw`\bpackage\s+descriptions?\b`,
    String.raw`(?:^|\b(?:is|are|was|were)\s+)${outsideCondition}not\s+(?:\w+ly\s+)?${reported}\b`,
    String.raw`${outsideCondition}\bno\s+(?:[\w-]+\s+){0,5}(?:information|details?|figures?|specifics|data\s+(?:(?:is|are)\s+)?(?:provided|supplied))\b`,
    String.raw`${outsideCondition}\bno\s+(?:[\w-]+\s+){1,6}(?:(?:is|are)\s+)?${reported}\b`,
    String.raw`\b(?:specified|provided|supplied|listed|given|shown|stated|reported|identified|described|detailed)\s+here\b`,
    String.raw`\b(?:unspecified|undisclosed|unstated)\b`,
    String.raw`\d[\d.,]*\s?(?:[KMB]|thousand|million|billion)?\+?\s+(?:(?:npm|GitHub)\s+)?(?:downloads|stars|forks|issues)\b`,
    String.raw`\b(?:weekly|monthly)\s+(?:npm\s+)?downloads?\b|\bGitHub\s+(?:stars|forks)\b|\bstars?,?\s+(?:and|or)\s+forks?\b|\bopen[\s-]issues?\b`,
  ].join("|"),
  "gi"
);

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

function rejectHtmlLikeContent(violations: string[], field: string, value: string): void {
  if (/<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/[A-Za-z][^>]*>/i.test(value)) {
    violations.push(`${field} contains HTML-like content`);
    return;
  }

  angleExpressionPattern.lastIndex = 0;
  for (const match of value.matchAll(angleExpressionPattern)) {
    const name = match[1];
    const suffix = match[2];
    const lowercaseName = name.toLowerCase();
    const isBareGeneric =
      suffix === "" && (name[0] === name[0].toUpperCase() || genericTypeNames.has(lowercaseName));
    const isGenericTuple = genericTuplePattern.test(suffix);
    const isNestedGeneric = name[0] === name[0].toUpperCase() && nestedGenericPattern.test(suffix);
    const isConstrainedGeneric =
      name[0] === name[0].toUpperCase() &&
      /^\s+extends\s+[A-Za-z_$][\w.$]*(?:\s*[|&]\s*[A-Za-z_$][\w.$]*)*\s*$/.test(suffix);

    if (
      htmlTagNames.has(lowercaseName) ||
      name.includes("-") ||
      (!isBareGeneric && !isGenericTuple && !isNestedGeneric && !isConstrainedGeneric)
    ) {
      violations.push(`${field} contains HTML-like content`);
      return;
    }
  }
}

function rejectSourceLeaks(violations: string[], field: string, value: string): void {
  const phrases = new Set(Array.from(value.matchAll(sourceLeakPattern), ([phrase]) => phrase));
  if (phrases.size > 0) {
    violations.push(
      `${field} mentions its source, missing information or popularity counts: ${JSON.stringify([...phrases])}`
    );
  }
}

function validateComparisonContentShape(
  content: ComparisonContent,
  pkgA: PackageData,
  pkgB: PackageData
): ContentValidationResult {
  const violations: string[] = [];
  const verdict = asString(content.verdict);
  const verdictWords = wordCount(verdict);

  if (!verdict) {
    violations.push("verdict is missing");
  } else if (verdictWords < 120) {
    violations.push(`verdict has ${verdictWords} words, expected at least 120`);
  }
  rejectHtmlLikeContent(violations, "verdict", verdict);
  rejectSourceLeaks(violations, "verdict", verdict);

  if (/\bPackage\s+[AB]\b|\bthe first package\b|\bthe second package\b/i.test(verdict)) {
    violations.push("verdict uses generic package labels instead of actual package names");
  }

  const criteria = isRecord(content.criteria) ? content.criteria : null;
  const criteriaEntries = criteria ? Object.entries(criteria) : [];

  if (!criteria) {
    violations.push("criteria object is missing");
  } else if (criteriaEntries.length < 3 || criteriaEntries.length > 10) {
    violations.push(`criteria has ${criteriaEntries.length} entries, expected 3-10`);
  }

  for (const [name, value] of criteriaEntries) {
    rejectHtmlLikeContent(violations, `criterion name "${name}"`, name);
    rejectSourceLeaks(violations, `criterion name "${name}"`, name);
    if (!name.trim()) violations.push("criteria contains an empty name");
    if (name.length > MAX_CRITERION_NAME_CHARS) {
      violations.push(
        `criterion name exceeds ${MAX_CRITERION_NAME_CHARS} characters (the generated criteria.<name>.a/b path must fit the 200-character path limit)`
      );
    }
    if (!isRecord(value)) {
      violations.push(`criterion "${name}" is not an object`);
      continue;
    }

    const assessmentA = asString(value.a);
    const assessmentB = asString(value.b);
    if (!assessmentA.trim()) violations.push(`criterion "${name}" is missing assessment a`);
    if (!assessmentB.trim()) violations.push(`criterion "${name}" is missing assessment b`);
    rejectHtmlLikeContent(violations, `criterion "${name}" assessment a`, assessmentA);
    rejectHtmlLikeContent(violations, `criterion "${name}" assessment b`, assessmentB);
    rejectSourceLeaks(violations, `criterion "${name}" assessment a`, assessmentA);
    rejectSourceLeaks(violations, `criterion "${name}" assessment b`, assessmentB);
    if (!validWinners.has(asString(value.winner))) {
      violations.push(`criterion "${name}" has invalid winner "${asString(value.winner)}"`);
    }
  }

  return { valid: violations.length === 0, violations };
}

export function validateComparisonContent(
  content: ComparisonContent,
  pkgA: PackageData,
  pkgB: PackageData
): ContentValidationResult {
  const shape = validateComparisonContentShape(content, pkgA, pkgB);
  const verdict = asString(content.verdict);
  if (verdict) {
    const metricValidation = validateMetricClaims(verdict, pkgA, pkgB);
    shape.violations.push(...metricValidation.violations);
    shape.valid = shape.violations.length === 0;
  }
  return shape;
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
  } else if (summaryWords < 70) {
    violations.push(`summary has ${summaryWords} words, expected at least 70`);
  }
  rejectHtmlLikeContent(violations, "summary", summary);
  rejectHtmlLikeContent(violations, "whenToUse", whenToUse);
  rejectHtmlLikeContent(violations, "whenNotToUse", whenNotToUse);
  rejectSourceLeaks(violations, "summary", summary);
  rejectSourceLeaks(violations, "whenToUse", whenToUse);
  rejectSourceLeaks(violations, "whenNotToUse", whenNotToUse);

  if (useBullets < 2 || useBullets > 6) {
    violations.push(`whenToUse has ${useBullets} bullet points, expected 2-6`);
  }

  if (notUseBullets < 2 || notUseBullets > 6) {
    violations.push(`whenNotToUse has ${notUseBullets} bullet points, expected 2-6`);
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
  } else if (overviewWords < 80) {
    violations.push(`overview has ${overviewWords} words, expected at least 80`);
  }
  rejectHtmlLikeContent(violations, "overview", overview);
  rejectSourceLeaks(violations, "overview", overview);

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

Regenerate the ENTIRE JSON response. Keep every size claim consistent with the facts above.`,
    maxTokens: originalPrompt.maxTokens,
  };
}

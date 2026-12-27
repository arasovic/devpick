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

const MIN_CRITERIA = 3;
const MAX_CRITERIA = 10;

interface PromptConfig {
  system: string;
  user: string;
  maxTokens: number;
}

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

const reports = String.raw`(?:\w+ly\s+|also\s+)?(?:specif(?:y|ies)|states?|mentions?|establish(?:es)?|indicates?|identif(?:y|ies)|describes?|documents?|discloses?|says?|shows?|confirms?|details?|explains?|lists?|gives?|provides?|illustrates?|covers?|names?|reports?|records?|suggests?|points?\s+to|calls?\s+out|emphasi[sz]es?|highlights?|foregrounds?|positions?|supports?)`;
const reported = String.raw`(?:specified|stated|documented|described|detailed|disclosed|mentioned|reported|identified|indicated|listed|supplied)`;
const outsideCondition = String.raw`(?<!\b(?:if|when|whenever|unless|until|while|where|once|that|which|whose)\b[^.;]{0,80})`;
const functionWord = String.raw`(?:an?|and|as|at|by|for|from|in|its|on|or|the|through|to|via|when|with)\b`;
const writesFile = String.raw`\b(?:(?:add|append|insert|keep|maintain|refresh|sync)(?:s|ing)?|(?:creat|generat|produc|updat|writ)(?:e|es|ing))\s+(?:(?!(?:as|by|from|in|per)\b)[\w@/.'’-]+\s+){0,6}`;
const sourceLeakPattern = new RegExp(
  [
    String.raw`(?<!-)\b(?:supplied|provided|available|given|listed|reported|stated)\s+(?:(?:package|project|API|npm|registry|gzip|size)\s+)*(?:details|figures?|measurements?|metadata|descriptions?|documentation|excerpts?|facts|topics|snapshot)\b`,
    String.raw`(?<!-)\b(?:supplied|listed|reported|stated)\s+(?:focus|scope|purpose|evidence|comparison)\b`,
    String.raw`(?<!-)\bsupplied\s+(?:API(?!\s+key)|packages|size|version|license|status|topic|gzip|downloads?|(?:[\w@/.-]+\s+)?(?:material|requirements?))\b`,
    String.raw`(?<!-)\b(?:supplied|provided)\s+(?:[\w@/.-]+\s+)?(?:examples?|usage)\b(?!\s+(?:apps?|code|pages?|projects?)\b)`,
    String.raw`\bstated\b(?!\s+(?:as|explicitly|otherwise)\b)`,
    String.raw`\b(?:in|from|by|on|beyond|with|per)\s+(?:the\s+)?(?:supplied|provided|available|given)\s+(?:package\s+)?information\b`,
    String.raw`\b(?:in|by)\s+(?:the\s+)?(?:supplied|provided|available)\s+data\b`,
    String.raw`\b(?:supplied|provided|available)\s+(?:(?:package|project|npm|registry)\s+(?:data|information)\b|(?:data|information)\s+${reports}\b)`,
    String.raw`\b(?:data|details|facts|figures|information|measurements?|metadata|descriptions?|documentation|excerpt|topics|README)\s+(?:(?:alone|here|provided|supplied|available|above)\s+)*(?:(?:do|does)\s+not\s+${reports}|gives?\s+no|provides?\s+no)\b`,
    String.raw`${outsideCondition}\b(?:data|details|figures|information|metadata|descriptions?|topics|README)\s+(?:(?:alone|here|provided|supplied|available|above)\s+)*(?:is|are)\s+not\s+(?:provided|available|included)\b`,
    String.raw`(?:^|\b(?:the|its|their|package|project|npm|neither)\s+|['’]s\s+)(?:description|documentation|metadata|README)\s+(?:and\s+topics\s+)?${reports}\b`,
    String.raw`(?:\b(?:its|their)|['’]s)\s+(?:(?:code|first|usage)\s+)?example\s+(?!apps?\b|code\b|pages?\b|projects?\b)`,
    String.raw`(?:\bthe|^|[.;])\s*example\s+(?:uses?|express(?:es)?|shows?)\b|\bin\s+(?:the|its|their)\s+(?:[\w-]+\s+)?example\b`,
    String.raw`(?:\b(?:is|are)\s+(?:\w+ly\s+)?|\bnot\s+|(?:^|[.;]\s+)(?:\w+ly\s+)?)(?:described\s+(?:as|specifically)|(?:positioned|presented)\s+as)\b`,
    String.raw`\balso\s+(?:described|documented)\b|\bdescribed\s+for\b|\bdocumented\s+emphasis\b|\bidentified\s+as\b|\b(?:support|usage)\s+is\s+(?:\w+ly\s+)?(?:described|documented|emphasi[sz]ed|specified)\b`,
    String.raw`\bnot\s+marked\s+(?:as\s+)?(?:archived|deprecated)\b`,
    String.raw`(?:^|[.;]\s+|\b(?:the|its|their)\s+|['’]s\s+)(?:descriptions?|topics)\s+(?:and\s+(?:descriptions?|topics)\s+)?(?:also\s+)?(?:distinguish|include|identif|cent(?:er|re)|emphasi|connect|specifically)\w*`,
    String.raw`\blisted\s+(?:[\w-]+\s+){0,3}(?:sizes?|figures?|package|option|plugins|capabilities|support)\b`,
    String.raw`\bREADME(?:['’]s\b|\s+(?:code\s+)?(?:example|excerpt)\b)`,
    String.raw`(?:\b(?:the|this|its|their)|['’]s)\s+excerpts?\s+(?:(?:also|does\s+not|do\s+not)\s+)?(?:focus(?:es)?|uses?|${reports})\b`,
    String.raw`${outsideCondition}\b(?:no\s+(?:[\w-]+\s+){1,6}(?:is|are)|(?:is|are)\s+not)\s+(?<!\b(?:connections?|handshakes?|sessions?|sockets?)\s+(?:is|are)\s+(?:not\s+)?)established\b`,
    String.raw`\baccording\s+to\s+(?:the|its|their)\s+(?:package\s+)?(?:README|descriptions?|documentation|docs|metadata|data|source)\b`,
    String.raw`\b(?:package|project)\s+descriptions?\b`,
    String.raw`\bdescribes?\s+(?:TypeScript\s+(?:as|support|typing)|support|use\s+across)\b|\bexplicitly\s+emphasi[sz]\w*|\bspecified\s+(?:newer|recent)\b|\bshown\s+(?:API|setup|usage|workflow)\b`,
    String.raw`(?:^|\b(?:is|are|was|were)\s+)${outsideCondition}not\s+(?:\w+ly\s+)?${reported}\b`,
    String.raw`${outsideCondition}\bno\s+(?:[\w-]+\s+){0,5}(?:information|details?|figures?|specifics|data\s+(?:(?:is|are)\s+)?(?:provided|supplied))\b`,
    String.raw`${outsideCondition}\bno\s+(?:[\w-]+\s+){1,6}(?:(?:is|are)\s+)?${reported}\b`,
    String.raw`(?<!\b(?:choices?|libraries|options?|packages|represented|tools)\s+)\bhere\b`,
    String.raw`\b(?:unspecified|undisclosed|unstated)\b`,
    String.raw`(?<!-)\b(?:supplied|provided)\s+(?:(?!${functionWord})[\w@/.-]+\s+){0,3}(?:context|documentation|guidance|information|materials?|summary)\b`,
    String.raw`(?<!-)\b(?:supplied|the\s+provided)\s+setup\b(?!\s+(?:command|file|function|script)s?\b)`,
    String.raw`(?<!(?<!\bthe\s+)\boclif\s+|${writesFile})\bREADME\b(?!\s+(?:commands?|files?|generation|updates?)\b|\.md\b|\`)`,
    String.raw`\bwithout\s+(?:an?|any|the)\s+(?:stated|documented|described)\b`,
    String.raw`\bno\s+(?!(?:[\w-]+\s+){0,5}(?:connections?|handshakes?|sessions?|sockets?)\b)(?:[\w-]+\s+){1,6}established\b`,
    String.raw`\b(?:capabilities|features)\s+(?:to\s+attribute\s+to|of\s+this\s+(?:npm\s+)?package)\b`,
    String.raw`(?:\b(?:the|its|their|other|additional)|['’]s)\s+(?:described|listed)\b`,
    String.raw`\b(?:package|project)\s+materials\b`,
    String.raw`\b(?:the|this|your)\s+prompt\s+(?:also\s+)?(?:describes?|states?|says?|mentions?|specif(?:y|ies)|identif(?:y|ies)|indicates?|notes?)\b`,
    String.raw`\d[\d.,]*\s?(?:[KMB]|thousand|million|billion)?\+?\s+(?:(?:npm|GitHub)\s+)?(?:downloads|stars|forks|issues)\b`,
    String.raw`\b(?:weekly|monthly)\s+(?:npm\s+)?downloads?\b|\bGitHub\s+(?:stars|forks)\b|\bstars?,?\s+(?:and|or)\s+forks?\b|\bopen[\s-]issues?\b`,
  ].join("|"),
  "gi"
);
const platformVersion = String.raw`(?<!\b(?:APIs?|AWS|HTTP|Manifest|Node(?:\.js)?|OAuth|TLS|TypeScript|UUIDs?)[\s(:>=]+(?:versions?\s+)?v?)`;
const sizeOrVersionPattern = new RegExp(
  [
    String.raw`\b\d[\d.,]*\s?(?:[KMG]i?B|(?:kilo|mega|giga)?bytes?)\b`,
    String.raw`${platformVersion}(?<![\w./-])v(?!8\b)\d[\d.]*\b(?!\s+(?:client|endpoints?|signatures?|(?:(?:Mail|REST|Send|Web)\s+){0,2}APIs?)\b)`,
    String.raw`${platformVersion}\bversions?\s+v?\d[\d.]*`,
    String.raw`${platformVersion}(?<![\d.])\d+\.\d+\.\d+(?!\.?\d)`,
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

function hasWord(text: string): boolean {
  return /\p{L}/u.test(text);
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

function rejectUnfinishedText(violations: string[], field: string, value: string): void {
  const lines = value.split("\n").map((line) => line.trim());
  if (lines.some((line) => line !== "" && !/[.!?][`"'”’)]*$/.test(line))) {
    violations.push(`${field} has a line that does not end with a full sentence`);
  }
}

function hideNumbers(text: string): string {
  return text.replace(/\d[\d.,]*/g, "N");
}

function hideFlaggedNumbers(text: string): string {
  return [sourceLeakPattern, sizeOrVersionPattern].reduce(
    (masked, pattern) => masked.replace(pattern, hideNumbers),
    text
  );
}

function rejectSourceLeaks(violations: string[], field: string, value: string): void {
  for (const [pattern, problem] of [
    [sourceLeakPattern, "mentions its source, missing information or popularity counts"],
    [sizeOrVersionPattern, "states a size or a version number"],
  ] as const) {
    const phrases = new Set(Array.from(value.matchAll(pattern), ([phrase]) => hideNumbers(phrase)));
    if (phrases.size > 0) {
      violations.push(`${field} ${problem}: ${JSON.stringify([...phrases])}`);
    }
  }
}

export function dropUnsupportedCriteria(content: ComparisonContent): ComparisonContent {
  if (!isRecord(content.criteria)) return content;
  const supported = Object.entries(content.criteria).filter(([name, value]) => {
    const violations: string[] = [];
    const assessments = isRecord(value) ? [asString(value.a), asString(value.b)] : [];
    for (const text of [name, ...assessments]) rejectSourceLeaks(violations, name, text);
    return violations.length === 0 && assessments.every(hasWord);
  });
  if (supported.length < MIN_CRITERIA) return content;
  return { ...content, criteria: Object.fromEntries(supported) };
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
  rejectUnfinishedText(violations, "verdict", verdict);
  rejectSourceLeaks(violations, "verdict", verdict);

  if (/\b[Pp]ackage\s+[AB]\b|\b[Tt]he (?:first|second) package\b/.test(verdict)) {
    violations.push("verdict uses generic package labels instead of actual package names");
  }

  const criteria = isRecord(content.criteria) ? content.criteria : null;
  const criteriaEntries = criteria ? Object.entries(criteria) : [];

  if (!criteria) {
    violations.push("criteria object is missing");
  } else if (criteriaEntries.length < MIN_CRITERIA || criteriaEntries.length > MAX_CRITERIA) {
    violations.push(
      `criteria has ${criteriaEntries.length} entries, expected ${MIN_CRITERIA}-${MAX_CRITERIA}`
    );
  }

  for (const [name, value] of criteriaEntries) {
    const label = hideFlaggedNumbers(name);
    rejectHtmlLikeContent(violations, `criterion name "${label}"`, name);
    rejectSourceLeaks(violations, `criterion name "${label}"`, name);
    if (!name.trim()) violations.push("criteria contains an empty name");
    if (name.length > MAX_CRITERION_NAME_CHARS) {
      violations.push(
        `criterion name exceeds ${MAX_CRITERION_NAME_CHARS} characters (the generated criteria.<name>.a/b path must fit the 200-character path limit)`
      );
    }
    if (!isRecord(value)) {
      violations.push(`criterion "${label}" is not an object`);
      continue;
    }

    const assessmentA = asString(value.a);
    const assessmentB = asString(value.b);
    if (!hasWord(assessmentA)) violations.push(`criterion "${label}" is missing assessment a`);
    if (!hasWord(assessmentB)) violations.push(`criterion "${label}" is missing assessment b`);
    rejectHtmlLikeContent(violations, `criterion "${label}" assessment a`, assessmentA);
    rejectHtmlLikeContent(violations, `criterion "${label}" assessment b`, assessmentB);
    rejectSourceLeaks(violations, `criterion "${label}" assessment a`, assessmentA);
    rejectSourceLeaks(violations, `criterion "${label}" assessment b`, assessmentB);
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
  rejectUnfinishedText(violations, "summary", summary);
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
  rejectUnfinishedText(violations, "overview", overview);
  rejectSourceLeaks(violations, "overview", overview);

  return { valid: violations.length === 0, violations };
}

export function buildShapeCorrectionPrompt(
  originalPrompt: PromptConfig,
  previousResponse: unknown,
  violations: string[]
): PromptConfig {
  return {
    system: originalPrompt.system,
    user: `${originalPrompt.user}

═══ YOUR PREVIOUS RESPONSE ═══
${hideFlaggedNumbers(JSON.stringify(previousResponse))}

═══ CONTENT SHAPE CORRECTION REQUIRED ═══
Your previous response failed validation:
${violations.map((violation) => `- ${violation}`).join("\n")}

Regenerate the ENTIRE JSON response and keep the parts that passed. Rewrite each sentence that holds a quoted phrase so that only a plain statement about the package remains, or drop the sentence. All rules above still apply.`,
    maxTokens: originalPrompt.maxTokens,
  };
}

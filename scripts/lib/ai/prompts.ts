import { formatBytes, formatNumber } from "../../../src/lib/format";
import { sanitizePromptMetadata } from "./prompt-metadata";

export interface PackageData {
  name: string;
  description?: string | null;
  latestVersion?: string | null;
  license?: string | null;
  weeklyDownloads?: number | null;
  stars?: number | null;
  forks?: number | null;
  openIssues?: number | null;
  lastPush?: Date | null;
  unpackedSize?: number | null;
  gzipSizeBytes?: number | null;
  topics?: string[] | null;
  categoryNames?: string[];
}

function buildPackageBlock(pkg: PackageData, label?: string): string {
  const lines: string[] = [];
  const safeName = sanitizePromptMetadata(pkg.name, 120);
  const prefix = label ? `${sanitizePromptMetadata(label, 180)}: ` : "";

  lines.push(`${prefix}${safeName}`);
  if (pkg.description) lines.push(`  Description: ${sanitizePromptMetadata(pkg.description, 500)}`);
  if (pkg.latestVersion) lines.push(`  Version: ${sanitizePromptMetadata(pkg.latestVersion, 80)}`);
  if (pkg.license) lines.push(`  License: ${sanitizePromptMetadata(pkg.license, 120)}`);
  if (pkg.weeklyDownloads != null)
    lines.push(`  Weekly downloads: ${formatNumber(pkg.weeklyDownloads)}`);
  if (pkg.stars != null) lines.push(`  GitHub stars: ${formatNumber(pkg.stars)}`);
  if (pkg.forks != null) lines.push(`  GitHub forks: ${formatNumber(pkg.forks)}`);
  if (pkg.openIssues != null) lines.push(`  Open issues: ${formatNumber(pkg.openIssues)}`);
  if (pkg.lastPush) lines.push(`  Last updated: ${pkg.lastPush.toISOString().split("T")[0]}`);
  if (pkg.unpackedSize != null) lines.push(`  Unpacked size: ${formatBytes(pkg.unpackedSize)}`);
  if (pkg.gzipSizeBytes != null)
    lines.push(`  Bundle size (gzip): ${formatBytes(pkg.gzipSizeBytes)}`);
  if (pkg.topics?.length) {
    const topics = pkg.topics.map((topic) => sanitizePromptMetadata(topic, 80)).filter(Boolean);
    if (topics.length) lines.push(`  Topics: ${topics.join(", ")}`);
  }
  if (pkg.categoryNames?.length) {
    const categoryNames = pkg.categoryNames
      .map((category) => sanitizePromptMetadata(category, 120))
      .filter(Boolean);
    if (categoryNames.length) lines.push(`  Categories: ${categoryNames.join(", ")}`);
  }

  return lines.join("\n");
}

interface MetricFact {
  keyword: string;
  aliases: string[];
  leader: string;
  loser: string;
  leaderVal: string;
  loserVal: string;
}

function buildMetricFacts(pkgA: PackageData, pkgB: PackageData): MetricFact[] {
  const facts: MetricFact[] = [];

  function add(
    keyword: string,
    aliases: string[],
    a: number | null | undefined,
    b: number | null | undefined,
    higherIsBetter: boolean,
    fmt: (n: number) => string = formatNumber
  ) {
    if (a == null || b == null || a === b) return;
    const aWins = higherIsBetter ? a > b : a < b;
    facts.push({
      keyword,
      aliases,
      leader: aWins ? pkgA.name : pkgB.name,
      loser: aWins ? pkgB.name : pkgA.name,
      leaderVal: fmt(aWins ? a : b),
      loserVal: fmt(aWins ? b : a),
    });
  }

  add(
    "downloads",
    ["download", "downloaded", "weekly download", "npm download"],
    pkgA.weeklyDownloads,
    pkgB.weeklyDownloads,
    true
  );
  add("stars", ["star", "github star", "starred"], pkgA.stars, pkgB.stars, true);
  add("forks", ["fork", "forked"], pkgA.forks, pkgB.forks, true);
  add("issues", ["issue", "open issue"], pkgA.openIssues, pkgB.openIssues, false);
  add(
    "unpacked size",
    ["unpacked", "install size", "package size"],
    pkgA.unpackedSize,
    pkgB.unpackedSize,
    false,
    formatBytes
  );
  add(
    "bundle size",
    ["bundle", "gzip", "minified"],
    pkgA.gzipSizeBytes,
    pkgB.gzipSizeBytes,
    false,
    formatBytes
  );

  return facts;
}

function buildMetricComparison(facts: MetricFact[]): string {
  if (facts.length === 0) return "";
  const lines = facts.map(
    (f) =>
      `  ${f.keyword}: ${sanitizePromptMetadata(f.leader, 120)} leads (${f.leaderVal} vs ${f.loserVal})`
  );
  return `\n═══ DATA COMPARISON (ground truth — do not contradict) ═══\n${lines.join("\n")}\nThese comparisons are computed from real data. Your text MUST be consistent with them.\n`;
}

export function validateMetricClaims(
  text: string,
  pkgA: PackageData,
  pkgB: PackageData
): { valid: boolean; violations: string[] } {
  const facts = buildMetricFacts(pkgA, pkgB);
  const violations: string[] = [];

  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0);

  const leaderByKeyword = new Map<string, string>();
  for (const fact of facts) {
    for (const kw of [fact.keyword, ...fact.aliases]) {
      leaderByKeyword.set(kw.toLowerCase(), fact.leader);
    }
  }

  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentions = (lowerText: string, keyword: string) =>
    new RegExp(`\\b${esc(keyword.toLowerCase())}(?:s|d|ed|ped)?\\b`).test(lowerText);

  for (const fact of facts) {
    const allKeywords = [fact.keyword, ...fact.aliases];
    const loserLower = fact.loser.toLowerCase();
    const leaderLower = fact.leader.toLowerCase();
    const loserRe = esc(loserLower);
    const leaderRe = esc(leaderLower);
    let violated = false;

    for (const sentence of sentences) {
      if (violated) break;
      const lower = sentence.toLowerCase();

      const mentionsMetric = allKeywords.some((kw) => mentions(lower, kw));
      if (!mentionsMetric) continue;

      if (lower.includes(loserLower)) {
        const loserLeadPatterns = [
          new RegExp(
            `${loserRe}\\b[\\s\\S]*?\\b(?:leads?|leading|ahead|dominant|surpass(?:es|ing)?|exceed(?:s|ing)?|outperform(?:s|ing)?|outpac(?:es|ing)?)\\b`,
            "i"
          ),
          new RegExp(
            `${loserRe}\\b[\\s\\S]*?\\bhaving\\s+(?:a\\s+)?(?:notable|significant|clear|strong)?\\s*lead`,
            "i"
          ),
          new RegExp(
            `\\b(?:notable|significant|clear|strong)\\s+lead[\\s\\S]*?\\b${loserRe}\\b`,
            "i"
          ),
        ];

        if (loserLeadPatterns.some((p) => p.test(sentence))) {
          let loserLeadsElsewhere = false;
          for (const [kw, leader] of leaderByKeyword) {
            if (mentions(lower, kw) && leader === fact.loser) {
              loserLeadsElsewhere = true;
              break;
            }
          }

          if (!loserLeadsElsewhere) {
            violations.push(
              `WRONG: Text claims ${fact.loser} leads in ${fact.keyword}, but ${fact.leader} actually leads (${fact.leaderVal} vs ${fact.loserVal})`
            );
            violated = true;
          }
        }
      }

      if (!violated && lower.includes(leaderLower)) {
        const leaderBehindPatterns = [
          new RegExp(`${leaderRe}\\b[\\s\\S]*?\\b(?:behind|trail(?:s|ing)?|los(?:es|ing))\\b`, "i"),
        ];

        if (leaderBehindPatterns.some((p) => p.test(sentence))) {
          let leaderTrailsElsewhere = false;
          for (const [kw, leader] of leaderByKeyword) {
            if (mentions(lower, kw) && leader !== fact.leader) {
              leaderTrailsElsewhere = true;
              break;
            }
          }

          if (!leaderTrailsElsewhere) {
            violations.push(
              `WRONG: Text claims ${fact.leader} is behind in ${fact.keyword}, but ${fact.leader} actually leads (${fact.leaderVal} vs ${fact.loserVal})`
            );
            violated = true;
          }
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

export function buildComparisonPrompt(pkgA: PackageData, pkgB: PackageData, context?: string) {
  const system = `You are a senior developer writing npm package comparisons for devpick.co, a developer tools comparison website. Your audience is developers evaluating which package to adopt. Write objectively and concisely. Respond in English only. Output valid JSON.`;
  const pkgAName = sanitizePromptMetadata(pkgA.name, 120);
  const pkgBName = sanitizePromptMetadata(pkgB.name, 120);

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your analysis where relevant. Do not ignore it.\n`
    : "";

  const metricBlock = buildMetricComparison(buildMetricFacts(pkgA, pkgB));

  const user = `Compare these two npm packages:

${buildPackageBlock(pkgA, `"a" = ${pkgAName}`)}

${buildPackageBlock(pkgB, `"b" = ${pkgBName}`)}
${metricBlock}${contextBlock}
Return JSON in this exact structure:
{
  "verdict": "string — 7-9 short paragraphs separated by \\n\\n",
  "criteria": {
    "Criterion Name": { "a": "short assessment for ${pkgAName}", "b": "short assessment for ${pkgBName}", "winner": "a" | "b" | "tie" }
  }
}


═══ VERDICT RULES ═══
- Write 7-9 SHORT paragraphs. Separate each with a literal \\n\\n inside the JSON string.
- Each paragraph: 2-3 sentences. Keep paragraphs scannable — developers skim, not read.
- MINIMUM 600 words total — this is a hard requirement. Aim for 650-750 words across all paragraphs.
- Cover these topics across your paragraphs (one topic per paragraph, in order):
  1. What ${pkgAName} is best at — core philosophy and primary audience.
  2. What ${pkgBName} is best at — core philosophy and primary audience.
  3. Key architectural difference — API design, data flow, or internal mechanism.
  4. A second technical difference — rendering strategy, plugin model, or extension approach.
  5. Developer experience contrast — learning curve, TypeScript support, tooling, or debugging.
  6. Performance or bundle size considerations (if meaningfully different).
  7. Practical recommendation — when to pick one over the other, with concrete scenarios.
  8. (if relevant) Migration path, ecosystem lock-in, or long-term maintenance.
  9. (if relevant) Edge cases, niche use cases, or emerging trends.
- ALWAYS use actual package names ("${pkgAName}", "${pkgBName}"). NEVER write "Package A", "Package B", "the first package", or "the second package".
- Provide genuine insight and recommendations. Do NOT just restate numbers from the data above.
- Do NOT use bullet points, lists, markdown, or any formatting inside the verdict.

═══ CRITERIA RULES ═══
- Choose 12-16 criteria relevant to these specific packages.
- Criteria MUST compare conceptual differences, NOT restate raw metrics. FORBIDDEN criteria names: "License", "Topics", "Description", "Weekly Downloads", "GitHub Stars", "GitHub Forks", "Open Issues", "Last Updated", "Unpacked Size", "Bundle Size", "Popularity", "Community Size", "Codebase Activity", "Maintenance Activity", "Market Adoption", "Physical Size", "Development Status", "Project Size".
- GOOD criteria examples: "TypeScript Support", "Learning Curve", "Plugin Ecosystem", "Migration Path", "SSR Support", "Reactivity Model", "Error Handling", "Middleware Architecture", "Schema Declaration", "Query Builder Syntax".
- Each criterion must represent a meaningful difference between the two packages.
- Assessments ("a"/"b") should be descriptive phrases (e.g., "Minimal at 1.1 kB gzip, zero dependencies"), not just raw numbers.
- "winner" must be exactly "a", "b", or "tie".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT mention any packages, libraries, or tools other than ${pkgAName} and ${pkgBName}.
- Do NOT include promotional language or subjective superlatives ("amazing", "best-in-class").

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to ${pkgAName} and ${pkgBName}. Do NOT write text that could apply to any two packages.
- Reference concrete API differences, architectural patterns, or ecosystem-specific details.
- Avoid filler phrases: "both are popular", "it depends on your needs", "widely adopted", "each has its strengths".
- If a package has unusual distribution (e.g., not primarily distributed via npm), address it directly.`;

  return { system, user, maxTokens: 3500 };
}

export function buildPackageSummaryPrompt(pkg: PackageData, context?: string) {
  const system = `You are a senior developer writing concise package guides for devpick.co, a developer tools comparison website. Write practically and objectively. Respond in English only. Output valid JSON.`;
  const pkgName = sanitizePromptMetadata(pkg.name, 120);

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your guide where relevant. Do not ignore it.\n`
    : "";

  const user = `Write a developer guide for this npm package:

${buildPackageBlock(pkg)}
${contextBlock}
Return JSON in this exact structure:
{
  "summary": "string — 4-6 short paragraphs separated by \\n\\n, 250+ words",
  "whenToUse": "string — bullet list separated by \\n",
  "whenNotToUse": "string — bullet list separated by \\n"
}


═══ SUMMARY RULES ═══
- 4-6 SHORT paragraphs of plain prose. MINIMUM 250 words total — this is a hard requirement. Aim for 300-350 words.
- Each paragraph: 2-3 sentences MAX. Keep paragraphs scannable — developers skim, not read.
- Cover these topics across your paragraphs (one topic per paragraph, in order):
  1. What this package does and the core problem it solves.
  2. Core philosophy, design goals, and primary audience.
  3. Key API patterns or architecture approach — mention specific APIs, hooks, patterns, or mechanisms.
  4. Integration points — what frameworks, tools, or workflows it fits into.
  5. (if relevant) Performance characteristics, bundle size trade-offs, or maturity notes.
  6. (if relevant) Known limitations or caveats developers should be aware of.
- Do NOT use bullet points or markdown formatting in the summary. Use \\n\\n to separate paragraphs.

═══ WHEN TO USE RULES ═══
- 5-8 bullet points. Each on its own line, starting with "- ".
- Each bullet: a specific, actionable use case in 1-2 sentences. Include concrete API or pattern references.
- Reference concrete features of ${pkgName} (e.g., API names, patterns, capabilities).
- FORBIDDEN generic phrases: "when you need a robust solution", "for large-scale applications", "when performance matters", "when you need flexibility".
- GOOD: "When leveraging React Server Components for streaming HTML" or "When using Prisma's declarative schema migrations across multiple environments".
- BAD: "When building large applications" or "When you need a powerful tool".

═══ WHEN NOT TO USE RULES ═══
- 5-8 bullet points (MINIMUM 5). Same format as above.
- Each bullet: a specific reason to avoid in 1-2 sentences, with a concrete alternative approach or workaround.
- FORBIDDEN: "if your project is small", "if you don't need it", "for simple use cases".
- GOOD: "If you only need simple key-value state — React's built-in useState with context is sufficient".
- BAD: "If your project is small and doesn't need this".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT name specific alternative packages. Use general descriptions instead (e.g., "a lighter alternative" not "use zustand instead").
- Do NOT include promotional language.
- Do NOT write paragraphs in whenToUse/whenNotToUse — ONLY "- " prefixed bullet lines separated by \\n.

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to ${pkgName}. Do NOT write generic advice that applies to any npm package.
- Reference concrete features, API patterns, or ecosystem details unique to this package.
- Avoid filler phrases: "when you need a robust solution", "if your project is small", "widely adopted".
- If this package has unusual distribution (e.g., not primarily distributed via npm), mention it.`;

  return { system, user, maxTokens: 1500 };
}

export function buildCategoryOverviewPrompt(
  categoryName: string,
  packageList: Array<{
    name: string;
    weeklyDownloads?: number | null;
  }>,
  context?: string
) {
  const system = `You are a senior developer writing category overviews for devpick.co, a developer tools comparison website. Write concisely and objectively. Respond in English only. Output valid JSON.`;
  const safeCategoryName = sanitizePromptMetadata(categoryName, 120);

  const pkgLines = packageList
    .map((p) => {
      const dl = p.weeklyDownloads != null ? ` (${formatNumber(p.weeklyDownloads)}/week)` : "";
      return `  - ${sanitizePromptMetadata(p.name, 120)}${dl}`;
    })
    .join("\n");

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your overview where relevant. Do not ignore it.\n`
    : "";

  const user = `Write a brief overview for the "${safeCategoryName}" npm package category.

Packages in this category:
${pkgLines}
${contextBlock}
Return JSON in this exact structure:
{
  "overview": "string — 3-4 short paragraphs separated by \\n\\n, 150+ words"
}


═══ OVERVIEW RULES ═══
- 3-4 SHORT paragraphs, 2-3 sentences each. MINIMUM 150 words total. Keep paragraphs scannable.
- Paragraph 1: What problem this category solves and why developers need these tools.
- Paragraph 2: Main approaches or paradigms these packages take.
- Paragraph 3: Key differentiators between the packages listed above.
- Optional paragraph 4: Ecosystem maturity, adoption trends, or emerging patterns.
- Use \\n\\n to separate paragraphs within the JSON string.

═══ STRICT CONSTRAINTS ═══
- ONLY mention packages from the list above. Do NOT reference ANY other packages, tools, libraries, or frameworks.
- Discuss individual packages only when explaining technical differentiators supported by the verified facts above.
- Do NOT use bullet points, lists, or markdown formatting.
- Do NOT include promotional language or subjective superlatives.

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to the ${safeCategoryName} category. Do NOT write generic text about JavaScript packages.
- Reference concrete technical paradigms or approaches that differentiate packages in this category.`;

  return { system, user, maxTokens: 600 };
}

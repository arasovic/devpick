export function buildCategoryClassificationPrompt(
  packageName: string,
  packageDescription: string,
  packageKeywords: string[],
  existingCategories: { slug: string; name: string }[],
): { system: string; user: string; maxTokens: number } {
  const system = `You are a package classification system for devpick.co. Given an npm package, classify it into the most appropriate existing category. Respond in English only. Output valid JSON.`;

  const categoryList = existingCategories
    .map((c) => `  - ${c.slug}: ${c.name}`)
    .join("\n");

  const user = `Classify this npm package into one of the existing categories.

Package: ${packageName}
Description: ${packageDescription || "N/A"}
Keywords: ${packageKeywords.length > 0 ? packageKeywords.join(", ") : "N/A"}

Available categories:
${categoryList}

Return JSON in this exact structure:
{
  "category": "slug-of-best-matching-category-or-none",
  "confidence": "high" | "medium" | "low"
}

Rules:
- Pick the single best matching category slug from the list above.
- If no category fits well, return "none" as the category.
- "high" = obvious fit, "medium" = reasonable fit, "low" = weak/uncertain fit.
- Only return "none" if the package truly does not belong to any listed category.`;

  return { system, user, maxTokens: 50 };
}

interface PackageData {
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

function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

function buildPackageBlock(pkg: PackageData, label?: string): string {
  const lines: string[] = [];
  const prefix = label ? `${label}: ` : "";

  lines.push(`${prefix}${pkg.name}`);
  if (pkg.description) lines.push(`  Description: ${truncate(pkg.description, 500)}`);
  if (pkg.latestVersion) lines.push(`  Version: ${pkg.latestVersion}`);
  if (pkg.license) lines.push(`  License: ${pkg.license}`);
  if (pkg.weeklyDownloads != null) lines.push(`  Weekly downloads: ${formatNumber(pkg.weeklyDownloads)}`);
  if (pkg.stars != null) lines.push(`  GitHub stars: ${formatNumber(pkg.stars)}`);
  if (pkg.forks != null) lines.push(`  GitHub forks: ${formatNumber(pkg.forks)}`);
  if (pkg.openIssues != null) lines.push(`  Open issues: ${formatNumber(pkg.openIssues)}`);
  if (pkg.lastPush) lines.push(`  Last updated: ${pkg.lastPush.toISOString().split("T")[0]}`);
  if (pkg.unpackedSize != null) lines.push(`  Unpacked size: ${formatBytes(pkg.unpackedSize)}`);
  if (pkg.gzipSizeBytes != null) lines.push(`  Bundle size (gzip): ${formatBytes(pkg.gzipSizeBytes)}`);
  if (pkg.topics?.length) lines.push(`  Topics: ${pkg.topics.join(", ")}`);
  if (pkg.categoryNames?.length) lines.push(`  Categories: ${pkg.categoryNames.join(", ")}`);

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

  function add(keyword: string, aliases: string[], a: number | null, b: number | null, higherIsBetter: boolean, fmt: (n: number) => string = formatNumber) {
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

  add("downloads", ["download", "downloaded", "weekly download", "npm download"], pkgA.weeklyDownloads, pkgB.weeklyDownloads, true);
  add("stars", ["star", "github star", "starred"], pkgA.stars, pkgB.stars, true);
  add("forks", ["fork", "forked"], pkgA.forks, pkgB.forks, true);
  add("issues", ["issue", "open issue"], pkgA.openIssues, pkgB.openIssues, false);
  add("unpacked size", ["unpacked", "install size", "package size"], pkgA.unpackedSize, pkgB.unpackedSize, false, formatBytes);
  add("bundle size", ["bundle", "gzip", "minified"], pkgA.gzipSizeBytes, pkgB.gzipSizeBytes, false, formatBytes);

  return facts;
}

function buildMetricComparison(facts: MetricFact[]): string {
  if (facts.length === 0) return "";
  const lines = facts.map((f) => `  ${f.keyword}: ${f.leader} leads (${f.leaderVal} vs ${f.loserVal})`);
  return `\n═══ DATA COMPARISON (ground truth — do not contradict) ═══\n${lines.join("\n")}\nThese comparisons are computed from real data. Your text MUST be consistent with them.\n`;
}

export function validateMetricClaims(
  text: string,
  pkgA: PackageData,
  pkgB: PackageData,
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

      const mentionsMetric = allKeywords.some((kw) => lower.includes(kw.toLowerCase()));
      if (!mentionsMetric) continue;

      if (lower.includes(loserLower)) {
        const loserLeadPatterns = [
          new RegExp(`${loserRe}\\b[\\s\\S]*?\\b(?:leads?|leading|ahead|dominant|surpass(?:es|ing)?|exceed(?:s|ing)?|outperform(?:s|ing)?|outpac(?:es|ing)?)\\b`, "i"),
          new RegExp(`${loserRe}\\b[\\s\\S]*?\\bhaving\\s+(?:a\\s+)?(?:notable|significant|clear|strong)?\\s*lead`, "i"),
          new RegExp(`\\b(?:notable|significant|clear|strong)\\s+lead[\\s\\S]*?\\b${loserRe}\\b`, "i"),
        ];

        if (loserLeadPatterns.some((p) => p.test(sentence))) {
          let loserLeadsElsewhere = false;
          for (const [kw, leader] of leaderByKeyword) {
            if (lower.includes(kw) && leader === fact.loser) {
              loserLeadsElsewhere = true;
              break;
            }
          }

          if (!loserLeadsElsewhere) {
            violations.push(`WRONG: Text claims ${fact.loser} leads in ${fact.keyword}, but ${fact.leader} actually leads (${fact.leaderVal} vs ${fact.loserVal})`);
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
            if (lower.includes(kw) && leader !== fact.leader) {
              leaderTrailsElsewhere = true;
              break;
            }
          }

          if (!leaderTrailsElsewhere) {
            violations.push(`WRONG: Text claims ${fact.leader} is behind in ${fact.keyword}, but ${fact.leader} actually leads (${fact.leaderVal} vs ${fact.loserVal})`);
            violated = true;
          }
        }
      }
    }
  }

  return { valid: violations.length === 0, violations };
}

export function buildCorrectionPrompt(
  originalPrompt: { system: string; user: string; maxTokens: number },
  previousOutput: string,
  violations: string[],
): { system: string; user: string; maxTokens: number } {
  return {
    system: originalPrompt.system,
    user: `${originalPrompt.user}

═══ CORRECTION REQUIRED ═══
Your previous response contained factual errors:
${violations.map((v) => `- ${v}`).join("\n")}

Regenerate the ENTIRE JSON response with these errors fixed. Do not repeat the same mistakes.`,
    maxTokens: originalPrompt.maxTokens,
  };
}

export function buildComparisonPrompt(pkgA: PackageData, pkgB: PackageData, context?: string) {
  const system = `You are a senior developer writing npm package comparisons for devpick.co, a developer tools comparison website. Your audience is developers evaluating which package to adopt. Write objectively and concisely. Respond in English only. Output valid JSON.`;

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your analysis where relevant. Do not ignore it.\n`
    : "";

  const metricBlock = buildMetricComparison(buildMetricFacts(pkgA, pkgB));

  const user = `Compare these two npm packages:

${buildPackageBlock(pkgA, `"a" = ${pkgA.name}`)}

${buildPackageBlock(pkgB, `"b" = ${pkgB.name}`)}
${metricBlock}${contextBlock}
Return JSON in this exact structure:
{
  "verdict": "string — 2-3 short paragraphs separated by \\n\\n",
  "criteria": {
    "Criterion Name": { "a": "short assessment for ${pkgA.name}", "b": "short assessment for ${pkgB.name}", "winner": "a" | "b" | "tie" }
  }
}

═══ VERDICT RULES ═══
- Write 2-3 paragraphs. Separate each with a literal \\n\\n inside the JSON string.
- Each paragraph: 2-3 sentences MAX. Be concise.
- Paragraph 1: Overall positioning — what each package is best at and who it serves.
- Paragraph 2: Practical recommendation — when to pick one over the other based on project size, team experience, or use case.
- Optional paragraph 3: Migration considerations or notable trade-offs.
- ALWAYS use actual package names ("${pkgA.name}", "${pkgB.name}"). NEVER write "Package A", "Package B", "the first package", or "the second package".
- Provide genuine insight and recommendations. Do NOT just restate numbers from the data above.
- Do NOT use bullet points, lists, markdown, or any formatting inside the verdict.

═══ CRITERIA RULES ═══
- Choose 8-12 criteria relevant to these specific packages.
- Criteria MUST compare conceptual differences, NOT restate raw metrics. FORBIDDEN criteria names: "License", "Topics", "Description", "Weekly Downloads", "GitHub Stars", "GitHub Forks", "Open Issues", "Last Updated", "Unpacked Size", "Bundle Size", "Popularity", "Community Size", "Codebase Activity", "Maintenance Activity", "Market Adoption", "Physical Size", "Development Status", "Project Size".
- GOOD criteria examples: "TypeScript Support", "Learning Curve", "Plugin Ecosystem", "Migration Path", "SSR Support", "Reactivity Model", "Error Handling", "Middleware Architecture", "Schema Declaration", "Query Builder Syntax".
- Each criterion must represent a meaningful difference between the two packages.
- Assessments ("a"/"b") should be descriptive phrases (e.g., "Minimal at 1.1 kB gzip, zero dependencies"), not just raw numbers.
- "winner" must be exactly "a", "b", or "tie".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT mention any packages, libraries, or tools other than ${pkgA.name} and ${pkgB.name}.
- Do NOT include promotional language or subjective superlatives ("amazing", "best-in-class").

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to ${pkgA.name} and ${pkgB.name}. Do NOT write text that could apply to any two packages.
- Reference concrete API differences, architectural patterns, or ecosystem-specific details.
- Avoid filler phrases: "both are popular", "it depends on your needs", "widely adopted", "each has its strengths".
- If a package has unusual distribution (e.g., not primarily distributed via npm), address it directly.`;

  return { system, user, maxTokens: 1000 };
}

export function buildPackageSummaryPrompt(pkg: PackageData, context?: string) {
  const system = `You are a senior developer writing concise package guides for devpick.co, a developer tools comparison website. Write practically and objectively. Respond in English only. Output valid JSON.`;

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your guide where relevant. Do not ignore it.\n`
    : "";

  const user = `Write a developer guide for this npm package:

${buildPackageBlock(pkg)}
${contextBlock}
Return JSON in this exact structure:
{
  "summary": "string — 2-3 sentences",
  "whenToUse": "string — bullet list separated by \\n",
  "whenNotToUse": "string — bullet list separated by \\n"
}

═══ SUMMARY RULES ═══
- 2-3 sentences of plain prose. What this package does and why developers choose it.
- Mention at least ONE specific API feature, architecture pattern, or technical differentiator (e.g., "hook-based API", "islands architecture", "middleware pipeline", "declarative schema").
- Do NOT use bullet points or line breaks in the summary.

═══ WHEN TO USE RULES ═══
- 3-5 bullet points. Each on its own line, starting with "- ".
- Each bullet: ONE specific, actionable use case in a single sentence.
- Reference concrete features of ${pkg.name} (e.g., API names, patterns, capabilities).
- FORBIDDEN generic phrases: "when you need a robust solution", "for large-scale applications", "when performance matters", "when you need flexibility".
- GOOD: "When leveraging React Server Components for streaming HTML" or "When using Prisma's declarative schema migrations across multiple environments".
- BAD: "When building large applications" or "When you need a powerful tool".

═══ WHEN NOT TO USE RULES ═══
- 3-5 bullet points. Same format as above.
- Each bullet: ONE specific reason to avoid, with a concrete alternative approach.
- FORBIDDEN: "if your project is small", "if you don't need it", "for simple use cases".
- GOOD: "If you only need simple key-value state — React's built-in useState with context is sufficient".
- BAD: "If your project is small and doesn't need this".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT name specific alternative packages. Use general descriptions instead (e.g., "a lighter alternative" not "use zustand instead").
- Do NOT include promotional language.
- Do NOT write paragraphs in whenToUse/whenNotToUse — ONLY "- " prefixed bullet lines separated by \\n.

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to ${pkg.name}. Do NOT write generic advice that applies to any npm package.
- Reference concrete features, API patterns, or ecosystem details unique to this package.
- Avoid filler phrases: "when you need a robust solution", "if your project is small", "widely adopted".
- If this package has unusual distribution (e.g., not primarily distributed via npm), mention it.`;

  return { system, user, maxTokens: 600 };
}

export function buildCategoryOverviewPrompt(
  categoryName: string,
  packageList: { name: string; weeklyDownloads?: number | null }[],
  context?: string,
) {
  const system = `You are a senior developer writing category overviews for devpick.co, a developer tools comparison website. Write concisely and objectively. Respond in English only. Output valid JSON.`;

  const pkgLines = packageList
    .map((p) => {
      const dl = p.weeklyDownloads != null ? ` (${formatNumber(p.weeklyDownloads)}/week)` : "";
      return `  - ${p.name}${dl}`;
    })
    .join("\n");

  const contextBlock = context
    ? `\n═══ ADDITIONAL CONTEXT ═══\n${context}\nIncorporate this context into your overview where relevant. Do not ignore it.\n`
    : "";

  const user = `Write a brief overview for the "${categoryName}" npm package category.

Packages in this category:
${pkgLines}
${contextBlock}
Return JSON in this exact structure:
{
  "overview": "string — one short paragraph"
}

═══ OVERVIEW RULES ═══
- ONE paragraph, 3-4 sentences MAX. Be concise.
- Sentence 1: What problem this category of packages solves.
- Sentence 2-3: The main approaches or paradigms these packages take.
- Optional sentence 4: A brief note on ecosystem maturity or adoption trends.

═══ STRICT CONSTRAINTS ═══
- ONLY mention packages from the list above. Do NOT reference ANY other packages, tools, libraries, or frameworks.
- Do NOT describe individual packages — focus on the category as a whole.
- Do NOT use bullet points, lists, or markdown formatting.
- Do NOT include promotional language or subjective superlatives.

═══ ANTI-GENERIC RULES ═══
- Every sentence must be specific to the ${categoryName} category. Do NOT write generic text about JavaScript packages.
- Reference concrete technical paradigms or approaches that differentiate packages in this category.`;

  return { system, user, maxTokens: 400 };
}

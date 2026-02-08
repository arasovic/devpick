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

export function buildComparisonPrompt(pkgA: PackageData, pkgB: PackageData) {
  const system = `You are a senior developer writing npm package comparisons for devpick.co, a developer tools comparison website. Your audience is developers evaluating which package to adopt. Write objectively and concisely. Respond in English only. Output valid JSON.`;

  const user = `Compare these two npm packages:

${buildPackageBlock(pkgA, `"a" = ${pkgA.name}`)}

${buildPackageBlock(pkgB, `"b" = ${pkgB.name}`)}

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
- Use human-readable titles (e.g., "Bundle Size", "TypeScript Support", "Learning Curve" — NOT "bundle_size").
- Assessments ("a"/"b") should be descriptive phrases (e.g., "Minimal at 1.1 kB gzip, zero dependencies"), not just raw numbers.
- "winner" must be exactly "a", "b", or "tie".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT mention any packages, libraries, or tools other than ${pkgA.name} and ${pkgB.name}.
- Do NOT include promotional language or subjective superlatives ("amazing", "best-in-class").`;

  return { system, user, maxTokens: 1000 };
}

export function buildPackageSummaryPrompt(pkg: PackageData) {
  const system = `You are a senior developer writing concise package guides for devpick.co, a developer tools comparison website. Write practically and objectively. Respond in English only. Output valid JSON.`;

  const user = `Write a developer guide for this npm package:

${buildPackageBlock(pkg)}

Return JSON in this exact structure:
{
  "summary": "string — 2-3 sentences",
  "whenToUse": "string — bullet list separated by \\n",
  "whenNotToUse": "string — bullet list separated by \\n"
}

═══ SUMMARY RULES ═══
- 2-3 sentences of plain prose. What this package does and why developers choose it.
- Do NOT use bullet points or line breaks in the summary.

═══ WHEN TO USE RULES ═══
- 3-5 bullet points. Each on its own line, starting with "- ".
- Each bullet: ONE specific, actionable use case in a single sentence.
- Be concrete: "When building forms with complex multi-step validation" NOT "When you need validation".
- Example format:
  - When you need X for Y scenario\\n- When your project requires Z

═══ WHEN NOT TO USE RULES ═══
- 3-5 bullet points. Same format as above.
- Each bullet: ONE specific reason to avoid, optionally mentioning a general alternative approach.
- Be concrete: "If you only need simple REST calls — the built-in fetch API is sufficient" NOT "When you don't need it".

═══ STRICT CONSTRAINTS ═══
- ONLY use data explicitly provided above. Do NOT invent, estimate, or assume any metrics.
- Do NOT name specific alternative packages. Use general descriptions instead (e.g., "a lighter alternative" not "use zustand instead").
- Do NOT include promotional language.
- Do NOT write paragraphs in whenToUse/whenNotToUse — ONLY "- " prefixed bullet lines separated by \\n.`;

  return { system, user, maxTokens: 600 };
}

export function buildCategoryOverviewPrompt(
  categoryName: string,
  packageList: { name: string; weeklyDownloads?: number | null }[],
) {
  const system = `You are a senior developer writing category overviews for devpick.co, a developer tools comparison website. Write concisely and objectively. Respond in English only. Output valid JSON.`;

  const pkgLines = packageList
    .map((p) => {
      const dl = p.weeklyDownloads != null ? ` (${formatNumber(p.weeklyDownloads)}/week)` : "";
      return `  - ${p.name}${dl}`;
    })
    .join("\n");

  const user = `Write a brief overview for the "${categoryName}" npm package category.

Packages in this category:
${pkgLines}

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
- Do NOT include promotional language or subjective superlatives.`;

  return { system, user, maxTokens: 400 };
}

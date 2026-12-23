import { formatNumber } from "../../src/lib/format";
import { sanitizePromptMetadata } from "./prompt-metadata";

export function buildCategoryClassificationPrompt(
  packageName: string,
  packageDescription: string,
  packageKeywords: string[],
  existingCategories: { slug: string; name: string }[]
): { system: string; user: string; maxTokens: number } {
  const system = `You are a package classification system for devpick.co. Given an npm package, classify it into the most appropriate existing category. Respond in English only. Output valid JSON.`;

  const safePackageName = sanitizePromptMetadata(packageName, 120);
  const safeDescription = sanitizePromptMetadata(packageDescription || "N/A", 500) || "N/A";
  const safeKeywords = packageKeywords
    .map((keyword) => sanitizePromptMetadata(keyword, 80))
    .filter(Boolean)
    .slice(0, 20);
  const categoryList = existingCategories
    .map((c) => `  - ${sanitizePromptMetadata(c.slug, 80)}: ${sanitizePromptMetadata(c.name, 120)}`)
    .join("\n");

  const user = `Classify this npm package into one of the existing categories.

Package: ${safePackageName}
Description: ${safeDescription}
Keywords: ${safeKeywords.length > 0 ? safeKeywords.join(", ") : "N/A"}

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

export interface CandidateForEval {
  name: string;
  description: string;
  suggestedCategory: string;
  weeklyDownloads: number;
  stars: number | null;
  npmPopularity: number;
  npmQuality: number;
}

export interface CategoryContext {
  slug: string;
  name: string;
  existingPackages: {
    name: string;
    weeklyDownloads?: number | null;
    stars?: number | null;
  }[];
}

export interface AvailableCategory {
  slug: string;
  name: string;
}

export function buildCandidateEvaluationPrompt(
  candidatesByCategory: Map<string, CandidateForEval[]>,
  categoryContexts: Map<string, CategoryContext>,
  maxApprovals: number,
  _availableCategories: AvailableCategory[]
): { system: string; user: string; maxTokens: number } {
  const system = `You are the package curator for devpick.co, an npm package comparison platform. Your job: decide which candidate packages to ADD to the site. Be highly selective — only approve packages that provide genuine, distinct value for developers comparing tools. Respond in English only. Output valid JSON.`;

  const sections: string[] = [];

  for (const [catSlug, candidates] of candidatesByCategory) {
    const ctx = categoryContexts.get(catSlug);
    const safeCatSlug = sanitizePromptMetadata(catSlug, 80);
    const catName = sanitizePromptMetadata(ctx?.name ?? catSlug, 120);
    const existing = ctx?.existingPackages ?? [];

    const existingList =
      existing.length > 0
        ? existing
            .map((p) => {
              const parts = [sanitizePromptMetadata(p.name, 120)];
              if (p.weeklyDownloads != null) parts.push(`${formatNumber(p.weeklyDownloads)}/wk`);
              if (p.stars != null) parts.push(`${formatNumber(p.stars)} stars`);
              return parts.join(" | ");
            })
            .join(", ")
        : "(empty category)";

    const candidateLines = candidates
      .map((c, i) => {
        const parts = [
          `${i + 1}. ${sanitizePromptMetadata(c.name, 120)}`,
          `"${sanitizePromptMetadata(c.description, 120)}"`,
          `${formatNumber(c.weeklyDownloads)}/wk`,
          c.stars != null ? `${formatNumber(c.stars)} stars` : "no stars data",
          `quality: ${c.npmQuality}`,
          `popularity: ${c.npmPopularity}`,
        ];
        return parts.join(" | ");
      })
      .join("\n");

    sections.push(
      `### ${catName || safeCatSlug} (suggested slug: ${safeCatSlug}; ${existing.length} existing: ${existingList})\n${candidateLines}`
    );
  }

  const totalCandidates = [...candidatesByCategory.values()].reduce((sum, c) => sum + c.length, 0);
  const user = `## Site Context
devpick.co compares npm packages side-by-side. Each category has 4-12 packages.
Adding a package creates comparison pages with EVERY other package in that category.
A bad addition pollutes the site with low-value comparisons.

## Candidates Grouped by Category (${totalCandidates} total)

${sections.join("\n\n")}

## Evaluation Criteria (in priority order)
1. UNIQUE VALUE: Does it serve a DIFFERENT use case than existing packages? Wrappers, forks, near-duplicates → REJECT.
2. COMPARISON WORTHINESS: Would a developer realistically compare this with existing category members?
3. ECOSYSTEM HEALTH: Active maintenance, recent updates, meaningful community adoption.
4. CRITICAL MASS: Enough real usage that comparison data helps real developers.
5. GAP FILLING: Prefer packages that fill empty niches over adding to crowded categories.

## Mandatory Rejections
- Thin wrappers around existing packages
- Company-internal tools with inflated CI download counts
- Deprecated or maintenance-mode projects (low quality + low popularity signals)
- Too niche for a general comparison platform
- Near-duplicates of existing packages (same API, same purpose)
- Packages where downloads are inflated by a single dependent package
- Framework-specific bindings (@scope/angular, @scope/react, @scope/vue) unless the binding IS the primary package

## Star Inflation Warning
Scoped packages (@scope/name) often inherit star counts from a parent monorepo. Do NOT trust star counts for scoped packages at face value — evaluate based on weekly downloads, npm quality/popularity scores, and the package's own merit instead.

## Category Validation
Discovery already constrained each candidate to its intended source category. If the package does not belong in the suggested category, REJECT it. Never return categoryOverride.

## Category Distribution
Spread approvals across different categories when possible. Approving 2+ packages for the same category in one batch crowds that category — prefer diversity unless a category is genuinely underserved.

## Budget
The deterministic selector will promote at most ${maxApprovals} approvals this batch. Judge every candidate independently of that batch limit. Approving 0 is perfectly acceptable — the site's quality bar is high. A bad addition creates N low-value comparison pages that dilute the site.

Return JSON:
{
  "decisions": [
    { "name": "package-name", "decision": "approve" | "reject" | "blocklist", "score": 0-100, "reasoning": "1-2 sentence explanation" }
  ],
  "summary": "1-sentence batch summary"
}

Rules:
- Include a decision for EVERY candidate listed above. Do not skip any.
- Order decisions by score descending.
- Use "approve" for every package that independently scores ≥70. Do not apply the batch limit yourself; the deterministic selector handles it.
- Use "blocklist" for packages that should NEVER be considered again (spam, irrelevant, permanent reject).
- Never include categoryOverride. Reject a package that does not fit its suggested category.
- When in doubt, REJECT. Quality over quantity.`;

  const estimatedOutputTokens = Math.min(totalCandidates * 100 + 200, 8000);

  return { system, user, maxTokens: estimatedOutputTokens };
}

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db } from "./lib/db";
import {
  candidates,
  packages,
  categories,
  packageCategories,
  githubStats,
  dailyDownloads,
} from "../src/lib/schema";
import { eq, sql, and, gte } from "drizzle-orm";
import { callModel, getUsageStats } from "./lib/openai";
import {
  buildCandidateEvaluationPrompt,
  type CandidateForEval,
  type CategoryContext,
} from "./lib/prompts";
import { resolveModel } from "./lib/ai-overrides";
import { writeFileSync } from "fs";
import { resolve } from "path";
import { writeStepSummary } from "./lib/step-summary";
import { createEvaluationResponseSchema } from "./lib/ai-response-schemas";
import {
  chunkCandidatesByCategory,
  parseEvaluationOptions,
  selectEvaluationDecisions,
  type EvaluationDecision,
} from "./lib/evaluation-selection";
const MIN_SCORE = 70;
const DEFAULT_MAX_APPROVE = 3;
const MAX_CANDIDATES_PER_CALL = 20;

type EvalDecision = EvaluationDecision;

interface EvalResponse {
  decisions: EvalDecision[];
  summary: string;
}

async function main() {
  const startTime = Date.now();
  const { dryRun, maxApprove } = parseEvaluationOptions(
    process.argv.slice(2),
    process.env.MAX_AUTO_APPROVE,
    DEFAULT_MAX_APPROVE
  );

  console.log("=== Candidate Evaluation ===");
  console.log(`Mode: ${dryRun ? "DRY RUN" : "LIVE"}`);
  const evalOverride = resolveModel("evaluate");
  console.log(`Model: ${evalOverride.model}`);
  console.log(`Max approvals: ${maxApprove}`);
  console.log(`Min score: ${MIN_SCORE}`);
  console.log();

  const pendingCandidates = await db
    .select()
    .from(candidates)
    .where(eq(candidates.status, "pending"));

  if (pendingCandidates.length === 0) {
    console.log("No pending candidates to evaluate.");
    return;
  }

  console.log(`Pending candidates: ${pendingCandidates.length}`);

  const candidatesByCategory = new Map<string, CandidateForEval[]>();
  for (const c of pendingCandidates) {
    const catSlug = c.suggestedCategory ?? "unknown";
    const list = candidatesByCategory.get(catSlug) ?? [];
    list.push({
      name: c.name,
      description: c.description ?? "",
      suggestedCategory: catSlug,
      weeklyDownloads: c.weeklyDownloads ?? 0,
      stars: c.stars ?? null,
      npmPopularity: c.npmPopularity ?? 0,
      npmQuality: c.npmQuality ?? 0,
    });
    candidatesByCategory.set(catSlug, list);
  }

  console.log(`Categories with candidates: ${candidatesByCategory.size}\n`);

  console.log("Fetching category context...");
  const categoryContexts = new Map<string, CategoryContext>();

  const allCategories = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name })
    .from(categories);

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  for (const catSlug of candidatesByCategory.keys()) {
    const cat = allCategories.find((c) => c.slug === catSlug);
    if (!cat) {
      console.warn(`  [WARN] Category "${catSlug}" not found in DB`);
      continue;
    }

    const pkgsInCat = await db
      .select({
        name: packages.name,
        stars: githubStats.stars,
      })
      .from(packageCategories)
      .innerJoin(packages, eq(packages.id, packageCategories.packageId))
      .leftJoin(githubStats, eq(githubStats.packageId, packages.id))
      .where(eq(packageCategories.categoryId, cat.id));

    const pkgsWithDownloads = await Promise.all(
      pkgsInCat.map(async (p) => {
        const dlRows = await db
          .select({ total: sql<number>`sum(${dailyDownloads.downloads})` })
          .from(dailyDownloads)
          .innerJoin(packages, eq(packages.id, dailyDownloads.packageId))
          .where(
            and(
              eq(packages.name, p.name),
              gte(dailyDownloads.day, sevenDaysAgo.toISOString().split("T")[0])
            )
          );
        return {
          name: p.name,
          weeklyDownloads: dlRows[0]?.total ?? null,
          stars: p.stars ?? null,
        };
      })
    );

    categoryContexts.set(catSlug, {
      slug: catSlug,
      name: cat.name,
      existingPackages: pkgsWithDownloads,
    });

    console.log(`  ${catSlug}: ${pkgsWithDownloads.length} existing packages`);
  }

  const candidateChunks = chunkCandidatesByCategory(candidatesByCategory, MAX_CANDIDATES_PER_CALL);
  console.log(
    `\nCalling AI for batch evaluation (${candidateChunks.length} chunks, max ${MAX_CANDIDATES_PER_CALL} candidates each)...`
  );
  const categorySlugs = new Set(allCategories.map((category) => category.slug));
  const evalResult: EvalResponse = { decisions: [], summary: "" };
  const chunkSummaries: string[] = [];
  try {
    for (const [index, chunk] of candidateChunks.entries()) {
      const chunkNames = [...chunk.values()].flat().map((candidate) => candidate.name);
      const prompt = buildCandidateEvaluationPrompt(
        chunk,
        categoryContexts,
        maxApprove,
        allCategories
      );
      const evaluationSchema = createEvaluationResponseSchema(new Set(chunkNames), categorySlugs);
      const { data, model, usage } = await callModel(
        prompt.system,
        prompt.user,
        prompt.maxTokens,
        evaluationSchema,
        evalOverride
      );
      evalResult.decisions.push(...data.decisions);
      chunkSummaries.push(data.summary);
      console.log(
        `Chunk ${index + 1}/${candidateChunks.length}: ${chunkNames.length} candidates, model ${model}, ${usage.promptTokens + usage.completionTokens} tokens`
      );
    }
  } catch (err) {
    console.error(`[FATAL] AI evaluation failed: ${(err as Error).message}`);
    console.error("Fail-closed: 0 packages approved.");
    process.exit(1);
  }
  evalResult.summary = chunkSummaries.join(" ");

  if (evalResult.summary) {
    console.log(`\nAI summary: ${evalResult.summary}`);
  }
  console.log(`\n=== Decisions (${evalResult.decisions.length}) ===\n`);

  const candidateNames = new Set(pendingCandidates.map((c) => c.name));
  const validDecisions = evalResult.decisions.filter((d) => candidateNames.has(d.name));
  const missingCandidates = pendingCandidates.filter(
    (c) => !evalResult.decisions.some((d) => d.name === c.name)
  );

  if (missingCandidates.length > 0) {
    console.warn(`[WARN] AI skipped ${missingCandidates.length} candidates — marking as reject:`);
    for (const c of missingCandidates) {
      console.warn(`  - ${c.name}`);
      validDecisions.push({
        name: c.name,
        decision: "reject",
        score: 0,
        reasoning: "AI did not return a decision for this candidate",
      });
    }
  }

  const categoryCounts = new Map(
    [...categoryContexts.entries()].map(([slug, context]) => [
      slug,
      context.existingPackages.length,
    ])
  );
  const { approved, rejected, blocklisted, deferred, sorted } = selectEvaluationDecisions(
    validDecisions,
    pendingCandidates.map((candidate) => ({
      name: candidate.name,
      suggestedCategory: candidate.suggestedCategory ?? "unknown",
    })),
    categoryCounts,
    MIN_SCORE,
    maxApprove
  );

  for (const d of sorted) {
    if (approved.includes(d)) {
      console.info(`  ✓ [${d.score}] ${d.name} → APPROVE`);
    } else if (blocklisted.includes(d)) {
      console.info(`  ⊘ [${d.score}] ${d.name} → BLOCKLIST`);
    } else if (deferred.includes(d)) {
      console.info(`  ◷ [${d.score}] ${d.name} → DEFER (approval budget exhausted)`);
    } else {
      const rejectedDecision = rejected.find((decision) => decision.name === d.name);
      console.info(`  ✗ [${d.score}] ${d.name} → REJECT`);
      if (rejectedDecision) console.info(`    ${rejectedDecision.reasoning}`);
      continue;
    }
    console.info(`    ${d.reasoning}`);
  }

  console.log(`\n=== Summary ===`);
  console.log(`Approved: ${approved.length}`);
  console.log(`Rejected: ${rejected.length}`);
  console.log(`Blocklisted: ${blocklisted.length}`);
  console.info(`Deferred: ${deferred.length}`);

  const usage = getUsageStats();
  console.log(`AI cost: $${usage.totalCost.toFixed(4)}`);

  if (dryRun) {
    console.log("\nDRY RUN — no changes applied");
    return;
  }

  console.log("\nUpdating DB...");
  const evaluationRevision = `eval:${randomUUID()}`;
  const evaluationUpdates = [...approved, ...rejected, ...blocklisted, ...deferred].map(
    (decision) => ({
      name: decision.name,
      score: decision.score,
      reasoning: decision.reasoning,
      revision: evaluationRevision,
    })
  );
  const updateResult = await db.execute<{ name: string }>(sql`
    WITH payload AS (
      SELECT *
      FROM jsonb_to_recordset(${JSON.stringify(evaluationUpdates)}::jsonb)
        AS item(name text, score integer, reasoning text, revision text)
    ), matched AS (
      SELECT count(*)::integer AS count
      FROM candidates
      JOIN payload ON payload.name = candidates.name
      WHERE candidates.status = 'pending'
    )
    UPDATE candidates
    SET
      ai_score = payload.score,
      ai_reasoning = payload.reasoning,
      batch_id = payload.revision
    FROM payload
    WHERE candidates.name = payload.name
      AND candidates.status = 'pending'
      AND (SELECT count FROM matched) = (SELECT count(*) FROM payload)
    RETURNING candidates.name
  `);
  if (updateResult.rows.length !== evaluationUpdates.length) {
    throw new Error("candidate evaluation DB updates did not match every pending candidate");
  }

  const report = {
    generatedAt: new Date().toISOString(),
    batch: evaluationRevision,
    stats: {
      totalCandidates: approved.length + rejected.length + blocklisted.length + deferred.length,
      existingPackages: 0,
      projectedNewComparisons: 0,
    },
    candidates: [
      ...approved.map((d) => {
        const c = pendingCandidates.find((p) => p.name === d.name)!;
        return {
          name: d.name,
          description: c.description ?? "",
          suggestedCategory: c.suggestedCategory ?? "",
          weeklyDownloads: c.weeklyDownloads ?? 0,
          stars: c.stars ?? null,
          npmPopularity: c.npmPopularity ?? 0,
          npmQuality: c.npmQuality ?? 0,
          discoverySource: c.discoverySource,
          repositoryUrl: c.repositoryUrl ?? null,
          decision: "approve",
          ...(d.categoryOverride ? { categoryOverride: d.categoryOverride } : {}),
        };
      }),
      ...rejected.map((d) => {
        const c = pendingCandidates.find((p) => p.name === d.name)!;
        return {
          name: d.name,
          description: c.description ?? "",
          suggestedCategory: c.suggestedCategory ?? "",
          weeklyDownloads: c.weeklyDownloads ?? 0,
          stars: c.stars ?? null,
          npmPopularity: c.npmPopularity ?? 0,
          npmQuality: c.npmQuality ?? 0,
          discoverySource: c.discoverySource,
          repositoryUrl: c.repositoryUrl ?? null,
          decision: "reject",
        };
      }),
      ...blocklisted.map((d) => {
        const c = pendingCandidates.find((p) => p.name === d.name)!;
        return {
          name: d.name,
          description: c.description ?? "",
          suggestedCategory: c.suggestedCategory ?? "",
          weeklyDownloads: c.weeklyDownloads ?? 0,
          stars: c.stars ?? null,
          npmPopularity: c.npmPopularity ?? 0,
          npmQuality: c.npmQuality ?? 0,
          discoverySource: c.discoverySource,
          repositoryUrl: c.repositoryUrl ?? null,
          decision: "blocklist",
        };
      }),
      ...deferred.map((d) => {
        const c = pendingCandidates.find((p) => p.name === d.name)!;
        return {
          name: d.name,
          description: c.description ?? "",
          suggestedCategory: c.suggestedCategory ?? "",
          weeklyDownloads: c.weeklyDownloads ?? 0,
          stars: c.stars ?? null,
          npmPopularity: c.npmPopularity ?? 0,
          npmQuality: c.npmQuality ?? 0,
          discoverySource: c.discoverySource,
          repositoryUrl: c.repositoryUrl ?? null,
          decision: "pending",
        };
      }),
    ],
  };

  const reportPath = resolve("data/candidates.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nReport: data/candidates.json`);

  const duration = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`Duration: ${duration}s`);

  const topRows = sorted
    .slice(0, 8)
    .map((d) => {
      const cand = pendingCandidates.find((c) => c.name === d.name);
      const cat = cand?.suggestedCategory ?? "?";
      const outcome = approved.includes(d)
        ? "✅ approve"
        : blocklisted.includes(d)
          ? "⊘ blocklist"
          : deferred.includes(d)
            ? "◷ pending"
            : "❌ reject";
      return `| ${d.score} | \`${d.name}\` | ${cat} | ${outcome} |`;
    })
    .join("\n");

  writeStepSummary(`## AI Evaluation

| Decision | Count |
|----------|-------|
| ✅ Approved | ${approved.length} |
| ❌ Rejected | ${rejected.length} |
| ⊘ Blocklisted | ${blocklisted.length} |
| ◷ Deferred | ${deferred.length} |

⏱ ${duration}s · 💰 $${usage.totalCost.toFixed(4)} · Model: \`${evalOverride.model}\`

**AI summary:** ${evalResult.summary ?? "—"}

**Top candidates (by score):**

| Score | Name | Category | Decision |
|-------|------|----------|----------|
${topRows}
`);
}

main().catch((err) => {
  console.error(`\n[FATAL] Evaluation failed: ${err.message}`);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});

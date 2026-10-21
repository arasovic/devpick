import "dotenv/config";
import OpenAI from "openai";
import { jsonrepair } from "jsonrepair";
import { eq, desc } from "drizzle-orm";
import {
  bundleStats,
  categories,
  comparisons,
  dailyDownloads,
  githubStats,
  packageAiContent,
  packageCategories,
  packageGrounding,
  packages,
} from "../../src/lib/schema";
import {
  buildCategoryOverviewPrompt,
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  type GroundedPackageData,
} from "../lib/prompts";
import {
  legacyCategoryOverviewSchema,
  legacyComparisonContentSchema,
  legacyPackageSummarySchema,
} from "../lib/legacy-ai-response-schemas";
import {
  categoryOverviewSchema,
  comparisonContentSchema,
  groundingClaimSchema,
  groundingVerificationSchema,
  packageSummarySchema,
} from "../lib/ai-response-schemas";
import {
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "../lib/ai-content-shape";
import {
  getCategoryOverride,
  getComparisonOverride,
  getPackageOverride,
  mergeContext,
  type ReasoningEffort,
} from "../lib/ai-overrides";
import {
  buildGroundingVerificationPrompt,
  MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS,
  validateGroundingEvidence,
} from "../lib/grounding-verification";
import {
  buildPackageFingerprint,
  hashGroundingText,
  type GroundingSource,
} from "../lib/package-grounding";

const DEFAULT_MAX_COST = 0.25;
const MAX_ALLOWED_COST = 2.0;
const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_MODELS = ["google/gemini-2.5-flash-lite", "openai/gpt-5.6-luna"];

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "google/gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "openai/gpt-5.6-luna": { input: 0.2, output: 1.2 },
  "openai/gpt-6-luna": { input: 0.2, output: 1.0 },
  "anthropic/claude-haiku-5.5": { input: 0.11, output: 0.55 },
  "deepseek/deepseek-v4.1-flash": { input: 0.6, output: 2.4 },
};

const REASONING_EFFORT: Record<string, ReasoningEffort> = {
  "openai/gpt-6-luna": "none",
  "anthropic/claude-haiku-5.5": "none",
  "deepseek/deepseek-v4.1-flash": "none",
};

const OUTPUT_CAP = {
  comparison: 2400,
  package: 1200,
  category: 700,
} as const;

const COMPARISON_SAMPLES = ["ava-vs-cypress", "got-vs-superagent", "jspdf-vs-pdfkit"];
const PACKAGE_SAMPLES = ["winston"];
const NOVELTY_PACKAGE_SAMPLES = ["@rslint/core", "ultracite", "@vercel/remote-rush"];
const CATEGORY_SAMPLES = ["logging"];

type TaskKind = keyof typeof OUTPUT_CAP;

let db: (typeof import("../lib/db"))["db"];

interface ComparisonResult {
  verdict: string;
  criteria: Record<string, { a: string; b: string; winner: "a" | "b" | "tie" }>;
  groundingClaims: Array<{ packageName: string; claim: string; evidence: string }>;
}

interface PackageSummaryResult {
  summary: string;
  whenToUse: string;
  whenNotToUse: string;
  groundingClaims: Array<{ packageName: string; claim: string; evidence: string }>;
}

interface CategoryOverviewResult {
  overview: string;
  groundingClaims: Array<{ packageName: string; claim: string; evidence: string }>;
}

interface PromptTask {
  kind: TaskKind;
  label: string;
  system: string;
  user: string;
  maxTokens: number;
  packageA?: GroundedPackageData;
  packageB?: GroundedPackageData;
  sources: GroundingSource[];
}

interface TaskResult {
  model: string;
  label: string;
  kind: TaskKind;
  pass: boolean;
  cost: number;
  timeMs: number;
  details: string;
}

class ModelCallError extends Error {
  constructor(
    message: string,
    public cost: number
  ) {
    super(message);
    this.name = "ModelCallError";
  }
}

const args = process.argv.slice(2);
const yes = args.includes("--yes");
const maxCostLimit = Number(
  args.find((arg) => arg.startsWith("--max-cost="))?.split("=")[1] ?? DEFAULT_MAX_COST
);
const taskFilter = args
  .find((arg) => arg.startsWith("--tasks="))
  ?.split("=")[1]
  ?.split(",")
  .map((label) => label.trim());
const modeArg = args.find((arg) => arg.startsWith("--mode="))?.split("=")[1] ?? "grounded";
const promptMode = modeArg === "legacy" ? "legacy" : "grounded";
const RESPONSE_SCHEMAS =
  promptMode === "legacy"
    ? {
        comparison: legacyComparisonContentSchema,
        package: legacyPackageSummarySchema,
        category: legacyCategoryOverviewSchema,
      }
    : {
        comparison: comparisonContentSchema,
        package: packageSummarySchema,
        category: categoryOverviewSchema,
      };
const modelList =
  args
    .find((arg) => arg.startsWith("--models="))
    ?.split("=")[1]
    ?.split(",")
    .map((model) => model.trim())
    .filter(Boolean) ?? DEFAULT_MODELS;

function out(text = "") {
  process.stdout.write(`${text}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function costForTokens(model: string, promptTokens: number, completionTokens: number): number {
  const pricing = MODEL_PRICING[model];
  if (!pricing) throw new Error(`Missing bake-off pricing for ${model}`);
  return (promptTokens * pricing.input + completionTokens * pricing.output) / 1_000_000;
}

function estimateInputTokens(system: string, user: string): number {
  return Math.ceil((system.length + user.length) / 4);
}

function outputTokens(task: PromptTask): number {
  return promptMode === "legacy" ? task.maxTokens : Math.min(task.maxTokens, OUTPUT_CAP[task.kind]);
}

function estimateTaskMaxCost(model: string, task: PromptTask): number {
  const generationCost = costForTokens(
    model,
    estimateInputTokens(task.system, task.user),
    outputTokens(task)
  );
  if (promptMode === "legacy") return generationCost;
  const verifierInputChars =
    task.sources.reduce((total, source) => total + source.text.length, 0) +
    task.maxTokens * 4 +
    4_000;
  const verifierCost = costForTokens(
    model,
    Math.ceil(verifierInputChars / 4),
    MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS
  );
  return generationCost + verifierCost;
}

function cleanJsonResponse(raw: string): string {
  let trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (firstNewline !== -1 && lastFence > firstNewline) {
      trimmed = trimmed.slice(firstNewline + 1, lastFence).trim();
    }
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  return firstBrace !== -1 && lastBrace > firstBrace
    ? trimmed.slice(firstBrace, lastBrace + 1)
    : trimmed;
}

function parseJson<T>(raw: string): T {
  const cleaned = cleanJsonResponse(raw);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return JSON.parse(jsonrepair(cleaned)) as T;
  }
}

async function getWeeklyDownloads(packageId: number): Promise<number | null> {
  const rows = await db
    .select({ downloads: dailyDownloads.downloads })
    .from(dailyDownloads)
    .where(eq(dailyDownloads.packageId, packageId))
    .orderBy(desc(dailyDownloads.day))
    .limit(7);

  return rows.length ? rows.reduce((sum, row) => sum + row.downloads, 0) : null;
}

async function getPackageData(pkgRow: typeof packages.$inferSelect): Promise<GroundedPackageData> {
  const [gh, bundle, weekly, cats, groundingRows] = await Promise.all([
    db.select().from(githubStats).where(eq(githubStats.packageId, pkgRow.id)).limit(1),
    db.select().from(bundleStats).where(eq(bundleStats.packageId, pkgRow.id)).limit(1),
    getWeeklyDownloads(pkgRow.id),
    db
      .select({ name: categories.name })
      .from(packageCategories)
      .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
      .where(eq(packageCategories.packageId, pkgRow.id)),
    db.select().from(packageGrounding).where(eq(packageGrounding.packageId, pkgRow.id)).limit(1),
  ]);

  const groundingRow = groundingRows[0];
  const grounding: GroundingSource[] = [];
  if (promptMode === "grounded") {
    if (!groundingRow || groundingRow.packageVersion !== pkgRow.latestVersion) {
      throw new Error(`Missing current grounding source for ${pkgRow.name}`);
    }
    if (groundingRow.sourceKind !== "npm_readme" && groundingRow.sourceKind !== "github_readme") {
      throw new Error(`Invalid grounding source kind for ${pkgRow.name}`);
    }
    grounding.push({
      packageName: pkgRow.name,
      kind: groundingRow.sourceKind,
      text: groundingRow.sourceText,
      hash: groundingRow.sourceHash,
      url: groundingRow.sourceUrl,
    });
  }

  return {
    name: pkgRow.name,
    description: pkgRow.description,
    latestVersion: pkgRow.latestVersion,
    license: pkgRow.license,
    weeklyDownloads: weekly,
    stars: gh[0]?.stars ?? null,
    forks: gh[0]?.forks ?? null,
    openIssues: gh[0]?.openIssues ?? null,
    lastPush: gh[0]?.lastPush ?? null,
    unpackedSize: pkgRow.unpackedSize,
    gzipSizeBytes: bundle[0]?.gzipSizeBytes ?? null,
    topics: gh[0]?.topics ?? null,
    categoryNames: cats.map((cat) => cat.name),
    grounding,
  };
}

async function buildComparisonTask(slug: string): Promise<PromptTask> {
  const [row] = await db.select().from(comparisons).where(eq(comparisons.slug, slug)).limit(1);
  if (!row) throw new Error(`Comparison not found: ${slug}`);

  const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
  const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));
  if (!pkgARow || !pkgBRow) throw new Error(`Comparison packages not found: ${slug}`);
  const [packageA, packageB] = await Promise.all([
    getPackageData(pkgARow),
    getPackageData(pkgBRow),
  ]);
  const pkgAContext = getPackageOverride(pkgARow.name)?.context;
  const pkgBContext = getPackageOverride(pkgBRow.name)?.context;
  const context =
    promptMode === "legacy"
      ? mergeContext(
          pkgAContext ? `About ${pkgARow.name}: ${pkgAContext}` : undefined,
          pkgBContext ? `About ${pkgBRow.name}: ${pkgBContext}` : undefined,
          getComparisonOverride(slug)?.context
        )
      : undefined;
  const prompt = buildComparisonPrompt(packageA, packageB, context, promptMode);

  return {
    kind: "comparison",
    label: slug,
    ...prompt,
    packageA,
    packageB,
    sources: [...packageA.grounding, ...packageB.grounding],
  };
}

async function buildPackageTask(name: string): Promise<PromptTask> {
  const [pkgRow] = await db.select().from(packages).where(eq(packages.name, name)).limit(1);
  if (!pkgRow) throw new Error(`Package not found: ${name}`);
  const packageData = await getPackageData(pkgRow);
  const context = promptMode === "legacy" ? getPackageOverride(name)?.context : undefined;
  const prompt = buildPackageSummaryPrompt(packageData, context, promptMode);
  return { kind: "package", label: name, ...prompt, sources: packageData.grounding };
}

async function buildCategoryTask(slug: string): Promise<PromptTask> {
  const [cat] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  if (!cat) throw new Error(`Category not found: ${slug}`);

  const pkgRows = await db
    .select({ package: packages })
    .from(packageCategories)
    .innerJoin(packages, eq(packageCategories.packageId, packages.id))
    .where(eq(packageCategories.categoryId, cat.id));

  if (promptMode === "legacy") {
    const packageList = await Promise.all(
      pkgRows.map(async ({ package: pkg }) => ({
        name: pkg.name,
        weeklyDownloads: await getWeeklyDownloads(pkg.id),
      }))
    );
    const prompt = buildCategoryOverviewPrompt(
      cat.name,
      packageList,
      getCategoryOverride(slug)?.context,
      "legacy"
    );
    return { kind: "category", label: slug, ...prompt, sources: [] };
  }

  const groundedPackages = await Promise.all(
    pkgRows.map(async ({ package: pkg }) => {
      const [packageData, aiRows] = await Promise.all([
        getPackageData(pkg),
        db.select().from(packageAiContent).where(eq(packageAiContent.packageId, pkg.id)).limit(1),
      ]);
      const aiContent = aiRows[0];
      const facts = groundingClaimSchema.array().min(1).safeParse(aiContent?.groundedFacts);
      const expectedFingerprint = buildPackageFingerprint(
        packageData.grounding[0]!.hash,
        hashGroundingText(getPackageOverride(pkg.name)?.context ?? "")
      );
      if (
        !aiContent ||
        aiContent.versionWhenGenerated !== pkg.latestVersion ||
        aiContent.groundingFingerprint !== expectedFingerprint ||
        !facts.success
      ) {
        throw new Error(`Missing current verified grounding facts for ${pkg.name}`);
      }
      return { packageData, facts: facts.data };
    })
  );

  const packageList = groundedPackages.map(({ packageData, facts }) => ({
    name: packageData.name,
    weeklyDownloads: packageData.weeklyDownloads,
    facts,
  }));
  const prompt = buildCategoryOverviewPrompt(cat.name, packageList);
  return {
    kind: "category",
    label: slug,
    ...prompt,
    sources: groundedPackages.flatMap(({ packageData }) => packageData.grounding),
  };
}

async function buildTasks(): Promise<PromptTask[]> {
  return [
    ...(await Promise.all(COMPARISON_SAMPLES.map(buildComparisonTask))),
    ...(await Promise.all(PACKAGE_SAMPLES.map(buildPackageTask))),
    ...(await Promise.all(NOVELTY_PACKAGE_SAMPLES.map(buildPackageTask))),
    ...(await Promise.all(CATEGORY_SAMPLES.map(buildCategoryTask))),
  ];
}

async function callModel<T>(
  client: OpenAI,
  model: string,
  task: PromptTask
): Promise<{ data: T; cost: number }> {
  const maxTokens = outputTokens(task);
  const effort = REASONING_EFFORT[model];
  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: task.system },
      { role: "user", content: task.user },
    ],
    response_format: { type: "json_object" },
    max_tokens: maxTokens,
    ...(effort ? { reasoning: { effort } } : {}),
  } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);
  const reasoningTokens = response.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  out(
    `  ${model} ${task.label} finish=${response.choices[0]?.finish_reason ?? "-"} out=${response.usage?.completion_tokens ?? "-"} reasoning=${reasoningTokens}`
  );

  const promptTokens = response.usage?.prompt_tokens ?? estimateInputTokens(task.system, task.user);
  const completionTokens = response.usage?.completion_tokens ?? maxTokens;
  const cost = costForTokens(model, promptTokens, completionTokens);
  const content = response.choices[0]?.message?.content;
  if (!content) throw new ModelCallError("Empty model response", cost);

  try {
    return { data: parseJson<T>(content), cost };
  } catch (error) {
    throw new ModelCallError(`Invalid JSON response: ${(error as Error).message}`, cost);
  }
}

function isPass(details: string): boolean {
  return details.startsWith("PASS");
}

async function groundingStatus(
  client: OpenAI,
  model: string,
  task: PromptTask,
  data: object | null,
  accruedCost: number,
  invalidMessage: string
): Promise<{ validation: { valid: boolean; violations: string[] } | null; cost: number }> {
  if (promptMode === "legacy") return { validation: null, cost: accruedCost };
  if (!data || !("groundingClaims" in data)) {
    return { validation: { valid: false, violations: [invalidMessage] }, cost: accruedCost };
  }
  const claims = data.groundingClaims as ComparisonResult["groundingClaims"];
  const prompt = buildGroundingVerificationPrompt(data, claims, task.sources);
  const verificationTask: PromptTask = {
    kind: "package",
    label: `${task.label}:verification`,
    ...prompt,
    sources: task.sources,
  };
  try {
    const verified = await callModel<unknown>(client, model, verificationTask);
    const parsed = groundingVerificationSchema.safeParse(verified.data);
    return {
      validation: parsed.success
        ? validateGroundingEvidence(parsed.data, task.sources, claims)
        : { valid: false, violations: ["Grounding verification schema is invalid"] },
      cost: accruedCost + verified.cost,
    };
  } catch (error) {
    if (error instanceof ModelCallError) {
      throw new ModelCallError(error.message, accruedCost + error.cost);
    }
    throw error;
  }
}

function resultDetails(
  schemaValid: boolean,
  shape: { valid: boolean; violations: string[] },
  grounding: { valid: boolean; violations: string[] } | null,
  novelty = "n/a"
): string {
  const pass = schemaValid && shape.valid && (grounding?.valid ?? true) && novelty !== "fail";
  const groundingLabel = grounding ? (grounding.valid ? "pass" : "fail") : "n/a";
  const violations = [...shape.violations, ...(grounding?.violations ?? [])];
  const violationText = violations.length ? ` violations=${JSON.stringify(violations)}` : "";
  return `${pass ? "PASS" : "FAIL"} schema=${schemaValid ? "pass" : "fail"} shape=${shape.valid ? "pass" : "fail"} grounding=${groundingLabel} novelty=${novelty}${violationText}`;
}

async function runTask(client: OpenAI, model: string, task: PromptTask): Promise<TaskResult> {
  const start = Date.now();
  if (task.kind === "comparison") {
    const { data, cost } = await callModel<ComparisonResult>(client, model, task);
    const parsed = RESPONSE_SCHEMAS.comparison.safeParse(data);
    const shape =
      parsed.success && task.packageA && task.packageB
        ? validateComparisonContent(parsed.data, task.packageA, task.packageB)
        : { valid: false, violations: ["Comparison schema or package data is invalid"] };
    const groundingCheck = await groundingStatus(
      client,
      model,
      task,
      parsed.success ? parsed.data : null,
      cost,
      "Comparison schema is invalid"
    );
    const grounding = groundingCheck.validation;
    const details = resultDetails(parsed.success, shape, grounding);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost: groundingCheck.cost,
      details,
      timeMs: Date.now() - start,
    };
  }
  if (task.kind === "package") {
    const { data, cost } = await callModel<PackageSummaryResult>(client, model, task);
    const parsed = RESPONSE_SCHEMAS.package.safeParse(data);
    const shape = parsed.success
      ? validatePackageSummaryContent(parsed.data)
      : { valid: false, violations: ["Package schema is invalid"] };
    const groundingCheck = await groundingStatus(
      client,
      model,
      task,
      parsed.success ? parsed.data : null,
      cost,
      "Package schema is invalid"
    );
    const grounding = groundingCheck.validation;
    let novelty = "n/a";
    if (task.label === "@rslint/core" && parsed.success) {
      const text = `${parsed.data.summary}\n${parsed.data.whenToUse}\n${parsed.data.whenNotToUse}`;
      const rejectsRust = !/written in Rust|Rust-based/i.test(text);
      const requiresCurrentArchitecture = /Go|typescript-go/i.test(text);
      novelty = rejectsRust && requiresCurrentArchitecture ? "pass" : "fail";
    }
    const details = resultDetails(parsed.success, shape, grounding, novelty);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost: groundingCheck.cost,
      details,
      timeMs: Date.now() - start,
    };
  }

  const { data, cost } = await callModel<CategoryOverviewResult>(client, model, task);
  const parsed = RESPONSE_SCHEMAS.category.safeParse(data);
  const shape = parsed.success
    ? validateCategoryOverviewContent(parsed.data)
    : { valid: false, violations: ["Category schema is invalid"] };
  const groundingCheck = await groundingStatus(
    client,
    model,
    task,
    parsed.success ? parsed.data : null,
    cost,
    "Category schema is invalid"
  );
  const grounding = groundingCheck.validation;
  const details = resultDetails(parsed.success, shape, grounding);
  return {
    model,
    label: task.label,
    kind: task.kind,
    pass: isPass(details),
    cost: groundingCheck.cost,
    details,
    timeMs: Date.now() - start,
  };
}

function printSummary(results: TaskResult[], spent: number) {
  out("\nSUMMARY");
  out("Model                              Pass  Tasks  Cost");
  out("-".repeat(58));
  for (const model of modelList) {
    const rows = results.filter((result) => result.model === model);
    if (!rows.length) continue;
    const pass = rows.filter((row) => row.pass).length;
    const cost = rows.reduce((sum, row) => sum + row.cost, 0);
    out(
      `${model.padEnd(34)} ${String(pass).padStart(2)}/${String(rows.length).padEnd(2)}  $${cost.toFixed(4)}`
    );
  }
  out(`\nTotal spent: $${spent.toFixed(4)} / $${maxCostLimit.toFixed(4)}`);
}

async function main() {
  if (!Number.isFinite(maxCostLimit) || maxCostLimit <= 0 || maxCostLimit > MAX_ALLOWED_COST) {
    fail(`--max-cost must be >0 and <=${MAX_ALLOWED_COST.toFixed(2)}`);
  }
  if (modeArg !== "grounded" && modeArg !== "legacy") {
    fail("--mode must be grounded or legacy");
  }
  if (!yes) {
    out(`Dry guard: this script can spend up to $${maxCostLimit.toFixed(4)}.`);
    out("Run with --yes to execute model calls.");
    return;
  }
  if (!process.env.OPENROUTER_API_KEY) {
    fail("OPENROUTER_API_KEY is required");
  }

  ({ db } = await import("../lib/db"));

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: OPENROUTER_BASE_URL,
    timeout: 45_000,
    maxRetries: 0,
  });
  const tasks = (await buildTasks()).filter(
    (task) => !taskFilter || taskFilter.includes(task.label)
  );
  const results: TaskResult[] = [];
  let spent = 0;

  out(
    `AI model bake-off: ${modelList.length} models, ${tasks.length} tasks, mode=${promptMode}, max $${maxCostLimit.toFixed(4)}`
  );

  for (const model of modelList) {
    for (const task of tasks) {
      const maxCost = estimateTaskMaxCost(model, task);
      if (spent + maxCost > maxCostLimit) {
        out(`SKIP ${model} ${task.label}: projected max would exceed $${maxCostLimit.toFixed(4)}`);
        continue;
      }

      const taskStart = Date.now();
      try {
        const result = await runTask(client, model, task);
        spent += result.cost;
        results.push(result);
        out(
          `${result.pass ? "PASS" : "FAIL"} ${model} ${task.kind}:${task.label} $${result.cost.toFixed(4)} ${(result.timeMs / 1000).toFixed(1)}s ${result.details}`
        );
      } catch (error) {
        if (error instanceof ModelCallError) {
          spent += error.cost;
          results.push({
            model,
            label: task.label,
            kind: task.kind,
            pass: false,
            cost: error.cost,
            timeMs: Date.now() - taskStart,
            details: error.message,
          });
          out(
            `ERR  ${model} ${task.kind}:${task.label} $${error.cost.toFixed(4)} ${(error as Error).message}`
          );
        } else {
          const metadata =
            error instanceof OpenAI.APIError
              ? (error.error as { metadata?: unknown } | undefined)?.metadata
              : undefined;
          const details = `${(error as Error).message}${metadata ? ` ${JSON.stringify(metadata).slice(0, 1000)}` : ""}`;
          results.push({
            model,
            label: task.label,
            kind: task.kind,
            pass: false,
            cost: 0,
            timeMs: Date.now() - taskStart,
            details,
          });
          out(`ERR  ${model} ${task.kind}:${task.label} ${details}`);
        }
      }
    }
  }

  printSummary(results, spent);
  const expectedResults = modelList.length * tasks.length;
  if (results.length !== expectedResults || results.some((result) => !result.pass)) {
    process.exitCode = 1;
  }
}

main().catch((error) => fail((error as Error).message));

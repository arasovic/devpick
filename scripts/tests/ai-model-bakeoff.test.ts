import "dotenv/config";
import OpenAI from "openai";
import { jsonrepair } from "jsonrepair";
import { eq, desc } from "drizzle-orm";
import { db } from "../lib/db";
import {
  bundleStats,
  categories,
  comparisons,
  dailyDownloads,
  githubStats,
  packageCategories,
  packages,
} from "../../src/lib/schema";
import {
  buildCategoryOverviewPrompt,
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  validateMetricClaims,
  type PackageData,
} from "../lib/prompts";

const DEFAULT_MAX_COST = 0.05;
const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_MODELS = [
  "google/gemini-2.5-flash-lite",
  "openai/gpt-5-nano",
  "google/gemini-3.1-flash-lite",
  "openai/gpt-5-mini",
];

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "google/gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "openai/gpt-5-nano": { input: 0.05, output: 0.4 },
  "google/gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "openai/gpt-5-mini": { input: 0.25, output: 2 },
};

const OUTPUT_CAP = {
  comparison: 2400,
  package: 1200,
  category: 700,
} as const;

const COMPARISON_SAMPLES = ["ava-vs-cypress", "got-vs-superagent", "jspdf-vs-pdfkit"];
const PACKAGE_SAMPLES = ["winston"];
const CATEGORY_SAMPLES = ["logging"];

type TaskKind = keyof typeof OUTPUT_CAP;

interface ComparisonResult {
  verdict: string;
  criteria: Record<string, { a: string; b: string; winner: "a" | "b" | "tie" }>;
}

interface PackageSummaryResult {
  summary: string;
  whenToUse: string;
  whenNotToUse: string;
}

interface CategoryOverviewResult {
  overview: string;
}

interface PromptTask {
  kind: TaskKind;
  label: string;
  system: string;
  user: string;
  maxTokens: number;
  packageA?: PackageData;
  packageB?: PackageData;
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

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function bulletCount(text: string): number {
  return text.split("\n").filter((line) => line.trim().startsWith("- ")).length;
}

function costForTokens(model: string, promptTokens: number, completionTokens: number): number {
  const pricing = MODEL_PRICING[model];
  if (!pricing) throw new Error(`Missing bake-off pricing for ${model}`);
  return (promptTokens * pricing.input + completionTokens * pricing.output) / 1_000_000;
}

function estimateInputTokens(system: string, user: string): number {
  return Math.ceil((system.length + user.length) / 4);
}

function estimateTaskMaxCost(model: string, task: PromptTask): number {
  return costForTokens(
    model,
    estimateInputTokens(task.system, task.user),
    Math.min(task.maxTokens, OUTPUT_CAP[task.kind])
  );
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

async function getPackageData(pkgRow: typeof packages.$inferSelect): Promise<PackageData> {
  const [gh, bundle, weekly, cats] = await Promise.all([
    db.select().from(githubStats).where(eq(githubStats.packageId, pkgRow.id)).limit(1),
    db.select().from(bundleStats).where(eq(bundleStats.packageId, pkgRow.id)).limit(1),
    getWeeklyDownloads(pkgRow.id),
    db
      .select({ name: categories.name })
      .from(packageCategories)
      .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
      .where(eq(packageCategories.packageId, pkgRow.id)),
  ]);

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
  };
}

async function buildComparisonTask(slug: string): Promise<PromptTask> {
  const [row] = await db.select().from(comparisons).where(eq(comparisons.slug, slug)).limit(1);
  if (!row) throw new Error(`Comparison not found: ${slug}`);

  const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
  const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));
  const [packageA, packageB] = await Promise.all([
    getPackageData(pkgARow),
    getPackageData(pkgBRow),
  ]);
  const prompt = buildComparisonPrompt(packageA, packageB);

  return {
    kind: "comparison",
    label: slug,
    ...prompt,
    packageA,
    packageB,
  };
}

async function buildPackageTask(name: string): Promise<PromptTask> {
  const [pkgRow] = await db.select().from(packages).where(eq(packages.name, name)).limit(1);
  if (!pkgRow) throw new Error(`Package not found: ${name}`);
  const prompt = buildPackageSummaryPrompt(await getPackageData(pkgRow));
  return { kind: "package", label: name, ...prompt };
}

async function buildCategoryTask(slug: string): Promise<PromptTask> {
  const [cat] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  if (!cat) throw new Error(`Category not found: ${slug}`);

  const pkgRows = await db
    .select({ id: packages.id, name: packages.name })
    .from(packageCategories)
    .innerJoin(packages, eq(packageCategories.packageId, packages.id))
    .where(eq(packageCategories.categoryId, cat.id));

  const packageList = await Promise.all(
    pkgRows.map(async (pkg) => ({
      name: pkg.name,
      weeklyDownloads: await getWeeklyDownloads(pkg.id),
    }))
  );

  const prompt = buildCategoryOverviewPrompt(cat.name, packageList);
  return { kind: "category", label: slug, ...prompt };
}

async function buildTasks(): Promise<PromptTask[]> {
  return [
    ...(await Promise.all(COMPARISON_SAMPLES.map(buildComparisonTask))),
    ...(await Promise.all(PACKAGE_SAMPLES.map(buildPackageTask))),
    ...(await Promise.all(CATEGORY_SAMPLES.map(buildCategoryTask))),
  ];
}

async function callModel<T>(
  client: OpenAI,
  model: string,
  task: PromptTask
): Promise<{ data: T; cost: number }> {
  const maxTokens = Math.min(task.maxTokens, OUTPUT_CAP[task.kind]);
  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: task.system },
      { role: "user", content: task.user },
    ],
    response_format: { type: "json_object" },
    max_tokens: maxTokens,
  });

  const promptTokens = response.usage?.prompt_tokens ?? estimateInputTokens(task.system, task.user);
  const completionTokens = response.usage?.completion_tokens ?? maxTokens;
  const cost = costForTokens(model, promptTokens, completionTokens);
  const content = response.choices[0]?.message?.content;
  if (!content) throw new ModelCallError("Empty model response", cost);

  return {
    data: parseJson<T>(content),
    cost,
  };
}

function scoreComparison(task: PromptTask, data: ComparisonResult): string {
  if (!task.packageA || !task.packageB) return "missing package data";
  const words = wordCount(data.verdict ?? "");
  const criteria = Object.keys(data.criteria ?? {}).length;
  const validation = validateMetricClaims(data.verdict ?? "", task.packageA, task.packageB);
  const pass = words >= 550 && criteria >= 12 && criteria <= 16 && validation.valid;
  return `${pass ? "PASS" : "FAIL"} words=${words} criteria=${criteria} metrics=${validation.valid ? "pass" : "fail"}`;
}

function scorePackage(data: PackageSummaryResult): string {
  const words = wordCount(data.summary ?? "");
  const use = bulletCount(data.whenToUse ?? "");
  const notUse = bulletCount(data.whenNotToUse ?? "");
  const pass = words >= 250 && use >= 5 && use <= 8 && notUse >= 5;
  return `${pass ? "PASS" : "FAIL"} words=${words} use=${use} notUse=${notUse}`;
}

function scoreCategory(data: CategoryOverviewResult): string {
  const words = wordCount(data.overview ?? "");
  return `${words >= 150 ? "PASS" : "FAIL"} words=${words}`;
}

function isPass(details: string): boolean {
  return details.startsWith("PASS");
}

async function runTask(client: OpenAI, model: string, task: PromptTask): Promise<TaskResult> {
  const start = Date.now();
  if (task.kind === "comparison") {
    const { data, cost } = await callModel<ComparisonResult>(client, model, task);
    const details = scoreComparison(task, data);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost,
      details,
      timeMs: Date.now() - start,
    };
  }
  if (task.kind === "package") {
    const { data, cost } = await callModel<PackageSummaryResult>(client, model, task);
    const details = scorePackage(data);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost,
      details,
      timeMs: Date.now() - start,
    };
  }

  const { data, cost } = await callModel<CategoryOverviewResult>(client, model, task);
  const details = scoreCategory(data);
  return {
    model,
    label: task.label,
    kind: task.kind,
    pass: isPass(details),
    cost,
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
  if (!Number.isFinite(maxCostLimit) || maxCostLimit <= 0 || maxCostLimit > 0.25) {
    fail("--max-cost must be >0 and <=0.25");
  }
  if (!yes) {
    out(`Dry guard: this script can spend up to $${maxCostLimit.toFixed(4)}.`);
    out("Run with --yes to execute model calls.");
    return;
  }
  if (!process.env.OPENROUTER_API_KEY) {
    fail("OPENROUTER_API_KEY is required");
  }

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: OPENROUTER_BASE_URL,
    timeout: 45_000,
    maxRetries: 0,
  });
  const tasks = await buildTasks();
  const results: TaskResult[] = [];
  let spent = 0;

  out(
    `AI model bake-off: ${modelList.length} models, ${tasks.length} tasks, max $${maxCostLimit.toFixed(4)}`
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
          results.push({
            model,
            label: task.label,
            kind: task.kind,
            pass: false,
            cost: 0,
            timeMs: Date.now() - taskStart,
            details: (error as Error).message,
          });
          out(`ERR  ${model} ${task.kind}:${task.label} ${(error as Error).message}`);
        }
      }
    }
  }

  printSummary(results, spent);
}

main().catch((error) => fail((error as Error).message));

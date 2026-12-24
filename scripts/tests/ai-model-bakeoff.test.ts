import "dotenv/config";
import { writeFileSync } from "node:fs";
import OpenAI from "openai";
import { jsonrepair } from "jsonrepair";
import { eq } from "drizzle-orm";
import { categories, comparisons, packageCategories, packages } from "../../src/lib/schema";
import {
  getPackageData,
  getWeeklyDownloadMap,
  type GenerationDb,
  type PackageRowForData,
} from "../lib/ai/ai-generation-support";
import { buildCategoryClassificationPrompt } from "../lib/discovery/candidate-prompts";
import {
  buildCategoryOverviewPrompt,
  buildComparisonPrompt,
  buildPackageSummaryPrompt,
  type PackageData,
} from "../lib/ai/prompts";
import { loadReadmeExcerpt, type ReadmeSource } from "../lib/ai/readme-excerpt";
import {
  categoryClassificationSchema,
  categoryOverviewSchema,
  comparisonContentSchema,
  packageSummarySchema,
} from "../lib/ai/ai-response-schemas";
import {
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "../lib/ai/ai-content-shape";
import {
  getCategoryOverride,
  getComparisonOverride,
  getPackageOverride,
  mergeContext,
  type ReasoningEffort,
} from "../lib/ai/ai-overrides";
import {
  costForTokens,
  estimateInputTokens,
  exceedsCostCap,
  parseModelBakeoffOptions,
  type ModelBakeoffOptions,
} from "../lib/ai/model-bakeoff";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const REASONING_EFFORT: Record<string, ReasoningEffort> = {
  "openai/gpt-6-luna": "none",
  "anthropic/claude-haiku-5.5": "none",
  "deepseek/deepseek-v4.1-flash": "none",
};

const COMPARISON_SAMPLES = [
  "ava-vs-cypress",
  "got-vs-superagent",
  "jspdf-vs-pdfkit",
  "ajv-vs-zod",
  "bullmq-vs-p-queue",
  "bun-vs-deno",
  "cac-vs-commander",
  "chart.js-vs-echarts",
  "clerk-nextjs-vs-next-auth",
  "dayjs-vs-luxon",
  "dnd-kit-core-vs-react-beautiful-dnd",
  "drizzle-orm-vs-prisma",
  "eslint-vs-rslint-core",
  "express-vs-koa",
  "googleapis-vs-graphql",
  "i18next-vs-next-intl",
  "jotai-vs-zustand",
  "lemonsqueezy-lemonsqueezy.js-vs-stripe",
  "lexical-vs-tiptap-core",
  "multer-vs-uploadthing",
  "react-router-vs-remix-run-router",
  "react-vs-vue",
  "rollup-vs-vite",
  "socket.io-vs-ws",
];
const PACKAGE_SAMPLES = [
  "winston",
  "@tanstack/react-query",
  "bun",
  "googleapis",
  "koa",
  "react",
  "vite",
];
const NOVELTY_PACKAGE_SAMPLES = ["@rslint/core", "ultracite", "@vercel/remote-rush"];
const CATEGORY_SAMPLES = ["logging", "auth-management", "bundler", "queue"];
const CLASSIFICATION_SAMPLES: Array<{ packageName: string; category: string; fits: boolean }> = [
  { packageName: "jotai", category: "state-management", fits: true },
  { packageName: "cypress", category: "testing", fits: true },
  { packageName: "ky", category: "http-client", fits: true },
  { packageName: "drizzle-orm", category: "orm-database", fits: true },
  { packageName: "ajv", category: "validation", fits: true },
  { packageName: "esbuild", category: "bundler", fits: true },
  { packageName: "dayjs", category: "date-time", fits: true },
  { packageName: "gsap", category: "animation", fits: true },
  { packageName: "react-hook-form", category: "form", fits: true },
  { packageName: "wouter", category: "routing", fits: true },
  { packageName: "@clerk/nextjs", category: "auth", fits: true },
  { packageName: "pino", category: "logging", fits: true },
  { packageName: "nx", category: "monorepo", fits: true },
  { packageName: "sharp", category: "image", fits: true },
  { packageName: "marked", category: "markdown", fits: true },
  { packageName: "socket.io", category: "websocket", fits: true },
  { packageName: "bullmq", category: "queue", fits: true },
  { packageName: "sonner", category: "toast-notification", fits: true },
  { packageName: "stripe", category: "payment", fits: true },
  { packageName: "fuse.js", category: "search", fits: true },
  { packageName: "winston", category: "http-client", fits: false },
  { packageName: "dayjs", category: "charts", fits: false },
  { packageName: "zustand", category: "pdf", fits: false },
  { packageName: "nodemailer", category: "table", fits: false },
  { packageName: "eslint", category: "payment", fits: false },
  { packageName: "commander", category: "toast-notification", fits: false },
  { packageName: "vite", category: "i18n", fits: false },
  { packageName: "tailwindcss", category: "queue", fits: false },
  { packageName: "multer", category: "image", fits: false },
  { packageName: "ws", category: "http-client", fits: false },
];

type TaskKind = "comparison" | "package" | "category" | "classification";

let db: GenerationDb;
let options: ModelBakeoffOptions;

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
  expectedCategory?: string;
}

interface TaskResult {
  model: string;
  label: string;
  kind: TaskKind;
  pass: boolean;
  cost: number;
  timeMs: number;
  details: string;
  violations?: string[];
  content?: object;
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

const RESPONSE_SCHEMAS = {
  comparison: comparisonContentSchema,
  package: packageSummarySchema,
  category: categoryOverviewSchema,
};

function out(text = "") {
  process.stdout.write(`${text}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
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

async function loadPackageData(
  row: PackageRowForData & ReadmeSource,
  weeklyDownloads: Map<number, number>
): Promise<PackageData> {
  const data = await getPackageData(db, row, weeklyDownloads);
  if (options.variant !== "readme") return data;
  const readme = await loadReadmeExcerpt(row);
  out(
    `README ${readme.wholeProject ? "github" : "npm"} prose=${readme.prose.length} example=${readme.example.length} ${data.name}`
  );
  return { ...data, readme };
}

async function buildComparisonTask(slug: string): Promise<PromptTask> {
  const [row] = await db.select().from(comparisons).where(eq(comparisons.slug, slug)).limit(1);
  if (!row) throw new Error(`Comparison not found: ${slug}`);

  const [pkgARow] = await db.select().from(packages).where(eq(packages.id, row.packageAId!));
  const [pkgBRow] = await db.select().from(packages).where(eq(packages.id, row.packageBId!));
  if (!pkgARow || !pkgBRow) throw new Error(`Comparison packages not found: ${slug}`);
  const weeklyDownloads = await getWeeklyDownloadMap(db, [pkgARow.id, pkgBRow.id]);
  const [packageA, packageB] = await Promise.all([
    loadPackageData(pkgARow, weeklyDownloads),
    loadPackageData(pkgBRow, weeklyDownloads),
  ]);
  const pkgAContext = getPackageOverride(pkgARow.name)?.context;
  const pkgBContext = getPackageOverride(pkgBRow.name)?.context;
  const context = mergeContext(
    pkgAContext ? `About ${pkgARow.name}: ${pkgAContext}` : undefined,
    pkgBContext ? `About ${pkgBRow.name}: ${pkgBContext}` : undefined,
    getComparisonOverride(slug)?.context
  );
  const prompt = buildComparisonPrompt(packageA, packageB, context);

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
  const weeklyDownloads = await getWeeklyDownloadMap(db, [pkgRow.id]);
  const packageData = await loadPackageData(pkgRow, weeklyDownloads);
  const prompt = buildPackageSummaryPrompt(packageData, getPackageOverride(name)?.context);
  return { kind: "package", label: name, ...prompt };
}

async function buildCategoryTask(slug: string): Promise<PromptTask> {
  const [cat] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  if (!cat) throw new Error(`Category not found: ${slug}`);

  const pkgRows = await db
    .select({ id: packages.id, name: packages.name, description: packages.description })
    .from(packageCategories)
    .innerJoin(packages, eq(packageCategories.packageId, packages.id))
    .where(eq(packageCategories.categoryId, cat.id));

  const weeklyDownloads = await getWeeklyDownloadMap(
    db,
    pkgRows.map((pkg) => pkg.id)
  );
  const packageList = pkgRows.map((pkg) => ({
    name: pkg.name,
    description: pkg.description,
    weeklyDownloads: weeklyDownloads.get(pkg.id) ?? null,
  }));
  const prompt = buildCategoryOverviewPrompt(
    cat.name,
    packageList,
    getCategoryOverride(slug)?.context
  );
  return { kind: "category", label: slug, ...prompt };
}

async function buildClassificationTask(
  sample: (typeof CLASSIFICATION_SAMPLES)[number]
): Promise<PromptTask> {
  const [pkgRow] = await db
    .select()
    .from(packages)
    .where(eq(packages.name, sample.packageName))
    .limit(1);
  if (!pkgRow) throw new Error(`Package not found: ${sample.packageName}`);
  const [cat] = await db
    .select()
    .from(categories)
    .where(eq(categories.slug, sample.category))
    .limit(1);
  if (!cat) throw new Error(`Category not found: ${sample.category}`);
  const ownSlugs = await db
    .select({ slug: categories.slug })
    .from(packageCategories)
    .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
    .where(eq(packageCategories.packageId, pkgRow.id));
  if (ownSlugs.some((row) => row.slug === sample.category) !== sample.fits) {
    throw new Error(`Mislabeled classification sample: ${sample.packageName} → ${sample.category}`);
  }
  const prompt = buildCategoryClassificationPrompt(
    pkgRow.name,
    pkgRow.description ?? "",
    pkgRow.registryKeywords ?? [],
    [{ slug: cat.slug, name: cat.name }]
  );
  return {
    kind: "classification",
    label: `${sample.packageName}:${sample.category}`,
    ...prompt,
    expectedCategory: sample.fits ? sample.category : "none",
  };
}

async function buildTasks(): Promise<PromptTask[]> {
  if (options.mode === "classification") {
    return Promise.all(CLASSIFICATION_SAMPLES.map(buildClassificationTask));
  }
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
): Promise<{ data: T; cost: number; finishReason: string | null }> {
  const maxTokens = task.maxTokens;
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
  const finishReason = response.choices[0]?.finish_reason ?? null;
  if (!content) throw new ModelCallError(`Empty model response finish=${finishReason}`, cost);

  try {
    return { data: parseJson<T>(content), cost, finishReason };
  } catch (error) {
    throw new ModelCallError(
      `Invalid JSON response finish=${finishReason}: ${(error as Error).message}`,
      cost
    );
  }
}

function isPass(details: string): boolean {
  return details.startsWith("PASS");
}

function resultDetails(
  schemaValid: boolean,
  shape: { valid: boolean; violations: string[] },
  novelty = "n/a"
): string {
  const pass = schemaValid && shape.valid && novelty !== "fail";
  const violations = shape.violations;
  const violationText = violations.length ? ` violations=${JSON.stringify(violations)}` : "";
  return `${pass ? "PASS" : "FAIL"} schema=${schemaValid ? "pass" : "fail"} shape=${shape.valid ? "pass" : "fail"} novelty=${novelty}${violationText}`;
}

async function runTask(client: OpenAI, model: string, task: PromptTask): Promise<TaskResult> {
  const start = Date.now();
  if (task.kind === "classification") {
    const { data, cost, finishReason } = await callModel<unknown>(client, model, task);
    const parsed = categoryClassificationSchema.safeParse(data);
    const answer = parsed.success ? parsed.data : null;
    const accepted = answer !== null && answer.category !== "none" && answer.confidence !== "low";
    const correct =
      task.expectedCategory === "none"
        ? answer !== null && !accepted
        : accepted && answer.category === task.expectedCategory;
    const pass = finishReason === "stop" && correct;
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass,
      cost,
      details: `${pass ? "PASS" : "FAIL"} schema=${answer ? "pass" : "fail"} finish=${finishReason} expected=${task.expectedCategory} got=${answer ? `${answer.category}/${answer.confidence}` : "-"}`,
      timeMs: Date.now() - start,
    };
  }
  if (task.kind === "comparison") {
    const { data, cost } = await callModel<ComparisonResult>(client, model, task);
    const parsed = RESPONSE_SCHEMAS.comparison.safeParse(data);
    const shape =
      parsed.success && task.packageA && task.packageB
        ? validateComparisonContent(parsed.data, task.packageA, task.packageB)
        : { valid: false, violations: ["Comparison schema or package data is invalid"] };
    const details = resultDetails(parsed.success, shape);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost,
      details,
      timeMs: Date.now() - start,
      violations: shape.violations,
      content: data,
    };
  }
  if (task.kind === "package") {
    const { data, cost } = await callModel<PackageSummaryResult>(client, model, task);
    const parsed = RESPONSE_SCHEMAS.package.safeParse(data);
    const shape = parsed.success
      ? validatePackageSummaryContent(parsed.data)
      : { valid: false, violations: ["Package schema is invalid"] };
    let novelty = "n/a";
    if (task.label === "@rslint/core" && parsed.success) {
      const text = `${parsed.data.summary}\n${parsed.data.whenToUse}\n${parsed.data.whenNotToUse}`;
      const rejectsRust = !/written in Rust|Rust-based/i.test(text);
      const requiresCurrentArchitecture = /Go|typescript-go/i.test(text);
      novelty = rejectsRust && requiresCurrentArchitecture ? "pass" : "fail";
    }
    if (novelty === "fail") shape.violations.push("novelty check failed");
    const details = resultDetails(parsed.success, shape, novelty);
    return {
      model,
      label: task.label,
      kind: task.kind,
      pass: isPass(details),
      cost,
      details,
      timeMs: Date.now() - start,
      violations: shape.violations,
      content: data,
    };
  }

  const { data, cost } = await callModel<CategoryOverviewResult>(client, model, task);
  const parsed = RESPONSE_SCHEMAS.category.safeParse(data);
  const shape = parsed.success
    ? validateCategoryOverviewContent(parsed.data)
    : { valid: false, violations: ["Category schema is invalid"] };
  const details = resultDetails(parsed.success, shape);
  return {
    model,
    label: task.label,
    kind: task.kind,
    pass: isPass(details),
    cost,
    details,
    timeMs: Date.now() - start,
    violations: shape.violations,
    content: data,
  };
}

function printSummary(results: TaskResult[], spent: number) {
  out("\nSUMMARY");
  out("Model                              Pass  Tasks  Cost      Avg s");
  out("-".repeat(68));
  for (const model of options.models) {
    const rows = results.filter((result) => result.model === model);
    if (!rows.length) continue;
    const pass = rows.filter((row) => row.pass).length;
    const cost = rows.reduce((sum, row) => sum + row.cost, 0);
    const avgSeconds = rows.reduce((sum, row) => sum + row.timeMs, 0) / rows.length / 1000;
    out(
      `${model.padEnd(34)} ${String(pass).padStart(2)}/${String(rows.length).padEnd(2)}  $${cost.toFixed(4)}   ${avgSeconds.toFixed(1)}`
    );
  }
  printClassificationBreakdown(results);
  out(`\nTotal spent: $${spent.toFixed(4)} / $${options.maxCost.toFixed(4)}`);
}

function printClassificationBreakdown(results: TaskResult[]) {
  const negativeLabels = new Set(
    CLASSIFICATION_SAMPLES.filter((sample) => !sample.fits).map(
      (sample) => `${sample.packageName}:${sample.category}`
    )
  );
  const passed = (rows: TaskResult[]) => `${rows.filter((row) => row.pass).length}/${rows.length}`;
  const header = "Model                              Positive  Negative  JSON fail  Truncated";
  let printedHeader = false;
  for (const model of options.models) {
    const rows = results.filter((row) => row.model === model && row.kind === "classification");
    if (!rows.length) continue;
    if (!printedHeader) {
      out("\nCLASSIFICATION");
      out(header);
      out("-".repeat(header.length));
      printedHeader = true;
    }
    const negatives = rows.filter((row) => negativeLabels.has(row.label));
    const positives = rows.filter((row) => !negativeLabels.has(row.label));
    const jsonFailures = rows.filter((row) =>
      /schema=fail|^Invalid JSON response|^Empty model response/.test(row.details)
    ).length;
    const truncated = rows.filter((row) => row.details.includes("finish=length")).length;
    out(
      `${model.padEnd(34)} ${passed(positives).padEnd(9)} ${passed(negatives).padEnd(9)} ${String(jsonFailures).padEnd(10)} ${truncated}`
    );
  }
}

function writeSamples(results: TaskResult[], flag: "w" | "wx" = "w") {
  if (!options.outFile) return;
  const samples = results.map(({ model, label, kind, pass, details, violations, content }) => ({
    variant: options.variant,
    model,
    label,
    kind,
    pass,
    violations: violations ?? [details],
    ...content,
  }));
  writeFileSync(options.outFile, JSON.stringify(samples, null, 2), { flag });
}

async function main() {
  options = parseModelBakeoffOptions(process.argv.slice(2));
  if (!options.approved) {
    out(`Dry guard: this script can spend up to $${options.maxCost.toFixed(4)}.`);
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
    (task) => !options.tasks || options.tasks.includes(task.label)
  );
  const results: TaskResult[] = [];
  let spent = 0;

  out(
    `AI model bake-off: ${options.models.length} models, ${tasks.length} tasks, mode=${options.mode}, variant=${options.variant}, max $${options.maxCost.toFixed(4)}`
  );

  writeSamples(results, "wx");
  for (const model of options.models) {
    for (const task of tasks) {
      if (exceedsCostCap(model, task, spent, options.maxCost)) {
        out(
          `SKIP ${model} ${task.label}: projected max would exceed $${options.maxCost.toFixed(4)}`
        );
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
      writeSamples(results);
    }
  }

  printSummary(results, spent);
  const expectedResults = options.models.length * tasks.length;
  if (results.length !== expectedResults || results.some((result) => !result.pass)) {
    process.exitCode = 1;
  }
}

main().catch((error) => fail((error as Error).message));

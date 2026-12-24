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
import {
  categoryClassificationSchema,
  categoryOverviewSchema,
  comparisonContentSchema,
  packageSummarySchema,
} from "../lib/ai/ai-response-schemas";
import {
  dropUnsupportedCriteria,
  validateCategoryOverviewContent,
  validateComparisonContent,
  validatePackageSummaryContent,
} from "../lib/ai/ai-content-shape";
import {
  getCategoryOverride,
  getComparisonOverride,
  getPackageOverride,
  mergeContext,
} from "../lib/ai/ai-overrides";
import {
  costForTokens,
  estimateInputTokens,
  exceedsCostCap,
  generateWithCorrection,
  ModelCallError,
  parseModelBakeoffOptions,
  withReasoningAllowance,
  type BakeoffPrompt,
  type BakeoffResponse,
  type BakeoffUsage,
  type ModelBakeoffOptions,
} from "../lib/ai/model-bakeoff";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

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

interface PromptTask extends BakeoffPrompt {
  kind: TaskKind;
  label: string;
  packageA?: PackageData;
  packageB?: PackageData;
  expectedCategory?: string;
}

interface TaskResult extends BakeoffUsage {
  pass: boolean;
  firstPass: boolean;
  details: string;
  corrected?: boolean;
  violations?: string[];
  firstViolations?: string[];
  content?: object;
}

interface RecordedResult extends TaskResult {
  model: string;
  task: PromptTask;
  timeMs: number;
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
  row: PackageRowForData,
  weeklyDownloads: Map<number, number>
): Promise<PackageData> {
  const data = await getPackageData(db, row, weeklyDownloads);
  out(
    `README ${data.readme?.wholeProject ? "github" : "npm"} prose=${data.readme?.prose.length} example=${data.readme?.example.length} ${data.name}`
  );
  return data;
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
    .select({
      id: packages.id,
      name: packages.name,
      description: packages.description,
      deprecated: packages.deprecated,
    })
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
    deprecated: pkg.deprecated,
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

function describeRequestError(error: unknown): string {
  const metadata =
    error instanceof OpenAI.APIError
      ? (error.error as { metadata?: unknown } | undefined)?.metadata
      : undefined;
  return `${(error as Error).message}${metadata ? ` ${JSON.stringify(metadata).slice(0, 1000)}` : ""}`;
}

async function callModel(
  client: OpenAI,
  model: string,
  label: string,
  prompt: BakeoffPrompt
): Promise<BakeoffResponse> {
  const maxTokens = prompt.maxTokens;
  const start = Date.now();
  const response = await client.chat.completions
    .create({
      model,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
      response_format: { type: "json_object" },
      max_tokens: maxTokens,
      reasoning: { effort: options.effort },
    } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming)
    .catch((error: unknown) => {
      throw new ModelCallError(describeRequestError(error));
    });
  const reasoningTokens = response.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  out(
    `  ${model} ${label} finish=${response.choices[0]?.finish_reason ?? "-"} out=${response.usage?.completion_tokens ?? "-"} seconds=${((Date.now() - start) / 1000).toFixed(1)} reasoning=${reasoningTokens} billed=${response.usage && "cost" in response.usage ? response.usage.cost : "-"}`
  );

  const promptTokens =
    response.usage?.prompt_tokens ?? estimateInputTokens(prompt.system, prompt.user);
  const completionTokens = response.usage?.completion_tokens ?? maxTokens;
  const billed = (response.usage as { cost?: number } | undefined)?.cost;
  const cost = billed ?? costForTokens(model, promptTokens, completionTokens);
  const usage = { cost, promptTokens, completionTokens };
  const content = response.choices[0]?.message?.content;
  const finishReason = response.choices[0]?.finish_reason ?? null;
  if (!content) throw new ModelCallError(`Empty model response finish=${finishReason}`, usage);

  try {
    const data = parseJson<unknown>(content);
    if (typeof data !== "object" || data === null) throw new Error("not a JSON object");
    return { ...usage, data, finishReason };
  } catch (error) {
    throw new ModelCallError(
      `Invalid JSON response finish=${finishReason}: ${(error as Error).message}`,
      usage
    );
  }
}

function validateShape(task: PromptTask, content: object) {
  if (task.kind === "comparison") {
    if (!task.packageA || !task.packageB) throw new Error(`Missing package data: ${task.label}`);
    return validateComparisonContent(content, task.packageA, task.packageB);
  }
  return task.kind === "package"
    ? validatePackageSummaryContent(content)
    : validateCategoryOverviewContent(content);
}

function failsNoveltyCheck(task: PromptTask, content: object): boolean {
  if (task.label !== "@rslint/core") return false;
  const text = JSON.stringify(content);
  const rejectsRust = !/written in Rust|Rust-based/i.test(text);
  const requiresCurrentArchitecture = /Go|typescript-go/i.test(text);
  return !rejectsRust || !requiresCurrentArchitecture;
}

async function runClassificationTask(
  client: OpenAI,
  model: string,
  task: PromptTask
): Promise<TaskResult> {
  const { data, finishReason, ...usage } = await callModel(client, model, task.label, task);
  const parsed = categoryClassificationSchema.safeParse(data);
  const answer = parsed.success ? parsed.data : null;
  const accepted = answer !== null && answer.category !== "none" && answer.confidence !== "low";
  const correct =
    task.expectedCategory === "none"
      ? answer !== null && !accepted
      : accepted && answer.category === task.expectedCategory;
  const pass = finishReason === "stop" && correct;
  return {
    ...usage,
    pass,
    firstPass: pass,
    details: `${pass ? "PASS" : "FAIL"} schema=${answer ? "pass" : "fail"} finish=${finishReason} expected=${task.expectedCategory} got=${answer ? `${answer.category}/${answer.confidence}` : "-"}`,
  };
}

async function runTask(
  client: OpenAI,
  model: string,
  task: PromptTask,
  spent: number
): Promise<TaskResult> {
  if (task.kind === "classification") return runClassificationTask(client, model, task);
  const schema = RESPONSE_SCHEMAS[task.kind];
  const { data, ...generation } = await generateWithCorrection(
    task,
    (content) => validateShape(task, content),
    async (prompt) => {
      const response = await callModel(client, model, task.label, prompt);
      return task.kind === "comparison"
        ? { ...response, data: dropUnsupportedCriteria(response.data) }
        : response;
    },
    (prompt, firstCost) => {
      if (!exceedsCostCap(model, prompt, spent + firstCost, options.maxCost)) return true;
      out(
        `SKIP correction ${model} ${task.label}: projected max would exceed $${options.maxCost.toFixed(4)}`
      );
      return false;
    }
  );
  const violations = [...generation.violations];
  if (!schema.safeParse(data).success) violations.push(`${task.kind} schema is invalid`);
  if (failsNoveltyCheck(task, data)) violations.push("novelty check failed");
  const firstViolations = generation.firstViolations.length
    ? generation.firstViolations
    : violations;
  const pass = violations.length === 0;
  return {
    ...generation,
    pass,
    firstPass: firstViolations.length === 0,
    violations,
    firstViolations,
    content: data,
    details: `first=${firstViolations.length ? "fail" : "pass"} corrected=${generation.corrected}${pass ? "" : ` violations=${JSON.stringify(violations)}`}`,
  };
}

function printSummary(results: RecordedResult[], spent: number) {
  out("\nSUMMARY");
  out("Model                              First try  Final  Cost      Avg s");
  out("-".repeat(68));
  for (const model of options.models) {
    const rows = results.filter((result) => result.model === model);
    if (!rows.length) continue;
    const firstPasses = rows.filter((row) => row.firstPass).length;
    const passes = rows.filter((row) => row.pass).length;
    const cost = rows.reduce((sum, row) => sum + row.cost, 0);
    const avgSeconds = rows.reduce((sum, row) => sum + row.timeMs, 0) / rows.length / 1000;
    out(
      `${model.padEnd(34)} ${`${firstPasses}/${rows.length}`.padEnd(9)}  ${`${passes}/${rows.length}`.padEnd(5)}  $${cost.toFixed(4)}   ${avgSeconds.toFixed(1)}`
    );
  }
  printClassificationBreakdown(results);
  out(`\nTotal spent: $${spent.toFixed(4)} / $${options.maxCost.toFixed(4)}`);
}

function printClassificationBreakdown(results: RecordedResult[]) {
  const negativeLabels = new Set(
    CLASSIFICATION_SAMPLES.filter((sample) => !sample.fits).map(
      (sample) => `${sample.packageName}:${sample.category}`
    )
  );
  const passed = (rows: RecordedResult[]) =>
    `${rows.filter((row) => row.pass).length}/${rows.length}`;
  const header = "Model                              Positive  Negative  JSON fail  Truncated";
  let printedHeader = false;
  for (const model of options.models) {
    const rows = results.filter((row) => row.model === model && row.task.kind === "classification");
    if (!rows.length) continue;
    if (!printedHeader) {
      out("\nCLASSIFICATION");
      out(header);
      out("-".repeat(header.length));
      printedHeader = true;
    }
    const negatives = rows.filter((row) => negativeLabels.has(row.task.label));
    const positives = rows.filter((row) => !negativeLabels.has(row.task.label));
    const jsonFailures = rows.filter((row) =>
      /schema=fail|^Invalid JSON response|^Empty model response/.test(row.details)
    ).length;
    const truncated = rows.filter((row) => row.details.includes("finish=length")).length;
    out(
      `${model.padEnd(34)} ${passed(positives).padEnd(9)} ${passed(negatives).padEnd(9)} ${String(jsonFailures).padEnd(10)} ${truncated}`
    );
  }
}

function writeSamples(results: RecordedResult[], flag: "w" | "wx" = "w") {
  if (!options.outFile) return;
  const samples = results.map(({ model, task, content, ...result }) => ({
    effort: options.effort,
    model,
    label: task.label,
    kind: task.kind,
    pass: result.pass,
    firstPass: result.firstPass,
    corrected: result.corrected ?? false,
    violations: result.violations ?? [result.details],
    firstViolations: result.firstViolations ?? [result.details],
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    cost: result.cost,
    ...content,
    system: task.system,
    user: task.user,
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
    timeout: 120_000,
    maxRetries: 0,
  });
  const tasks = (await buildTasks())
    .filter((task) => !options.tasks || options.tasks.includes(task.label))
    .map((task) => withReasoningAllowance(task, options.effort));
  const results: RecordedResult[] = [];
  let spent = 0;

  out(
    `AI model bake-off: ${options.models.length} models, ${tasks.length} tasks, mode=${options.mode}, effort=${options.effort}, max $${options.maxCost.toFixed(4)}`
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

      const start = Date.now();
      const result = await runTask(client, model, task, spent).catch((error): TaskResult => {
        if (!(error instanceof ModelCallError)) throw error;
        return { ...error.usage, pass: false, firstPass: false, details: error.message };
      });
      spent += result.cost;
      const timeMs = Date.now() - start;
      results.push({ ...result, model, task, timeMs });
      out(
        `${result.pass ? "PASS" : result.violations ? "FAIL" : "ERR "} ${model} ${task.kind}:${task.label} $${result.cost.toFixed(4)} ${(timeMs / 1000).toFixed(1)}s ${result.details}`
      );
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

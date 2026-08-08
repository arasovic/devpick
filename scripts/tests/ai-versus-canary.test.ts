import "dotenv/config";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import OpenAI from "openai";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  bundleStats,
  categories,
  dailyDownloads,
  githubStats,
  packageCategories,
  packages,
} from "../../src/lib/schema";
import { encodePackageName, fetchWithRetry, parseGithubUrl } from "../lib/api";
import { validateComparisonContent } from "../lib/ai-content-shape";
import { buildStrictResponseFormat } from "../lib/ai-canary-openrouter";
import { comparisonContentSchema, groundingVerificationSchema } from "../lib/ai-response-schemas";
import { buildComparisonContext, getPackageOverride } from "../lib/ai-overrides";
import {
  CANARY_GENERATOR_CONFIGS,
  CANARY_MODELS,
  CANARY_PHASE,
  CANARY_SAMPLES,
  CANARY_VERIFIER_CONFIG,
  type AiVersusCanaryReport,
  type AiVersusCanaryResult,
  type AiVersusCanarySourceSummary,
  assertCanaryBudget,
  buildCanaryRequestConfig,
  buildCanaryReport,
  describeCanaryRequest,
  parseCanaryOptions,
  renderCanaryMarkdown,
  validateCanaryIdentity,
} from "../lib/ai-versus-canary";
import {
  parseGitHubReadme,
  parseNpmRegistryDocument,
  parseNpmRegistryPackage,
} from "../lib/external-schemas";
import { prepareGroundingSnapshot, readBoundedResponse } from "../lib/grounding-collection";
import {
  buildGroundingVerificationPrompt,
  MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS,
  validateGroundingEvidence,
} from "../lib/grounding-verification";
import { getModelPricing, parseValidatedJson } from "../lib/openai";
import {
  hashGroundingText,
  selectGroundingSections,
  type GroundingSource,
} from "../lib/package-grounding";
import { buildComparisonPrompt, type GroundedPackageData } from "../lib/prompts";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const ARTIFACT_DIRECTORY = resolve("artifacts/ai-versus-canary");

interface ModelUsage {
  promptTokens: number;
  completionTokens: number;
}

interface LivePackageData {
  data: GroundedPackageData;
  sourceSummary: AiVersusCanarySourceSummary;
}

class ModelCallError extends Error {
  constructor(
    message: string,
    readonly cost: number,
    readonly usage: ModelUsage
  ) {
    super(message);
    this.name = "ModelCallError";
  }
}

function out(message = ""): void {
  process.stdout.write(`${message}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function usageCost(model: string, usage: ModelUsage): number {
  const pricing = getModelPricing(model);
  return usage.promptTokens * pricing.input + usage.completionTokens * pricing.output;
}

function projectedCallCost(model: string, promptChars: number, maxTokens: number): number {
  const pricing = getModelPricing(model);
  const safetyInputTokens = Math.ceil(promptChars * 1.1);
  return safetyInputTokens * pricing.input + maxTokens * pricing.output;
}

function emptyUsage(): ModelUsage {
  return { promptTokens: 0, completionTokens: 0 };
}

function addUsage(left: ModelUsage, right: ModelUsage): ModelUsage {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    completionTokens: left.completionTokens + right.completionTokens,
  };
}

function buildGitHubReadmeUrl(owner: string, repo: string, directory: string | null): string {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  if (!directory) return base;
  const segments = directory.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("/")
    )
  ) {
    throw new Error("Invalid repository directory");
  }
  return `${base}/${segments.map(encodeURIComponent).join("/")}`;
}

async function fetchJson(url: string, headers?: HeadersInit): Promise<unknown> {
  const response = await fetchWithRetry(url, headers ? { headers } : {}, 3, 30_000);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return JSON.parse(await readBoundedResponse(response));
}

async function fetchGroundingSource(packageName: string): Promise<{
  version: string;
  source: GroundingSource;
  summary: AiVersusCanarySourceSummary;
}> {
  const encodedName = encodePackageName(packageName);
  const registryUrl = `https://registry.npmjs.org/${encodedName}`;
  const latestValue = await fetchJson(`${registryUrl}/latest`);
  const latest = parseNpmRegistryPackage(latestValue);
  let npmReadme: string | null = null;
  try {
    npmReadme = parseNpmRegistryDocument(await fetchJson(registryUrl)).readme;
  } catch {
    npmReadme = null;
  }

  let snapshot = prepareGroundingSnapshot({
    packageId: 0,
    packageName,
    version: latest.version,
    npmReadme: npmReadme ? { text: npmReadme, url: registryUrl } : null,
    githubReadme: null,
    existing: null,
  });

  if (!snapshot) {
    const repository = parseGithubUrl(latest.repositoryUrl);
    if (!repository) throw new Error(`No usable official README for ${packageName}`);
    const headers: HeadersInit = { Accept: "application/vnd.github+json" };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const readmeValue = await fetchJson(
      buildGitHubReadmeUrl(repository.owner, repository.repo, latest.repositoryDirectory),
      headers
    );
    const readme = parseGitHubReadme(readmeValue);
    snapshot = prepareGroundingSnapshot({
      packageId: 0,
      packageName,
      version: latest.version,
      npmReadme: null,
      githubReadme: { text: readme.text, url: readme.url },
      existing: null,
    });
  }

  if (!snapshot || !snapshot.sourceUrl) {
    throw new Error(`No usable official README for ${packageName}`);
  }

  const source: GroundingSource = {
    packageName,
    kind: snapshot.sourceKind,
    text: snapshot.sourceText,
    hash: snapshot.sourceHash,
    url: snapshot.sourceUrl,
  };
  return {
    version: latest.version,
    source,
    summary: {
      packageName,
      packageVersion: latest.version,
      kind: snapshot.sourceKind,
      url: snapshot.sourceUrl,
      hash: snapshot.sourceHash,
    },
  };
}

async function loadPackageData(
  packageName: string,
  db: (typeof import("../lib/db"))["db"]
): Promise<LivePackageData> {
  const [pkg] = await db
    .select({
      id: packages.id,
      name: packages.name,
      description: packages.description,
      latestVersion: packages.latestVersion,
      license: packages.license,
      unpackedSize: packages.unpackedSize,
    })
    .from(packages)
    .where(eq(packages.name, packageName))
    .limit(1);
  if (!pkg) throw new Error(`Package not found in devpick: ${packageName}`);

  const [source, githubRows, bundleRows, downloadRows, categoryRows] = await Promise.all([
    fetchGroundingSource(packageName),
    db
      .select({
        stars: githubStats.stars,
        forks: githubStats.forks,
        openIssues: githubStats.openIssues,
        lastPush: githubStats.lastPush,
        topics: githubStats.topics,
      })
      .from(githubStats)
      .where(eq(githubStats.packageId, pkg.id))
      .limit(1),
    db
      .select({ gzipSizeBytes: bundleStats.gzipSizeBytes })
      .from(bundleStats)
      .where(eq(bundleStats.packageId, pkg.id))
      .limit(1),
    db
      .select({ downloads: dailyDownloads.downloads })
      .from(dailyDownloads)
      .where(eq(dailyDownloads.packageId, pkg.id))
      .orderBy(desc(dailyDownloads.day))
      .limit(7),
    db
      .select({ name: categories.name })
      .from(packageCategories)
      .innerJoin(categories, eq(packageCategories.categoryId, categories.id))
      .where(eq(packageCategories.packageId, pkg.id)),
  ]);

  const github = githubRows[0];
  const editorialContext = getPackageOverride(packageName)?.context;
  return {
    data: {
      name: pkg.name,
      description: pkg.description,
      latestVersion: source.version,
      license: pkg.license,
      weeklyDownloads: downloadRows.length
        ? downloadRows.reduce((sum, row) => sum + row.downloads, 0)
        : null,
      stars: github?.stars ?? null,
      forks: github?.forks ?? null,
      openIssues: github?.openIssues ?? null,
      lastPush: github?.lastPush ?? null,
      unpackedSize: pkg.unpackedSize,
      gzipSizeBytes: bundleRows[0]?.gzipSizeBytes ?? null,
      topics: github?.topics ?? null,
      categoryNames: categoryRows.map((row) => row.name),
      grounding: [
        source.source,
        ...(editorialContext
          ? [
              {
                packageName,
                kind: "editorial_context" as const,
                text: editorialContext,
                hash: hashGroundingText(editorialContext),
              },
            ]
          : []),
      ],
    },
    sourceSummary: source.summary,
  };
}

async function callJson(
  client: OpenAI,
  generatorModel: (typeof CANARY_MODELS)[number],
  role: "generator" | "verifier",
  prompt: { system: string; user: string; maxTokens: number }
): Promise<{ data: unknown; cost: number; usage: ModelUsage }> {
  const requestConfig = buildCanaryRequestConfig(generatorModel, role);
  const responseLabel = describeCanaryRequest(generatorModel, role);
  const verifierPricing = getModelPricing(CANARY_VERIFIER_CONFIG.model);
  const response = await client.chat.completions.create({
    ...requestConfig,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    response_format:
      role === "verifier"
        ? buildStrictResponseFormat("grounding_verification", groundingVerificationSchema)
        : { type: "json_object" },
    max_tokens: prompt.maxTokens,
    ...(role === "verifier"
      ? {
          provider: {
            require_parameters: true,
            max_price: {
              prompt: verifierPricing.input * 1_000_000,
              completion: verifierPricing.output * 1_000_000,
            },
          },
        }
      : {}),
  } as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);
  const usage = {
    promptTokens:
      response.usage?.prompt_tokens ?? Math.ceil((prompt.system.length + prompt.user.length) / 4),
    completionTokens: response.usage?.completion_tokens ?? prompt.maxTokens,
  };
  const cost = usageCost(requestConfig.model, usage);
  const content = response.choices[0]?.message?.content;
  if (!content) throw new ModelCallError(`Empty ${responseLabel}`, cost, usage);
  try {
    return { data: parseValidatedJson(content, z.unknown()), cost, usage };
  } catch (error) {
    throw new ModelCallError(`Invalid ${responseLabel}: ${(error as Error).message}`, cost, usage);
  }
}

function renderComparisonText(content: {
  verdict: string;
  criteria: Record<string, { a: string; b: string; winner: "a" | "b" | "tie" }>;
}): string {
  return [
    content.verdict,
    ...Object.entries(content.criteria).flatMap(([name, value]) => [name, value.a, value.b]),
  ].join("\n");
}

async function runComparison(
  client: OpenAI,
  model: (typeof CANARY_MODELS)[number],
  sample: (typeof CANARY_SAMPLES)[number],
  packageA: GroundedPackageData,
  packageB: GroundedPackageData,
  spent: number,
  limit: number
): Promise<AiVersusCanaryResult> {
  const startedAt = Date.now();
  const prompt = buildComparisonPrompt(
    packageA,
    packageB,
    buildComparisonContext(sample.slug, sample.packageA, sample.packageB)
  );
  const sources = [...packageA.grounding, ...packageB.grounding];
  const generationProjected = projectedCallCost(
    model,
    prompt.system.length + prompt.user.length,
    prompt.maxTokens
  );
  const verifierProjected = projectedCallCost(
    CANARY_VERIFIER_CONFIG.model,
    sources.reduce((total, source) => total + selectGroundingSections(source.text).length, 0) +
      prompt.maxTokens * 4 +
      8_000,
    MAX_GROUNDING_VERIFICATION_OUTPUT_TOKENS
  );
  const projectedCost = generationProjected + verifierProjected;
  assertCanaryBudget({ spent, projected: projectedCost, limit });

  let taskCost = 0;
  let usage = emptyUsage();
  let content: ReturnType<typeof comparisonContentSchema.parse> | null = null;
  try {
    const generated = await callJson(client, model, "generator", prompt);
    taskCost += generated.cost;
    usage = addUsage(usage, generated.usage);
    const parsed = comparisonContentSchema.safeParse(generated.data);
    const shape = parsed.success
      ? validateComparisonContent(parsed.data, packageA, packageB)
      : { valid: false, violations: ["Comparison schema is invalid"] };
    content = parsed.success ? parsed.data : null;

    let grounding = { valid: false, violations: ["Comparison schema is invalid"] };
    if (parsed.success) {
      const verificationPrompt = buildGroundingVerificationPrompt(
        parsed.data,
        parsed.data.groundingClaims,
        sources
      );
      const specificVerifierProjected = projectedCallCost(
        CANARY_VERIFIER_CONFIG.model,
        verificationPrompt.system.length + verificationPrompt.user.length,
        verificationPrompt.maxTokens
      );
      assertCanaryBudget({ spent: spent + taskCost, projected: specificVerifierProjected, limit });
      const verified = await callJson(client, model, "verifier", verificationPrompt);
      taskCost += verified.cost;
      usage = addUsage(usage, verified.usage);
      const verification = groundingVerificationSchema.safeParse(verified.data);
      grounding = verification.success
        ? validateGroundingEvidence(verification.data, sources, parsed.data.groundingClaims)
        : { valid: false, violations: ["Grounding verification schema is invalid"] };
    }

    const renderedText = parsed.success ? renderComparisonText(parsed.data) : "";
    const identity = validateCanaryIdentity([sample.packageA, sample.packageB], renderedText);
    const violations = [...shape.violations, ...grounding.violations, ...identity.violations];
    const gates = {
      schema: parsed.success,
      shape: shape.valid,
      grounding: grounding.valid,
      identity: identity.valid,
    };
    const pass = Object.values(gates).every(Boolean);
    return {
      model,
      reasoningEffort: CANARY_GENERATOR_CONFIGS[model].reasoningEffort ?? null,
      slug: sample.slug,
      packageA: sample.packageA,
      packageB: sample.packageB,
      status: pass ? "pass" : "fail",
      pass,
      projectedCost,
      cost: taskCost,
      timeMs: Date.now() - startedAt,
      usage,
      gates,
      violations: [...new Set(violations)],
      content,
    };
  } catch (error) {
    if (error instanceof ModelCallError) {
      taskCost += error.cost;
      usage = addUsage(usage, error.usage);
    }
    return {
      model,
      reasoningEffort: CANARY_GENERATOR_CONFIGS[model].reasoningEffort ?? null,
      slug: sample.slug,
      packageA: sample.packageA,
      packageB: sample.packageB,
      status: "error",
      pass: false,
      projectedCost,
      cost: taskCost,
      timeMs: Date.now() - startedAt,
      usage,
      gates: { schema: false, shape: false, grounding: false, identity: false },
      violations: [(error as Error).message],
      content,
    };
  }
}

function errorResult(
  model: (typeof CANARY_MODELS)[number],
  sample: (typeof CANARY_SAMPLES)[number],
  error: unknown
): AiVersusCanaryResult {
  return {
    model,
    reasoningEffort: CANARY_GENERATOR_CONFIGS[model].reasoningEffort ?? null,
    slug: sample.slug,
    packageA: sample.packageA,
    packageB: sample.packageB,
    status: "error",
    pass: false,
    projectedCost: 0,
    cost: 0,
    timeMs: 0,
    usage: emptyUsage(),
    gates: { schema: false, shape: false, grounding: false, identity: false },
    violations: [(error as Error).message],
    content: null,
  };
}

async function writeArtifacts(
  report: AiVersusCanaryReport
): Promise<{ json: string; markdown: string }> {
  await mkdir(ARTIFACT_DIRECTORY, { recursive: true, mode: 0o700 });
  const jsonPath = resolve(ARTIFACT_DIRECTORY, `${report.runId}.json`);
  const markdownPath = resolve(ARTIFACT_DIRECTORY, `${report.runId}.md`);
  const temporaryJsonPath = `${jsonPath}.tmp`;
  const temporaryMarkdownPath = `${markdownPath}.tmp`;
  await writeFile(temporaryJsonPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  await rename(temporaryJsonPath, jsonPath);
  await writeFile(temporaryMarkdownPath, renderCanaryMarkdown(report), { mode: 0o600 });
  await rename(temporaryMarkdownPath, markdownPath);
  return { json: jsonPath, markdown: markdownPath };
}

async function main(): Promise<void> {
  const options = parseCanaryOptions(process.argv.slice(2));
  if (!options.yes) {
    out(
      `Dry guard ${CANARY_PHASE}: ${CANARY_SAMPLES.length} comparisons, ${CANARY_MODELS.length} model, verifier ${CANARY_VERIFIER_CONFIG.model}, maximum cost $${options.maxCost.toFixed(4)}. No model calls or artifacts.`
    );
    return;
  }
  if (!process.env.OPENROUTER_API_KEY) fail("OPENROUTER_API_KEY is required");

  const startedAt = new Date();
  const runId = startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const { db, warmupDb } = await import("../lib/db");
  await warmupDb();
  const packageNames = [
    ...new Set(CANARY_SAMPLES.flatMap((sample) => [sample.packageA, sample.packageB])),
  ];
  const loadedPackages = new Map<string, LivePackageData>();
  const packageErrors = new Map<string, Error>();

  for (const packageName of packageNames) {
    try {
      const packageData = await loadPackageData(packageName, db);
      loadedPackages.set(packageName, packageData);
      out(
        `SOURCE ${packageName}@${packageData.sourceSummary.packageVersion} ${packageData.sourceSummary.kind} ${packageData.sourceSummary.hash}`
      );
    } catch (error) {
      packageErrors.set(packageName, error as Error);
      out(`SOURCE ERROR ${packageName}: ${(error as Error).message}`);
    }
  }

  const client = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: OPENROUTER_BASE_URL,
    timeout: 60_000,
    maxRetries: 0,
  });
  const results: AiVersusCanaryResult[] = [];
  let spent = 0;

  for (const model of CANARY_MODELS) {
    for (const sample of CANARY_SAMPLES) {
      const packageA = loadedPackages.get(sample.packageA);
      const packageB = loadedPackages.get(sample.packageB);
      const sourceError = packageErrors.get(sample.packageA) ?? packageErrors.get(sample.packageB);
      let result: AiVersusCanaryResult;
      if (!packageA || !packageB) {
        result = errorResult(model, sample, sourceError ?? new Error("Package data unavailable"));
      } else {
        try {
          result = await runComparison(
            client,
            model,
            sample,
            packageA.data,
            packageB.data,
            spent,
            options.maxCost
          );
        } catch (error) {
          result = {
            ...errorResult(model, sample, error),
            status: /exceed/.test((error as Error).message) ? "skipped" : "error",
          };
        }
      }
      spent += result.cost;
      results.push(result);
      out(
        `${result.status.toUpperCase()} ${model} ${sample.slug} $${result.cost.toFixed(4)} ${result.violations.join("; ")}`
      );
    }
  }

  const complete = results.length === CANARY_MODELS.length * CANARY_SAMPLES.length;
  const allPassed = complete && results.every((result) => result.pass);
  const report = buildCanaryReport({
    phase: CANARY_PHASE,
    runId,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    maxCost: options.maxCost,
    spent,
    verifierModel: CANARY_VERIFIER_CONFIG.model,
    verifierReasoningEffort: CANARY_VERIFIER_CONFIG.reasoningEffort,
    decision: allPassed ? "proceed_to_broader_bakeoff" : "block_and_diagnose",
    sources: [...loadedPackages.values()].map((value) => value.sourceSummary),
    results,
  });
  const artifacts = await writeArtifacts(report);
  out(`Conservative estimated spend: $${spent.toFixed(4)} / $${options.maxCost.toFixed(4)}`);
  out(`JSON: ${artifacts.json}`);
  out(`Markdown: ${artifacts.markdown}`);
  if (!allPassed) process.exitCode = 1;
}

main().catch((error) => fail((error as Error).message));

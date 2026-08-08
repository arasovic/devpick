import { fileURLToPath } from "node:url";
import { packages, packageFacts, packageGrounding } from "../src/lib/schema";
import { createOpenRouterClient } from "./lib/ai-canary-openrouter";
import {
  callStructuredRole,
  MAX_ROLE_INPUT_TOKENS,
  RoleCallError,
  type RoleModelPolicy,
  type RoleTransportClient,
} from "./lib/ai-model-policy";
import { buildFactExtractionPrompt, buildFactVerificationPrompt } from "./lib/prompts";
import {
  factExtractionResponseSchema,
  factVerificationResponseSchema,
} from "./lib/ai-response-schemas";
import { buildStrictResponseFormat } from "./lib/ai-canary-openrouter";
import { loadOverrides, resolveRolePolicy } from "./lib/ai-overrides";
import {
  buildPackageFactsFingerprint,
  FACT_EXTRACTION_PROMPT_VERSION,
  FACT_SCHEMA_VERSION,
  FACT_VERIFICATION_PROMPT_VERSION,
  isPackageFactsCurrent,
  type PackageFactsFreshnessFields,
} from "./lib/package-facts";
import {
  buildPackageFingerprint,
  hashGroundingText,
  type GroundingSource,
} from "./lib/package-grounding";
import { SPAN_ALGORITHM_VERSION } from "./lib/source-spans";
import {
  extractVerifiedPackageFacts,
  type FactExtractionAdapter,
  type FactVerificationAdapter,
  type VerifiedPackageFactSet,
} from "./lib/package-fact-pipeline";
import {
  assertCatalogPreflight,
  openRouterEndpointsResponseSchema,
  openRouterModelsResponseSchema,
} from "./lib/openrouter-catalog";
import { writeStepSummary } from "./lib/step-summary";

export interface RefreshOptions {
  dryRun: boolean;
  yes: boolean;
  maxCost: number | null;
  names: string[];
}

export function parseRefreshOptions(args: string[]): RefreshOptions {
  let dryRun = false;
  let yes = false;
  let maxCost: number | null = null;
  const names: string[] = [];

  for (const arg of args) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--yes") {
      yes = true;
    } else if (arg.startsWith("--max-cost=")) {
      const raw = arg.slice("--max-cost=".length);
      const parsed = Number(raw);
      if (raw === "" || !Number.isFinite(parsed)) {
        throw new Error("--max-cost must be a finite number");
      }
      if (parsed <= 0) {
        throw new Error("--max-cost must be greater than zero");
      }
      maxCost = parsed;
    } else if (arg.startsWith("--names=")) {
      const raw = arg.slice("--names=".length);
      if (raw === "") throw new Error("--names must not be empty");
      const parsedNames = raw.split(",");
      if (parsedNames.some((name) => name.trim() === "")) {
        throw new Error("--names must not contain empty names");
      }
      if (new Set(parsedNames).size !== parsedNames.length) {
        throw new Error("--names must not contain duplicates");
      }
      names.push(...parsedNames);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (yes && maxCost === null) {
    throw new Error("--yes requires --max-cost");
  }
  if (dryRun && yes) {
    throw new Error("--dry-run cannot be combined with --yes");
  }

  return { dryRun, yes, maxCost, names };
}

export interface FactScopePackage {
  packageId: number;
  packageName: string;
  latestVersion: string | null;
}

export interface FactScopeGrounding {
  packageId: number;
  packageVersion: string;
  sourceHash: string;
  sourceText: string;
  sourceKind: "npm_readme" | "github_readme";
  sourceUrl: string | null;
}

export interface FactScopeStored {
  packageId: number;
  packageVersion: string;
  groundingFingerprint: string;
  sourceHash: string;
  spanAlgorithmVersion: string;
  factSchemaVersion: string;
  extractionModel: string;
  extractionPromptVersion: string;
  verificationModel: string;
  verificationPromptVersion: string;
}

export interface FactRefreshScope {
  packages: FactScopePackage[];
  grounding: FactScopeGrounding[];
  facts: FactScopeStored[];
  editorialContexts: Map<number, string>;
}

export interface FactRolePolicies {
  extractor: RoleModelPolicy;
  verifier: RoleModelPolicy;
}

export function buildExpectedFactFields(input: {
  grounding: FactScopeGrounding;
  latestVersion: string | null;
  editorialHash: string;
  policies: FactRolePolicies;
}): PackageFactsFreshnessFields | null {
  if (!input.latestVersion || input.grounding.packageVersion !== input.latestVersion) {
    return null;
  }
  return {
    packageVersion: input.grounding.packageVersion,
    groundingFingerprint: buildPackageFingerprint(input.grounding.sourceHash, input.editorialHash),
    sourceHash: input.grounding.sourceHash,
    spanAlgorithmVersion: SPAN_ALGORITHM_VERSION,
    factSchemaVersion: FACT_SCHEMA_VERSION,
    extractionModel: input.policies.extractor.model,
    extractionPromptVersion: FACT_EXTRACTION_PROMPT_VERSION,
    verificationModel: input.policies.verifier.model,
    verificationPromptVersion: FACT_VERIFICATION_PROMPT_VERSION,
  };
}

export type FactPackageStatus =
  | "current"
  | "missing"
  | "stale"
  | "missing_grounding"
  | "stale_grounding";

export function classifyFactPackage(input: {
  pkg: FactScopePackage;
  grounding?: FactScopeGrounding;
  facts?: FactScopeStored;
  expected?: PackageFactsFreshnessFields | null;
}): FactPackageStatus {
  if (!input.grounding) return "missing_grounding";
  if (!input.expected) return "stale_grounding";
  if (!input.facts) return "missing";
  if (!isPackageFactsCurrent({ stored: input.facts, expected: input.expected })) return "stale";
  return "current";
}

export function estimateFactRefreshWorstCase(input: {
  packagesToRefresh: number;
  extractor: RoleModelPolicy;
  verifier: RoleModelPolicy;
}): { extraction: number; verification: number; total: number } {
  const extractionPerPackage =
    2 * (
      (MAX_ROLE_INPUT_TOKENS / 1_000_000) * input.extractor.maxInputPricePerMillion +
      (input.extractor.maxOutputTokens / 1_000_000) * input.extractor.maxOutputPricePerMillion
    );
  const verificationPerPackage =
    20 * (
      (MAX_ROLE_INPUT_TOKENS / 1_000_000) * input.verifier.maxInputPricePerMillion +
      (input.verifier.maxOutputTokens / 1_000_000) * input.verifier.maxOutputPricePerMillion
    );
  const extraction = input.packagesToRefresh * extractionPerPackage;
  const verification = input.packagesToRefresh * verificationPerPackage;
  return { extraction, verification, total: extraction + verification };
}

export interface FactRefreshSummary {
  status: "ok" | "role_policy_unconfigured" | "budget_exceeded";
  current: number;
  missing: number;
  stale: number;
  missingGrounding: number;
  staleGrounding: number;
  refreshed: number;
  unchanged: number;
  missingSourceFailures: number;
  unsupportedFailures: number;
  transportSchemaFailures: number;
  spent: number;
  worstCase: { extraction: number; verification: number; total: number } | null;
  budgetLimit: number | null;
  unknownNames: string[];
}

export interface FactRefreshEngineInput {
  scope: FactRefreshScope;
  policies: FactRolePolicies | null;
  options: RefreshOptions;
  extract: FactExtractionAdapter;
  verify: FactVerificationAdapter;
  persist: (set: VerifiedPackageFactSet, packageId: number) => Promise<void> | void;
}

const STATUS_SUMMARY_KEY: Record<
  FactPackageStatus,
  "current" | "missing" | "stale" | "missingGrounding" | "staleGrounding"
> = {
  current: "current",
  missing: "missing",
  stale: "stale",
  missing_grounding: "missingGrounding",
  stale_grounding: "staleGrounding",
};

export async function runFactRefresh(
  input: FactRefreshEngineInput
): Promise<FactRefreshSummary> {
  const scope = input.scope;
  const summary: FactRefreshSummary = {
    status: "ok",
    current: 0,
    missing: 0,
    stale: 0,
    missingGrounding: 0,
    staleGrounding: 0,
    refreshed: 0,
    unchanged: 0,
    missingSourceFailures: 0,
    unsupportedFailures: 0,
    transportSchemaFailures: 0,
    spent: 0,
    worstCase: null,
    budgetLimit: input.options.maxCost,
    unknownNames: [],
  };

  const wantedNames = new Set(input.options.names);
  const knownNames = new Set(scope.packages.map((pkg) => pkg.packageName));
  for (const name of input.options.names) {
    if (!knownNames.has(name)) summary.unknownNames.push(name);
  }

  const groundingByPackage = new Map(scope.grounding.map((row) => [row.packageId, row]));
  const factsByPackage = new Map(scope.facts.map((row) => [row.packageId, row]));
  const editorialHashByPackage = new Map<number, string>();
  for (const [packageId, context] of scope.editorialContexts) {
    editorialHashByPackage.set(packageId, hashGroundingText(context));
  }

  const classified: Array<{
    pkg: FactScopePackage;
    status: FactPackageStatus;
    expected: PackageFactsFreshnessFields | null;
  }> = [];
  for (const pkg of scope.packages) {
    if (wantedNames.size > 0 && !wantedNames.has(pkg.packageName)) continue;
    const grounding = groundingByPackage.get(pkg.packageId);
    const expected =
      input.policies && grounding
        ? buildExpectedFactFields({
            grounding,
            latestVersion: pkg.latestVersion,
            editorialHash: editorialHashByPackage.get(pkg.packageId) ?? "",
            policies: input.policies,
          })
        : null;
    const status = classifyFactPackage({
      pkg,
      grounding,
      facts: factsByPackage.get(pkg.packageId),
      expected,
    });
    classified.push({ pkg, status, expected });
    summary[STATUS_SUMMARY_KEY[status]] += 1;
  }

  const toRefresh = classified.filter(
    (row) => row.status === "missing" || row.status === "stale"
  );

  if (!input.policies) {
    summary.status = "role_policy_unconfigured";
    return summary;
  }

  summary.worstCase = estimateFactRefreshWorstCase({
    packagesToRefresh: toRefresh.length,
    extractor: input.policies.extractor,
    verifier: input.policies.verifier,
  });

  if (input.options.dryRun) {
    return summary;
  }

  if (input.options.maxCost !== null && summary.worstCase.total > input.options.maxCost) {
    summary.status = "budget_exceeded";
    return summary;
  }

  summary.unchanged = summary.current;
  for (const row of toRefresh) {
    const grounding = groundingByPackage.get(row.pkg.packageId)!;
    const source: GroundingSource = {
      packageName: row.pkg.packageName,
      kind: grounding.sourceKind,
      text: grounding.sourceText,
      hash: grounding.sourceHash,
      url: grounding.sourceUrl,
    };
    const result = await extractVerifiedPackageFacts({
      packageName: row.pkg.packageName,
      packageVersion: grounding.packageVersion,
      source,
      editorialContext: scope.editorialContexts.get(row.pkg.packageId),
      extract: input.extract,
      verify: input.verify,
      persist: (set) => input.persist(set, row.pkg.packageId),
    });
    summary.spent += result.usage.cost;
    if (result.ok) {
      summary.refreshed += 1;
    } else if (result.code === "missing_grounding") {
      summary.missingSourceFailures += 1;
    } else if (result.code === "fact_unsupported") {
      summary.unsupportedFailures += 1;
    } else {
      summary.transportSchemaFailures += 1;
    }
  }

  return summary;
}

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const CATALOG_REQUIRED_PARAMETERS = ["max_tokens", "response_format", "structured_outputs"] as const;

function roleReasoningEffort(
  policy: RoleModelPolicy
): "low" | "medium" | "high" | null {
  return policy.reasoningEffort === "minimal" ? null : policy.reasoningEffort;
}

async function preflightRoleModel(
  policy: RoleModelPolicy
): Promise<{ eligible: true; catalogModelId: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const [modelsResponse, endpointsResponse] = await Promise.all([
    fetch(`${OPENROUTER_BASE_URL}/models`, { headers, signal: AbortSignal.timeout(30_000) }),
    fetch(`${OPENROUTER_BASE_URL}/models/${encodeURIComponent(policy.model)}/endpoints`, {
      headers,
      signal: AbortSignal.timeout(30_000),
    }),
  ]);
  if (!modelsResponse.ok || !endpointsResponse.ok) {
    throw new Error(`OpenRouter catalog preflight failed for ${policy.model}`);
  }
  const models = openRouterModelsResponseSchema.parse(await modelsResponse.json());
  const endpoints = openRouterEndpointsResponseSchema.parse(await endpointsResponse.json());
  assertCatalogPreflight({
    models,
    endpoints,
    model: policy.model,
    requiredParameters: CATALOG_REQUIRED_PARAMETERS,
    inputTokens: MAX_ROLE_INPUT_TOKENS,
    maxOutputTokens: policy.maxOutputTokens,
    maxPrice: {
      prompt: policy.maxInputPricePerMillion / 1_000_000,
      completion: policy.maxOutputPricePerMillion / 1_000_000,
    },
    reasoningEffort: roleReasoningEffort(policy),
  });
  return { eligible: true, catalogModelId: policy.model };
}

function createRoleAdapters(input: {
  policies: FactRolePolicies;
  client: RoleTransportClient;
  preflights: {
    extractor: { eligible: true; catalogModelId: string };
    verifier: { eligible: true; catalogModelId: string };
  };
  onSpend: (cost: number) => void;
}): { extract: FactExtractionAdapter; verify: FactVerificationAdapter } {
  const extractionFormat = buildStrictResponseFormat(
    "fact_extraction_response",
    factExtractionResponseSchema
  );
  const verificationFormat = buildStrictResponseFormat(
    "fact_verification_response",
    factVerificationResponseSchema
  );

  return {
    extract: {
      async extract(callInput) {
        const prompt = buildFactExtractionPrompt(callInput);
        const call = await callStructuredRole({
          policy: input.policies.extractor,
          schemaName: "fact_extraction_response",
          jsonSchema: extractionFormat.json_schema.schema,
          systemPrompt: prompt.system,
          userPrompt: prompt.user,
          schema: factExtractionResponseSchema,
          preflight: input.preflights.extractor,
          reserveBudget: (worstCaseCost) => input.onSpend(worstCaseCost),
          client: input.client,
        });
        return { response: call.data, call };
      },
    },
    verify: {
      async verify(callInput) {
        const prompt = buildFactVerificationPrompt({
          candidateId: callInput.candidateId,
          claim: callInput.candidate.claim,
          spans: callInput.spans,
        });
        const call = await callStructuredRole({
          policy: input.policies.verifier,
          schemaName: "fact_verification_response",
          jsonSchema: verificationFormat.json_schema.schema,
          systemPrompt: prompt.system,
          userPrompt: prompt.user,
          schema: factVerificationResponseSchema,
          preflight: input.preflights.verifier,
          reserveBudget: (worstCaseCost) => input.onSpend(worstCaseCost),
          client: input.client,
        });
        return { response: call.data, call };
      },
    },
  };
}

function renderSummary(summary: FactRefreshSummary, dryRun: boolean): string {
  const lines = [
    `# Package fact refresh${dryRun ? " (dry run)" : ""}`,
    "",
    `- Status: ${summary.status}`,
    `- Current: ${summary.current}`,
    `- Missing facts: ${summary.missing}`,
    `- Stale facts: ${summary.stale}`,
    `- Missing grounding: ${summary.missingGrounding}`,
    `- Stale grounding: ${summary.staleGrounding}`,
  ];
  if (summary.worstCase) {
    lines.push(
      `- Worst-case cost: $${summary.worstCase.extraction.toFixed(4)} extraction, $${summary.worstCase.verification.toFixed(4)} verification, $${summary.worstCase.total.toFixed(4)} total`
    );
  }
  if (!dryRun && summary.status === "ok") {
    lines.push(
      `- Refreshed: ${summary.refreshed}`,
      `- Unchanged: ${summary.unchanged}`,
      `- Missing-source failures: ${summary.missingSourceFailures}`,
      `- Unsupported failures: ${summary.unsupportedFailures}`,
      `- Schema/transport failures: ${summary.transportSchemaFailures}`,
      `- Spent: $${summary.spent.toFixed(4)}`,
      `- Remaining budget: $${((summary.budgetLimit ?? 0) - summary.spent).toFixed(4)}`
    );
  }
  if (summary.unknownNames.length > 0) {
    lines.push(`- Unknown package names: ${summary.unknownNames.join(", ")}`);
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const options = parseRefreshOptions(process.argv.slice(2));
  const mode = options.dryRun ? "dry-run" : "execution";

  const extractorDiscovery = resolveRolePolicy("fact_extractor", mode);
  const verifierDiscovery = resolveRolePolicy("fact_verifier", mode);
  const policies: FactRolePolicies | null =
    extractorDiscovery.ok && verifierDiscovery.ok
      ? { extractor: extractorDiscovery.policy, verifier: verifierDiscovery.policy }
      : null;

  const budgetLimit = parseFloat(process.env.AI_FACT_BUDGET_LIMIT ?? "0.50");

  let dbModule: Awaited<typeof import("./lib/db")> | null = null;
  try {
    dbModule = await import("./lib/db");
    await dbModule.warmupDb();
    await dbModule.db
      .select({ packageId: packageFacts.packageId })
      .from(packageFacts)
      .limit(1);
  } catch (error) {
    const message = (error as Error).message;
    console.error(
      `Package fact refresh requires the facts-first migration (0012) and a reachable database. ${message}`
    );
    process.exit(1);
  }
  const { db, warmupDb } = dbModule;

  const [pkgRows, groundingRows, factRows] = await Promise.all([
    db
      .select({
        id: packages.id,
        name: packages.name,
        latestVersion: packages.latestVersion,
      })
      .from(packages),
    db.select().from(packageGrounding),
    db.select().from(packageFacts),
  ]);

  const overrides = loadOverrides();
  const editorialContexts = new Map<number, string>();
  for (const pkgRow of pkgRows) {
    const context = overrides.packages[pkgRow.name]?.context;
    if (context) editorialContexts.set(pkgRow.id, context);
  }

  const scope: FactRefreshScope = {
    packages: pkgRows.map((row) => ({
      packageId: row.id,
      packageName: row.name,
      latestVersion: row.latestVersion,
    })),
    grounding: groundingRows.map((row) => ({
      packageId: row.packageId,
      packageVersion: row.packageVersion,
      sourceHash: row.sourceHash,
      sourceText: row.sourceText,
      sourceKind: row.sourceKind as "npm_readme" | "github_readme",
      sourceUrl: row.sourceUrl,
    })),
    facts: factRows.map((row) => ({
      packageId: row.packageId,
      packageVersion: row.packageVersion,
      groundingFingerprint: row.groundingFingerprint,
      sourceHash: row.sourceHash,
      spanAlgorithmVersion: row.spanAlgorithmVersion,
      factSchemaVersion: row.factSchemaVersion,
      extractionModel: row.extractionModel,
      extractionPromptVersion: row.extractionPromptVersion,
      verificationModel: row.verificationModel,
      verificationPromptVersion: row.verificationPromptVersion,
    })),
    editorialContexts,
  };

  const unusedExtract: FactExtractionAdapter = {
    async extract() {
      throw new Error("unreachable in dry-run");
    },
  };
  const unusedVerify: FactVerificationAdapter = {
    async verify() {
      throw new Error("unreachable in dry-run");
    },
  };

  if (options.dryRun) {
    const summary = await runFactRefresh({
      scope,
      policies,
      options,
      extract: unusedExtract,
      verify: unusedVerify,
      persist: () => {},
    });
    console.log(renderSummary(summary, true));
    writeStepSummary(renderSummary(summary, true));
    if (summary.status === "role_policy_unconfigured") {
      console.error("Role policies are unconfigured; no model is used.");
    }
    process.exit(0);
  }

  if (!policies) {
    console.error("Role policies are unconfigured; refusing to refresh facts.");
    process.exit(1);
  }

  console.log(`Budget limit: $${budgetLimit.toFixed(2)}`);
  const preflights = {
    extractor: await preflightRoleModel(policies.extractor),
    verifier: await preflightRoleModel(policies.verifier),
  };
  const client = createOpenRouterClient(process.env.OPENROUTER_API_KEY ?? "") as unknown as RoleTransportClient;
  let reserved = 0;
  const adapters = createRoleAdapters({
    policies,
    client,
    preflights,
    onSpend: (cost) => {
      reserved += cost;
      if (reserved > budgetLimit) {
        throw new Error(
          `Fact refresh budget exceeded ($${reserved.toFixed(4)} / $${budgetLimit.toFixed(2)})`
        );
      }
    },
  });

  const summary = await runFactRefresh({
    scope,
    policies,
    options,
    extract: adapters.extract,
    verify: adapters.verify,
    persist: async (set, packageId) => {
      await db
        .insert(packageFacts)
        .values({
          packageId,
          packageVersion: set.packageVersion,
          groundingFingerprint: buildPackageFingerprint(
            set.sourceHash,
            hashGroundingText(editorialContexts.get(packageId) ?? "")
          ),
          sourceHash: set.sourceHash,
          spanAlgorithmVersion: SPAN_ALGORITHM_VERSION,
          factSchemaVersion: FACT_SCHEMA_VERSION,
          extractionModel: policies.extractor.model,
          extractionPromptVersion: FACT_EXTRACTION_PROMPT_VERSION,
          verificationModel: policies.verifier.model,
          verificationPromptVersion: FACT_VERIFICATION_PROMPT_VERSION,
          facts: set.facts,
          verifiedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: packageFacts.packageId,
          set: {
            packageVersion: set.packageVersion,
            groundingFingerprint: buildPackageFingerprint(
              set.sourceHash,
              hashGroundingText(editorialContexts.get(packageId) ?? "")
            ),
            sourceHash: set.sourceHash,
            spanAlgorithmVersion: SPAN_ALGORITHM_VERSION,
            factSchemaVersion: FACT_SCHEMA_VERSION,
            extractionModel: policies.extractor.model,
            extractionPromptVersion: FACT_EXTRACTION_PROMPT_VERSION,
            verificationModel: policies.verifier.model,
            verificationPromptVersion: FACT_VERIFICATION_PROMPT_VERSION,
            facts: set.facts,
            verifiedAt: new Date(),
          },
        });
    },
  });

  console.log(renderSummary(summary, false));
  writeStepSummary(renderSummary(summary, false));
  if (summary.status !== "ok") process.exit(1);
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

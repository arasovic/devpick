import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RoleCallError, type RoleModelPolicy } from "../lib/ai-model-policy";
import { buildSourceSpans } from "../lib/source-spans";
import { hashGroundingText } from "../lib/package-grounding";
import {
  FACT_EXTRACTION_PROMPT_VERSION,
  FACT_SCHEMA_VERSION,
  FACT_VERIFICATION_PROMPT_VERSION,
} from "../lib/package-facts";
import type {
  FactExtractionResponse,
  FactVerificationResponse,
  VerifiedPackageFactSet,
} from "../lib/package-fact-pipeline";
import {
  buildExpectedFactFields,
  classifyFactPackage,
  estimateFactRefreshWorstCase,
  factRefreshProblems,
  parseRefreshOptions,
  runFactRefresh,
  type FactRefreshEngineInput,
  type FactRefreshScope,
  type RefreshOptions,
} from "../refresh-package-facts";

const extractorPolicy: RoleModelPolicy = {
  role: "fact_extractor",
  model: "google/gemini-2.5-flash-lite",
  reasoningEffort: null,
  maxInputPricePerMillion: 0.1,
  maxOutputPricePerMillion: 0.4,
  maxOutputTokens: 2048,
  promptVersion: "v1",
};
const verifierPolicy: RoleModelPolicy = {
  role: "fact_verifier",
  model: "google/gemini-2.5-flash-lite",
  reasoningEffort: null,
  maxInputPricePerMillion: 0.1,
  maxOutputPricePerMillion: 0.4,
  maxOutputTokens: 300,
  promptVersion: "v1",
};

assert.throws(() => parseRefreshOptions([]), /--dry-run or --yes/);
assert.throws(() => parseRefreshOptions(["--max-cost=0.05"]), /--dry-run or --yes/);
assert.deepEqual(parseRefreshOptions(["--dry-run"]), {
  dryRun: true,
  yes: false,
  maxCost: null,
  names: [],
});
assert.deepEqual(parseRefreshOptions(["--dry-run", "--names=ava,cypress"]), {
  dryRun: true,
  yes: false,
  maxCost: null,
  names: ["ava", "cypress"],
});
assert.throws(() => parseRefreshOptions(["--yes"]), /max-cost/);
assert.throws(() => parseRefreshOptions(["--yes", "--max-cost=0"]), /greater than zero/);
assert.throws(() => parseRefreshOptions(["--yes", "--max-cost=-1"]), /greater than zero/);
assert.throws(() => parseRefreshOptions(["--yes", "--max-cost=not-a-number"]), /finite/);
assert.throws(() => parseRefreshOptions(["--yes", "--max-cost=Infinity"]), /finite/);
assert.throws(() => parseRefreshOptions(["--dry-run", "--yes", "--max-cost=0.05"]), /dry-run/);
assert.throws(() => parseRefreshOptions(["--names=ava,ava"]), /duplicate/);
assert.deepEqual(parseRefreshOptions(["--dry-run", "--names=ava, cypress"]).names, [
  "ava",
  "cypress",
]);
assert.throws(() => parseRefreshOptions(["--names=ava,,cypress"]), /empty/);
assert.throws(() => parseRefreshOptions(["--bogus"]), /unknown/i);

const scope: FactRefreshScope = {
  packages: [
    { packageId: 1, packageName: "ava", latestVersion: "8.0.1" },
    { packageId: 2, packageName: "cypress", latestVersion: "15.20.0" },
    { packageId: 3, packageName: "got", latestVersion: "15.1.0" },
    { packageId: 4, packageName: "stale-source", latestVersion: "1.0.0" },
    { packageId: 5, packageName: "no-source", latestVersion: "2.0.0" },
  ],
  grounding: [
    {
      packageId: 1,
      packageVersion: "8.0.1",
      sourceHash: "hash-ava",
      sourceKind: "npm_readme",
      sourceText: "# Ava\n\nRuns tests concurrently.\n\n## API\n\nUse run() to execute tests.",
      sourceUrl: "https://registry.npmjs.org/ava",
    },
    {
      packageId: 2,
      packageVersion: "15.20.0",
      sourceHash: "hash-cypress",
      sourceKind: "npm_readme",
      sourceText: "# Cypress\n\nEnd-to-end testing.\n\n## API\n\nUse cy.visit().",
      sourceUrl: "https://registry.npmjs.org/cypress",
    },
    {
      packageId: 3,
      packageVersion: "15.1.0",
      sourceHash: "hash-got",
      sourceKind: "npm_readme",
      sourceText: "# Got\n\nHTTP client.\n\n## API\n\nUse got() to fetch.",
      sourceUrl: "https://registry.npmjs.org/got",
    },
    {
      packageId: 4,
      packageVersion: "0.9.0",
      sourceHash: "hash-old",
      sourceKind: "npm_readme",
      sourceText: "# Old\n\nStale version.",
      sourceUrl: "https://registry.npmjs.org/stale-source",
    },
  ],
  facts: [
    {
      packageId: 3,
      packageVersion: "15.1.0",
      groundingFingerprint: "old-fingerprint",
      sourceHash: "hash-got",
      spanAlgorithmVersion: "v1",
      factSchemaVersion: "v1",
      extractionModel: "openai/gpt-5.6-luna",
      extractionPromptVersion: "v1",
      verificationModel: "openai/gpt-5.6-luna",
      verificationPromptVersion: "v1",
    },
  ],
  editorialContexts: new Map(),
};

const policies = { extractor: extractorPolicy, verifier: verifierPolicy };

const sufficientGroundingText = (packageName: string): string =>
  [
    `# ${packageName}`,
    "",
    `${packageName} provides a documented developer workflow with stable configuration, execution, and integration behavior for supported projects.`,
    "",
    "## API",
    "",
    `The ${packageName} API exposes documented entry points for configuring an instance and executing its primary operation in application code.`,
    "",
    "## Lifecycle",
    "",
    `Applications can reuse a configured ${packageName} instance and release its owned resources after the final operation completes.`,
  ].join("\n");

scope.grounding[0]!.sourceText = sufficientGroundingText("Ava");
scope.grounding[1]!.sourceText = sufficientGroundingText("Cypress");
scope.grounding[2]!.sourceText = sufficientGroundingText("Got");

{
  const expected = buildExpectedFactFields({
    grounding: scope.grounding[0]!,
    latestVersion: "8.0.1",
    editorialHash: "",
    policies,
  });
  assert.equal(expected?.packageVersion, "8.0.1");
  assert.equal(expected?.extractionModel, "google/gemini-2.5-flash-lite");
  assert.equal(expected?.sourceHash, "hash-ava");
  assert.equal(
    buildExpectedFactFields({
      grounding: scope.grounding[3]!,
      latestVersion: "1.0.0",
      editorialHash: "",
      policies,
    }),
    null
  );
}

assert.equal(
  classifyFactPackage({
    pkg: scope.packages[0]!,
    grounding: scope.grounding[0]!,
    facts: undefined,
    expected: buildExpectedFactFields({
      grounding: scope.grounding[0]!,
      latestVersion: "8.0.1",
      editorialHash: "",
      policies,
    }),
  }),
  "missing"
);
assert.equal(
  classifyFactPackage({
    pkg: scope.packages[2]!,
    grounding: scope.grounding[2]!,
    facts: scope.facts[0]!,
    expected: buildExpectedFactFields({
      grounding: scope.grounding[2]!,
      latestVersion: "15.1.0",
      editorialHash: "",
      policies,
    }),
  }),
  "stale"
);
assert.equal(
  classifyFactPackage({
    pkg: scope.packages[3]!,
    grounding: scope.grounding[3]!,
    facts: undefined,
    expected: null,
  }),
  "stale_grounding"
);
assert.equal(
  classifyFactPackage({
    pkg: scope.packages[3]!,
    grounding: undefined,
    facts: undefined,
    expected: null,
  }),
  "missing_grounding"
);
assert.equal(
  classifyFactPackage({
    pkg: { packageId: 6, packageName: "sparse", latestVersion: "1.0.0" },
    grounding: {
      packageId: 6,
      packageVersion: "1.0.0",
      sourceHash: "hash-sparse",
      sourceKind: "npm_readme",
      sourceText: "Package moved.",
      sourceUrl: "https://registry.npmjs.org/sparse",
    },
    facts: undefined,
    expected: null,
  }),
  "missing_grounding"
);

{
  const worstCase = estimateFactRefreshWorstCase({
    packagesToRefresh: 2,
    extractor: extractorPolicy,
    verifier: verifierPolicy,
  });
  assert.ok(worstCase.extraction > 0);
  assert.ok(worstCase.verification > 0);
  assert.equal(worstCase.total, worstCase.extraction + worstCase.verification);
  const one = estimateFactRefreshWorstCase({
    packagesToRefresh: 1,
    extractor: extractorPolicy,
    verifier: verifierPolicy,
  });
  assert.equal(worstCase.total, 2 * one.total);
}

function supportedResponse(candidateId: string): FactVerificationResponse {
  return {
    assessments: [
      { candidateId, supported: true, reasonCode: "supported", explanation: "Supported." },
    ],
  };
}

async function fixtureExtract(input: {
  packageName: string;
  packageVersion: string;
}): Promise<FactExtractionResponse> {
  const grounding = scope.grounding.find(
    (row) =>
      row.packageId === scope.packages.find((p) => p.packageName === input.packageName)?.packageId
  );
  const spans = buildSourceSpans({
    packageName: input.packageName,
    kind: grounding?.sourceKind ?? "npm_readme",
    text: grounding?.sourceText ?? "",
    hash: grounding?.sourceHash ?? "hash",
  });
  return {
    candidates: [
      {
        packageName: input.packageName,
        claim: `${input.packageName} is a developer tool.`,
        spanIds: spans.length > 0 ? [spans[spans.length - 1]!.id] : [],
      },
    ],
  };
}

{
  const extractCalls: unknown[] = [];
  const verifyCalls: unknown[] = [];
  const persisted: Array<{ packageId: number; set: VerifiedPackageFactSet }> = [];
  const input: FactRefreshEngineInput = {
    scope,
    policies,
    options: { dryRun: true, yes: false, maxCost: null, names: [] },
    extract: {
      async extract(call) {
        extractCalls.push(call);
        return { response: await fixtureExtract(call), call: undefined as never };
      },
    },
    verify: {
      async verify(call) {
        verifyCalls.push(call);
        return {
          response: supportedResponse(call.candidateId),
          call: undefined as never,
        };
      },
    },
    persist: (set, packageId) => {
      persisted.push({ packageId, set });
    },
  };
  const summary = await runFactRefresh(input);
  assert.equal(summary.status, "ok");
  assert.equal(summary.current, 0);
  assert.equal(summary.missing, 2);
  assert.equal(summary.stale, 1);
  assert.equal(summary.missingGrounding, 1);
  assert.equal(summary.staleGrounding, 1);
  assert.ok(summary.worstCase && summary.worstCase.total > 0);
  assert.equal(extractCalls.length, 0);
  assert.equal(verifyCalls.length, 0);
  assert.equal(persisted.length, 0);
}

{
  const persistedFingerprintFields = buildExpectedFactFields({
    grounding: scope.grounding[0]!,
    latestVersion: "8.0.1",
    editorialHash: hashGroundingText(""),
    policies,
  });
  assert.ok(persistedFingerprintFields);
  const summary = await runFactRefresh({
    scope: { ...scope, facts: [{ packageId: 1, ...persistedFingerprintFields }] },
    policies,
    options: { dryRun: true, yes: false, maxCost: null, names: ["ava"] },
    extract: { extract: async () => assert.fail("dry run must not extract") },
    verify: { verify: async () => assert.fail("dry run must not verify") },
    persist: () => assert.fail("dry run must not persist"),
  });
  assert.equal(summary.current, 1, "facts saved without editorial context must stay current");
  assert.equal(summary.stale, 0);
}

{
  const extractCalls: unknown[] = [];
  const persisted: Array<{ packageId: number; set: VerifiedPackageFactSet }> = [];
  const input: FactRefreshEngineInput = {
    scope,
    policies: null,
    options: { dryRun: true, yes: false, maxCost: null, names: [] },
    extract: {
      async extract(call) {
        extractCalls.push(call);
        return { response: await fixtureExtract(call), call: undefined as never };
      },
    },
    verify: {
      async verify(call) {
        return { response: supportedResponse(call.candidateId), call: undefined as never };
      },
    },
    persist: (set, packageId) => {
      persisted.push({ packageId, set });
    },
  };
  const summary = await runFactRefresh(input);
  assert.equal(summary.status, "role_policy_unconfigured");
  assert.equal(summary.missing, 2);
  assert.equal(summary.stale, 1);
  assert.equal(summary.missingGrounding, 1);
  assert.equal(summary.staleGrounding, 1);
  assert.equal(extractCalls.length, 0);
  assert.equal(persisted.length, 0);
}

{
  const extractCalls: unknown[] = [];
  const persisted: Array<{ packageId: number; set: VerifiedPackageFactSet }> = [];
  const input: FactRefreshEngineInput = {
    scope,
    policies,
    options: { dryRun: false, yes: true, maxCost: 0.000000001, names: [] },
    extract: {
      async extract(call) {
        extractCalls.push(call);
        return { response: await fixtureExtract(call), call: undefined as never };
      },
    },
    verify: {
      async verify(call) {
        return { response: supportedResponse(call.candidateId), call: undefined as never };
      },
    },
    persist: (set, packageId) => {
      persisted.push({ packageId, set });
    },
  };
  const summary = await runFactRefresh(input);
  assert.equal(summary.status, "budget_exceeded");
  assert.equal(extractCalls.length, 0);
  assert.equal(persisted.length, 0);
}

{
  const persisted: Array<{ packageId: number; set: VerifiedPackageFactSet }> = [];
  const input: FactRefreshEngineInput = {
    scope,
    policies,
    options: { dryRun: false, yes: true, maxCost: 1.0, names: ["ava", "cypress"] },
    extract: {
      async extract(call) {
        const response = await fixtureExtract(call);
        return {
          response,
          call: {
            data: response,
            model: "test",
            responseModel: "test",
            usage: { promptTokens: 10, completionTokens: 5, cost: 0.001 },
            finishReason: "stop",
          },
        };
      },
    },
    verify: {
      async verify(call) {
        return {
          response: supportedResponse(call.candidateId),
          call: {
            data: supportedResponse(call.candidateId),
            model: "test",
            responseModel: "test",
            usage: { promptTokens: 10, completionTokens: 5, cost: 0.001 },
            finishReason: "stop",
          },
        };
      },
    },
    persist: (set, packageId) => {
      persisted.push({ packageId, set });
    },
  };
  const summary = await runFactRefresh(input);
  assert.equal(summary.status, "ok");
  assert.deepEqual(summary.unknownNames, []);
  assert.equal(summary.refreshed, 2);
  assert.equal(summary.unchanged, 0);
  assert.deepEqual(persisted.map((entry) => entry.packageId).sort(), [1, 2]);
  assert.ok(summary.spent > 0);
}

{
  const badResponse: FactExtractionResponse = {
    candidates: [{ packageName: "ava", claim: "Claim.", spanIds: ["span-9999-deadbeefdead"] }],
  };
  const input: FactRefreshEngineInput = {
    scope,
    policies,
    options: { dryRun: false, yes: true, maxCost: 2.0, names: [] },
    extract: {
      async extract() {
        return {
          response: badResponse,
          call: {
            data: badResponse,
            model: "test",
            responseModel: "test",
            usage: { promptTokens: 10, completionTokens: 5, cost: 0.001 },
            finishReason: "stop",
          },
        };
      },
    },
    verify: {
      async verify() {
        return { response: supportedResponse("candidate-001"), call: undefined as never };
      },
    },
    persist: () => {},
  };
  const summary = await runFactRefresh(input);
  assert.equal(summary.status, "ok");
  assert.equal(summary.refreshed, 0);
  assert.ok(summary.transportSchemaFailures + summary.unsupportedFailures >= 1);
}

{
  const loaderUrl = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url);
  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.OPENROUTER_API_KEY;
  delete env.AI_FACT_BUDGET_LIMIT;
  env.DOTENV_CONFIG_PATH = "/dev/null";
  const spawned = spawnSync(
    process.execPath,
    ["--import", fileURLToPath(loaderUrl), "scripts/refresh-package-facts.ts", "--dry-run"],
    { cwd: process.cwd(), encoding: "utf8", env }
  );
  assert.notEqual(spawned.status, 0, `${spawned.stdout}\n${spawned.stderr}`);
  assert.match(`${spawned.stdout}\n${spawned.stderr}`, /DATABASE_URL|0012|migration/i);
}

{
  const dryRunOptions: RefreshOptions = parseRefreshOptions(["--dry-run"]);
  assert.equal(dryRunOptions.dryRun, true);
}
assert.equal(FACT_EXTRACTION_PROMPT_VERSION, "v1");
assert.equal(FACT_SCHEMA_VERSION, "v1");
assert.equal(FACT_VERIFICATION_PROMPT_VERSION, "v1");

{
  const base = {
    status: "ok" as const,
    current: 0,
    missing: 2,
    stale: 0,
    missingGrounding: 0,
    staleGrounding: 0,
    refreshed: 0,
    unchanged: 0,
    missingSourceFailures: 0,
    unsupportedFailures: 0,
    transportSchemaFailures: 0,
    budgetFailures: 0,
    spent: 0,
    worstCase: null,
    budgetLimit: 0.5,
    unknownNames: [],
  };
  assert.deepEqual(factRefreshProblems(base), { warning: null, failed: false });
  assert.deepEqual(factRefreshProblems({ ...base, transportSchemaFailures: 2 }), {
    warning: "2 packages failed (0 missing source, 0 unsupported, 2 schema/transport, 0 budget)",
    failed: true,
  });
  assert.equal(
    factRefreshProblems({ ...base, refreshed: 1, unsupportedFailures: 1 }).failed,
    false,
    "a partial failure warns without failing the run"
  );
  assert.equal(factRefreshProblems({ ...base, unknownNames: ["raect"] }).failed, true);
  assert.equal(
    factRefreshProblems({ ...base, unsupportedFailures: 1 }).failed,
    false,
    "an unsupported README is a content gap, not an outage"
  );
  assert.equal(
    factRefreshProblems({ ...base, budgetFailures: 2 }).failed,
    false,
    "a budget stop warns without failing the run"
  );
}

{
  let paidCalls = 0;
  const summary = await runFactRefresh({
    scope,
    policies,
    options: { dryRun: false, yes: true, maxCost: 1.0, names: ["ava", "unknown-pkg"] },
    extract: {
      async extract() {
        paidCalls += 1;
        throw new Error("unknown names must stop the run before any model call");
      },
    },
    verify: {
      async verify() {
        paidCalls += 1;
        throw new Error("unknown names must stop the run before any model call");
      },
    },
    persist: () => {},
  });
  assert.deepEqual(summary.unknownNames, ["unknown-pkg"]);
  assert.equal(paidCalls, 0);
  assert.equal(factRefreshProblems(summary).failed, true);
}

{
  const summary = await runFactRefresh({
    scope,
    policies,
    options: { dryRun: false, yes: true, maxCost: 1.0, names: ["ava", "cypress"] },
    extract: {
      async extract() {
        throw new RoleCallError("budget_exceeded", 0.6);
      },
    },
    verify: {
      async verify() {
        throw new RoleCallError("budget_exceeded", 0.6);
      },
    },
    persist: () => {},
  });
  assert.equal(summary.budgetFailures, 2);
  assert.equal(summary.transportSchemaFailures, 0);
  assert.equal(factRefreshProblems(summary).failed, false);
}

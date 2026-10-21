import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { groundingClaimSchema, type GroundingVerification } from "../lib/ai-response-schemas";
import {
  legacyCategoryOverviewInputSchema,
  legacyCategoryOverviewSchema,
  legacyComparisonContentInputSchema,
  legacyComparisonContentSchema,
  legacyPackageSummaryInputSchema,
  legacyPackageSummarySchema,
} from "../lib/legacy-ai-response-schemas";
import { generateWithGroundingValidation } from "../lib/grounding-verification";
import type { GroundingSource } from "../lib/package-grounding";

const claim = {
  packageName: "pkg",
  claim: "Pkg exposes createPkg().",
  evidence: "Use createPkg()",
};
const sources: GroundingSource[] = [
  {
    packageName: "pkg",
    kind: "npm_readme",
    text: "# Pkg\n## API\nUse createPkg() to create an instance.",
    hash: "source-hash",
  },
];
const inputSchema = z.object({
  summary: z.unknown().optional(),
  groundingClaims: z.unknown().optional(),
});
const outputSchema = z.object({
  summary: z.string(),
  groundingClaims: z.array(groundingClaimSchema).min(1),
});
const prompt = { system: "system", user: "user", maxTokens: 100 };
const validContent = { summary: "Pkg exposes createPkg().", groundingClaims: [claim] };
const supported: GroundingVerification = { supported: true, claims: [claim], violations: [] };

assert.equal(
  legacyComparisonContentInputSchema.safeParse({ verdict: "x", criteria: {} }).success,
  true
);
assert.equal(legacyComparisonContentSchema.safeParse({ verdict: "x", criteria: {} }).success, true);
assert.equal(
  legacyPackageSummaryInputSchema.safeParse({
    summary: "x",
    whenToUse: "- x",
    whenNotToUse: "- y",
  }).success,
  true
);
assert.equal(
  legacyPackageSummarySchema.safeParse({
    summary: "x",
    whenToUse: "- x",
    whenNotToUse: "- y",
  }).success,
  true
);
assert.equal(legacyCategoryOverviewInputSchema.safeParse({ overview: "x" }).success, true);
assert.equal(legacyCategoryOverviewSchema.safeParse({ overview: "x" }).success, true);

const generatorSource = readFileSync("scripts/generate-ai-content.ts", "utf8");
const legacyGeneratorSource = readFileSync("scripts/lib/legacy-ai-content.ts", "utf8");
const backfillSource = readFileSync("scripts/backfill-package-grounding.ts", "utf8");
const packageJson = readFileSync("package.json", "utf8");
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
assert.match(generatorSource, /db\.select\(\)\.from\(packageGrounding\)/);
assert.match(generatorSource, /groundingByPackageId/);
assert.match(generatorSource, /packageFacts/);
assert.match(generatorSource, /groundingFingerprint: input\.fingerprint/);
assert.match(generatorSource, /generateGroundedContent/);
assert.doesNotMatch(generatorSource, /groundedFacts: data\.groundingClaims/);
assert.doesNotMatch(generatorSource, /generateWithGroundingValidation/);
assert.match(generatorSource, /runLegacyAiGeneration/);
assert.match(generatorSource, /--legacy/);
assert.match(legacyGeneratorSource, /generateWithContentValidation/);
assert.doesNotMatch(legacyGeneratorSource, /generateWithGroundingValidation/);
assert.doesNotMatch(legacyGeneratorSource, /packageGrounding/);
assert.doesNotMatch(legacyGeneratorSource, /groundedFacts/);
assert.match(legacyGeneratorSource, /\.\/legacy-ai-response-schemas/);
assert.match(
  legacyGeneratorSource,
  /buildComparisonPrompt\(pkgAData, pkgBData, context, "legacy"\)/
);
assert.match(
  legacyGeneratorSource,
  /buildPackageSummaryPrompt\(pkgData, override\?\.context, "legacy"\)/
);
assert.match(legacyGeneratorSource, /buildCategoryOverviewPrompt\([\s\S]*?"legacy"\s*\)/);
assert.match(
  legacyGeneratorSource,
  /const pairsCreated = DRY_RUN \? 0 : await ensureComparisonPairs/
);
assert.match(legacyGeneratorSource, /const estimateModels = TIER_FILTER/);
assert.match(
  generatorSource,
  /const pairsCreated = DRY_RUN \? 0 : await ensureComparisonPairs\(\)/
);
assert.match(generatorSource, /const MAX_GROUNDED_GENERATION_CALLS = 3/);
assert.match(generatorSource, /const MAX_GROUNDING_VERIFICATION_CALLS = 2/);
assert.match(generatorSource, /estimateGroundedItemCost/);
assert.match(generatorSource, /maxOutputTokens: 3_500/);

assert.match(packageJson, /"backfill:grounding": "tsx scripts\/backfill-package-grounding\.ts"/);
assert.match(backfillSource, /--dry-run/);
assert.match(backfillSource, /--yes/);
assert.match(backfillSource, /--names=/);
assert.match(backfillSource, /warmupDb\(\)/);
assert.match(backfillSource, /prepareGroundingSnapshot/);
assert.match(backfillSource, /\.onConflictDoUpdate\(/);
assert.match(backfillSource, /npm.*github.*unchanged.*missing.*errors/is);
assert.match(backfillSource, /GITHUB_STEP_SUMMARY/);
assert.doesNotMatch(backfillSource, /\.delete\(/);
assert.doesNotMatch(backfillSource, /console\.(?:log|info|warn|error)\([^\n]*sourceText/);

const refreshWorkflow = readFileSync(".github/workflows/facts-first-refresh.yml", "utf8");
const generateWorkflow = readFileSync(".github/workflows/facts-first-generate.yml", "utf8");
const npmStep = nightlyWorkflow.indexOf("- name: Collect npm data");
const githubStep = nightlyWorkflow.indexOf("- name: Collect GitHub data");
const generationStep = nightlyWorkflow.indexOf("- name: Generate AI content");
assert.ok(npmStep >= 0 && npmStep < githubStep && githubStep < generationStep);
const npmStepBody = nightlyWorkflow.slice(npmStep, githubStep);
const githubStepBody = nightlyWorkflow.slice(githubStep, generationStep);
assert.doesNotMatch(npmStepBody, /GITHUB_TOKEN:/);
assert.match(githubStepBody, /GITHUB_TOKEN: \$\{\{ secrets\.GH_PAT_TOKEN \}\}/);
assert.doesNotMatch(nightlyWorkflow, /Refresh verified package facts/);
assert.doesNotMatch(nightlyWorkflow, /run_facts_first/);
assert.doesNotMatch(nightlyWorkflow, /AI_FACT_BUDGET_LIMIT/);
assert.match(nightlyWorkflow, /AI_BUDGET_LIMIT: "1\.50"/);
assert.match(nightlyWorkflow, /node-version: 22/);
const auditStep = nightlyWorkflow.indexOf("- name: Audit and fix metric violations");
const generationStepBody = nightlyWorkflow.slice(generationStep, auditStep);
assert.match(
  generationStepBody,
  /github\.event_name != 'pull_request' \|\| steps\.promotion\.outputs\.promote == 'true'/
);
assert.match(generationStepBody, /--legacy/);
assert.doesNotMatch(nightlyWorkflow, /(?:ANTHROPIC|GEMINI|OPENAI|DEEPSEEK)_API_KEY/);
assert.match(nightlyWorkflow, /OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}/);

for (const workflow of [refreshWorkflow, generateWorkflow]) {
  assert.match(workflow, /workflow_dispatch/);
  assert.doesNotMatch(workflow, /schedule:|pull_request:/);
  assert.match(workflow, /run_facts_first/);
  assert.match(
    workflow,
    /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/
  );
  assert.doesNotMatch(workflow, /- name: Deploy/);
  assert.doesNotMatch(workflow, /deploy:site|deploy:mcp/);
}
assert.match(refreshWorkflow, /refresh:facts/);
assert.doesNotMatch(refreshWorkflow, /generate-ai-content/);
assert.doesNotMatch(refreshWorkflow, /pnpm build/);
assert.match(refreshWorkflow, /AI_FACT_BUDGET_LIMIT: \$\{\{ inputs\.fact_budget \}\}/);
assert.match(generateWorkflow, /generate-ai-content\.ts --yes --facts-first$/m);
assert.doesNotMatch(generateWorkflow, /--legacy/);
assert.doesNotMatch(generateWorkflow, /refresh:facts/);
assert.match(
  generateWorkflow,
  /report-ai-content-counts\.ts before \.rollout-content-before\.json/
);
assert.match(generateWorkflow, /report-ai-content-counts\.ts after \.rollout-content-before\.json/);
assert.match(generateWorkflow, /- name: Report content counts after\n        if: always\(\)/);
assert.match(generateWorkflow, /audit:comparisons:fix/);
assert.match(generateWorkflow, /pnpm build/);
assert.match(generateWorkflow, /AI_BUDGET_LIMIT: \$\{\{ inputs\.ai_budget \}\}/);

function generation<T>(data: T, promptTokens = 1, completionTokens = 2) {
  return { data, model: "test-model", usage: { promptTokens, completionTokens } };
}

{
  let persisted = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources,
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () => generation(validContent),
    verify: async () => generation(supported, 3, 4),
    persist: async () => {
      persisted++;
    },
  });
  assert.equal(result.ok, true);
  assert.equal(persisted, 1);
  assert.deepEqual(result.usage, { promptTokens: 4, completionTokens: 6 });
}

{
  let calls = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources,
    inputSchema,
    outputSchema,
    validateShape: (data) =>
      typeof data.summary === "string"
        ? { valid: true, violations: [] }
        : { valid: false, violations: ["summary missing"] },
    generate: async () => generation(calls++ === 0 ? { groundingClaims: [claim] } : validContent),
    verify: async () => generation(supported),
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.equal(result.shapeCorrections, 1);
}

{
  let generationCalls = 0;
  let verificationCalls = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources,
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () => {
      generationCalls++;
      return generation(validContent);
    },
    verify: async () => {
      verificationCalls++;
      return generation(
        verificationCalls === 1
          ? { supported: false, claims: [claim], violations: ["Unsupported architecture claim"] }
          : supported
      );
    },
  });
  assert.equal(result.ok, true);
  assert.equal(generationCalls, 2);
  assert.equal(verificationCalls, 2);
  assert.equal(result.groundingCorrections, 1);
}

{
  const invalidEvidenceContent = {
    ...validContent,
    groundingClaims: [
      {
        ...claim,
        evidence: "Call the factory to construct a package instance.",
      },
    ],
  };
  let generationCalls = 0;
  let verificationCalls = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources,
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () =>
      generation(generationCalls++ === 0 ? invalidEvidenceContent : validContent),
    verify: async () => {
      verificationCalls++;
      return generation(supported);
    },
  });
  assert.equal(result.ok, true);
  assert.equal(generationCalls, 2);
  assert.equal(verificationCalls, 1);
  assert.equal(result.groundingCorrections, 1);
}

{
  let persisted = 0;
  const rejected: GroundingVerification = {
    supported: false,
    claims: [claim],
    violations: ["Unsupported architecture claim"],
  };
  const result = await generateWithGroundingValidation({
    prompt,
    sources,
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () => generation(validContent),
    verify: async () => generation(rejected),
    persist: async () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "grounding_verification_failed");
  assert.equal(persisted, 0);
}

{
  let modelCalls = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources: [],
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () => {
      modelCalls++;
      return generation(validContent);
    },
    verify: async () => {
      modelCalls++;
      return generation(supported);
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing_grounding");
  assert.equal(modelCalls, 0);
}

{
  const rustClaim = {
    packageName: "@rslint/core",
    claim: "RSLint is written in Rust.",
    evidence: "written in Rust",
  };
  const rslintSources: GroundingSource[] = [
    {
      packageName: "@rslint/core",
      kind: "npm_readme",
      text: "RSLint is implemented in Go. Powered by typescript-go.",
      hash: "rslint-source",
    },
  ];
  const rustContent = { summary: "RSLint is written in Rust.", groundingClaims: [rustClaim] };
  const verifierApproved: GroundingVerification = {
    supported: true,
    claims: [rustClaim],
    violations: [],
  };
  let persisted = 0;
  const result = await generateWithGroundingValidation({
    prompt,
    sources: rslintSources,
    inputSchema,
    outputSchema,
    validateShape: () => ({ valid: true, violations: [] }),
    generate: async () => generation(rustContent),
    verify: async () => generation(verifierApproved),
    persist: async () => {
      persisted++;
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "grounding_verification_failed");
  assert.equal(persisted, 0);
}

assert.match(
  readFileSync("scripts/lib/openai.ts", "utf8"),
  /finishReason: choice\?\.finish_reason \?\? null/
);
assert.match(legacyGeneratorSource, /content validation failed \(finish=\$\{first\.finishReason\}/);
assert.match(legacyGeneratorSource, /retry failed validation \(finish=\$\{retry\.finishReason\}/);

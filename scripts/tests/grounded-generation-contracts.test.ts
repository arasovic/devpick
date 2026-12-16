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
import { assertKnownGenerationArgs } from "../lib/ai-generation-support";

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
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
assert.match(generatorSource, /assertKnownGenerationArgs\(process\.argv\.slice\(2\)\)/);
assert.match(generatorSource, /await runLegacyAiGeneration\(\)/);
assert.doesNotThrow(() =>
  assertKnownGenerationArgs([
    "--",
    "--yes",
    "--legacy",
    "--only=comparisons,packages",
    "--tier=fast",
  ])
);
assert.throws(() => assertKnownGenerationArgs(["--dryrun", "--yes"]), /Unknown argument: --dryrun/);
assert.throws(() => assertKnownGenerationArgs(["--force"]), /Unknown argument: --force/);
assert.throws(() => assertKnownGenerationArgs(["--only=comparison"]), /--only accepts/);
assert.throws(() => assertKnownGenerationArgs(["--only="]), /--only accepts/);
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

assert.doesNotMatch(legacyGeneratorSource, /resolveModel\(\)\.model/);
assert.match(legacyGeneratorSource, /resolveLegacyModel\(\[pkg\.name\]\)\.model/);
assert.match(legacyGeneratorSource, /resolveLegacyModel\(memberNames\.get\(category\.id\)/);

const npmStep = nightlyWorkflow.indexOf("- name: Collect npm data");
const githubStep = nightlyWorkflow.indexOf("- name: Collect GitHub data");
const generationStep = nightlyWorkflow.indexOf("- name: Generate AI content");
assert.ok(npmStep >= 0 && npmStep < githubStep && githubStep < generationStep);
const npmStepBody = nightlyWorkflow.slice(npmStep, githubStep);
const githubStepBody = nightlyWorkflow.slice(githubStep, generationStep);
assert.doesNotMatch(npmStepBody, /GITHUB_TOKEN:/);
assert.match(githubStepBody, /GITHUB_TOKEN: \$\{\{ secrets\.GH_PAT_TOKEN \}\}/);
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

assert.match(
  legacyGeneratorSource,
  /allCats\.filter\(\(c\) => !c\.description \|\| isExpired\(c\) \|\| isModelStale\(c\)\)/
);
assert.match(
  legacyGeneratorSource,
  /const isExpired = [^;]*!category\.generatedAt \|\| Date\.now\(\) - category\.generatedAt\.getTime\(\) >= CATEGORY_MAX_AGE_MS;/
);
assert.equal(legacyGeneratorSource.match(/await dbRetry\(\(\) =>/g)?.length, 3);

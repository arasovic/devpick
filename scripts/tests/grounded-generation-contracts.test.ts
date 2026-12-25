import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  categoryOverviewInputSchema,
  categoryOverviewSchema,
  comparisonContentInputSchema,
  comparisonContentSchema,
  packageSummaryInputSchema,
  packageSummarySchema,
} from "../lib/ai/ai-response-schemas";
import { assertKnownGenerationArgs } from "../lib/ai/ai-generation-support";

assert.equal(comparisonContentInputSchema.safeParse({ verdict: "x", criteria: {} }).success, true);
assert.equal(comparisonContentSchema.safeParse({ verdict: "x", criteria: {} }).success, true);
assert.equal(
  packageSummaryInputSchema.safeParse({
    summary: "x",
    whenToUse: "- x",
    whenNotToUse: "- y",
  }).success,
  true
);
assert.equal(
  packageSummarySchema.safeParse({
    summary: "x",
    whenToUse: "- x",
    whenNotToUse: "- y",
  }).success,
  true
);
assert.equal(categoryOverviewInputSchema.safeParse({ overview: "x" }).success, true);
assert.equal(categoryOverviewSchema.safeParse({ overview: "x" }).success, true);

const generatorSource = readFileSync("scripts/generate-ai-content.ts", "utf8");
const contentGenerationSource = readFileSync("scripts/lib/ai/ai-content-generation.ts", "utf8");
const nightlyWorkflow = readFileSync(".github/workflows/nightly-update.yml", "utf8");
assert.match(generatorSource, /assertKnownGenerationArgs\(process\.argv\.slice\(2\)\)/);
assert.match(generatorSource, /await runAiContentGeneration\(\)/);
assert.doesNotThrow(() =>
  assertKnownGenerationArgs(["--", "--yes", "--only=comparisons,packages", "--tier=fast"])
);
assert.throws(() => assertKnownGenerationArgs(["--dryrun", "--yes"]), /Unknown argument: --dryrun/);
assert.throws(() => assertKnownGenerationArgs(["--force"]), /Unknown argument: --force/);
assert.throws(() => assertKnownGenerationArgs(["--legacy"]), /Unknown argument: --legacy/);
assert.throws(() => assertKnownGenerationArgs(["--only=comparison"]), /--only accepts/);
assert.throws(() => assertKnownGenerationArgs(["--only="]), /--only accepts/);
assert.match(contentGenerationSource, /generateWithContentValidation/);
assert.doesNotMatch(contentGenerationSource, /packageGrounding/);
assert.doesNotMatch(contentGenerationSource, /groundedFacts/);
assert.match(contentGenerationSource, /\.\/ai-response-schemas/);
assert.match(contentGenerationSource, /buildComparisonPrompt\(pkgAData, pkgBData, context\)/);
assert.match(contentGenerationSource, /buildPackageSummaryPrompt\(pkgData, override\?\.context\)/);
assert.match(
  contentGenerationSource,
  /const pairsCreated = DRY_RUN \? 0 : await ensureComparisonPairs/
);
assert.match(contentGenerationSource, /const estimateModels = TIER_FILTER/);

assert.doesNotMatch(contentGenerationSource, /resolveModel\(\)\.model/);
assert.match(contentGenerationSource, /resolveGenerationModel\(\[pkg\.name\]\)\.model/);
assert.match(contentGenerationSource, /resolveGenerationModel\(memberNames\.get\(category\.id\)/);

const npmStep = nightlyWorkflow.indexOf("- name: Collect npm data");
const githubStep = nightlyWorkflow.indexOf("- name: Collect GitHub data");
const generationStep = nightlyWorkflow.indexOf("- name: Generate AI content");
assert.ok(npmStep >= 0 && npmStep < githubStep && githubStep < generationStep);
const npmStepBody = nightlyWorkflow.slice(npmStep, githubStep);
const githubStepBody = nightlyWorkflow.slice(githubStep, generationStep);
assert.doesNotMatch(npmStepBody, /GITHUB_TOKEN:/);
assert.match(githubStepBody, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
assert.match(nightlyWorkflow, /node-version: 22/);
const auditStep = nightlyWorkflow.indexOf("- name: Audit and fix metric violations");
const generationStepBody = nightlyWorkflow.slice(generationStep, auditStep);
assert.match(
  generationStepBody,
  /github\.event_name != 'pull_request' \|\| steps\.promotion\.outputs\.promote == 'true'/
);
const nightlyArgs = generationStepBody.match(/generate-ai-content\.ts (.*)/)?.[1].split(" ") ?? [];
assert.ok(nightlyArgs.includes("--yes"));
assert.doesNotThrow(() => assertKnownGenerationArgs(nightlyArgs));
assert.doesNotMatch(nightlyWorkflow, /(?:ANTHROPIC|GEMINI|OPENAI|DEEPSEEK)_API_KEY/);
assert.match(nightlyWorkflow, /OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}/);

assert.match(
  readFileSync("scripts/lib/ai/openai.ts", "utf8"),
  /finishReason: choice\?\.finish_reason \?\? null/
);
assert.match(
  contentGenerationSource,
  /content validation failed \(finish=\$\{first\.finishReason\}/
);
assert.match(contentGenerationSource, /retry failed validation \(finish=\$\{retry\.finishReason\}/);

assert.match(
  contentGenerationSource,
  /allCats\.filter\(\(c\) => !c\.description \|\| isExpired\(c\) \|\| isModelStale\(c\)\)/
);
assert.match(
  contentGenerationSource,
  /isCategoryContentStale\(category\.generatedAt, Date\.now\(\)\)/
);
assert.equal(contentGenerationSource.match(/await dbRetry\(\(\) =>/g)?.length, 3);

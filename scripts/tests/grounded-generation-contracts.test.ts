import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  legacyCategoryOverviewInputSchema,
  legacyCategoryOverviewSchema,
  legacyComparisonContentInputSchema,
  legacyComparisonContentSchema,
  legacyPackageSummaryInputSchema,
  legacyPackageSummarySchema,
} from "../lib/legacy-ai-response-schemas";
import { assertKnownGenerationArgs } from "../lib/ai-generation-support";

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
